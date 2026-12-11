import test from 'node:test';
import assert from 'node:assert/strict';
import { getScenario, buildRoundOptions, settleRound } from '../../src/lib/game-content/index.ts';

const enabled = process.env.PUPUSA_LIVE_TEST === 'isolated-room';
const room = process.env.PUPUSA_TEST_ROOM_ID;
const defaultRoom = '00000000-0000-4000-8000-000000000001';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// This suite intentionally mutates a disposable room. Never opt in for the
// public demo room. It uses only independent anonymous clients, no admin key.
test('isolated Precio loop: secrecy, retries, deadlines, concurrent settlement and recovery', {
  skip: !enabled && 'Set PUPUSA_LIVE_TEST=isolated-room with a disposable room to run; backend not verified.',
  timeout: 120000,
}, async () => {
  assert.ok(room && room !== defaultRoom && room !== process.env.NEXT_PUBLIC_GAME_ROOM_ID, 'Use a separate disposable room UUID, never the public demo room.');
  assert.match(room, /^[0-9a-f-]{36}$/i);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  assert.ok(url && key, 'Public Supabase configuration is required.');
  const { createClient } = await import('@supabase/supabase-js');
  const clients = await Promise.all(['A', 'B', 'C', 'Visitor'].map(async () => {
    const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const { error } = await client.auth.signInAnonymously();
    assert.equal(error, null, 'Anonymous authentication failed (details withheld).');
    return client;
  }));
  const [a, b, c, visitor] = clients;
  async function rpc(client, name, args) {
    const { data, error } = await client.rpc(name, args);
    assert.equal(error, null, `${name} transport failed (details withheld).`);
    assert.ok(data && typeof data.ok === 'boolean', `${name}: missing domain envelope`);
    return data;
  }
  const snapshot = async client => {
    const result = await rpc(client, 'get_snapshot', { p_room_id: room, p_run_id: null });
    assert.equal(result.ok, true);
    assert.ok(result.snapshot);
    return result.snapshot;
  };
  const before = await snapshot(visitor);
  assert.ok(!before.run || before.run.phase === 'finished', 'Room must have no active run. Stop instead of disturbing players.');
  assert.equal(before.me.role, 'visitor');
  await rpc(a, 'join_room', { p_room_id: room, p_nickname: 'Prueba A', p_expected_run_id: before.current_run_id });
  if (before.run) {
    const replay = await rpc(a, 'replay_room', { p_room_id: room, p_finished_run_id: before.run.id, p_nickname: 'Prueba A' });
    assert.equal(replay.ok, true);
  }
  let state = await snapshot(a);
  const runId = state.run.id;
  const join = client => rpc(client, 'join_room', { p_room_id: room, p_nickname: client === b ? 'Prueba B' : 'Prueba C', p_expected_run_id: runId });
  for (const response of await Promise.all([join(b), join(c)])) {
    assert.equal(response.ok, true);
    assert.equal(response.data.role, 'participant', 'Join window elapsed before all three test clients enrolled.');
  }
  const advance = client => rpc(client, 'advance_room', { p_room_id: room, p_run_id: runId });
  async function waitFor(phase) {
    const end = Date.now() + 45000;
    do {
      state = await snapshot(a);
      assert.equal(state.run.id, runId, 'A different run appeared in the isolated test room.');
      if (state.run.phase === phase) return state;
      await advance(a);
      await sleep(150);
    } while (Date.now() < end);
    assert.fail(`Timed out waiting for ${phase}.`);
  }
  state = await waitFor('choosing');
  assert.equal(state.round.type, 'precio', 'First test round must be Precio.');
  assert.equal(state.roster.length, 3, 'Test room received an unexpected contestant.');
  const definition = getScenario(state.round.scenario_id);
  assert.ok(definition, 'The test must use an authored scenario, not an unknown scoring catalog.');
  assert.deepEqual(state.round.options, buildRoundOptions(definition, 3));
  const ownIds = [(await snapshot(a)).me.participant_id, (await snapshot(b)).me.participant_id];
  const expected = settleRound(definition, state.roster.map(player => ({
    participant_id: player.participant_id,
    total_cents: player.total_cents,
    choice_option_id: ownIds.includes(player.participant_id) ? state.round.options[0].option_id : null,
  })), state.round.payout_multiplier);
  const roundId = state.round.id;
  const options = state.round.options;
  assert.ok(options.length >= 2);
  const submit = (client, option, extra = {}) => rpc(client, 'submit_choice', {
    p_room_id: room, p_run_id: runId, p_round_id: roundId, p_option_id: option, ...extra,
  });
  const accepted = await submit(a, options[0].option_id);
  assert.equal(accepted.ok, true);
  const retry = await submit(a, options[0].option_id);
  assert.equal(retry.ok, true);
  assert.equal(retry.data.duplicate, true);
  const changed = await submit(a, options[1].option_id);
  assert.equal(changed.ok, false);
  assert.equal(changed.code, 'ALREADY_SUBMITTED');
  const denied = await submit(visitor, options[0].option_id);
  assert.equal(denied.ok, false);
  assert.ok(['NOT_JOINED', 'NOT_PARTICIPANT'].includes(denied.code));
  const invalid = await submit(b, '__invalid_option__');
  assert.equal(invalid.ok, false);
  assert.equal(invalid.code, 'INVALID_OPTION');
  for (const client of [b, c, visitor]) {
    const hidden = await snapshot(client);
    assert.equal(hidden.me.choice, null);
    assert.equal(hidden.reveal, null);
    assert.deepEqual(Object.keys(hidden).sort(), ['contract_version', 'current_run_id', 'final', 'me', 'reveal', 'room_id', 'roster', 'round', 'run', 'server_time', 'version'].sort());
    assert.equal(JSON.stringify(hidden).includes(accepted.data.accepted_at), false, 'Other caller received a private submission timestamp.');
    // Access to a non-exposed private schema must fail, including for the owner.
    const direct = await client.schema('private').from('choices').select('*');
    assert.ok(direct.error, 'Private choices unexpectedly accessible via Data API.');
  }
  const ownerDirect = await a.schema('private').from('choices').select('*');
  assert.ok(ownerDirect.error, 'Even the owner must access receipts through the safe RPC projection.');
  assert.equal((await submit(b, options[0].option_id)).ok, true);
  const oldTotals = new Map(state.roster.map(player => [player.participant_id, player.total_cents]));
  const early = await advance(a);
  assert.equal(early.ok, true);
  assert.equal(early.data.advanced, false);
  // The server timestamp defines the deadline; waiting is only test orchestration.
  while (Date.parse((await snapshot(a)).server_time) < Date.parse(state.round.choosing_deadline_at)) await sleep(100);
  const late = await submit(c, options[1].option_id);
  assert.equal(late.ok, false);
  assert.equal(late.code, 'DEADLINE_PASSED');
  const transitions = await Promise.all(Array.from({ length: 8 }, (_, i) => advance(i % 2 ? a : b)));
  assert.ok(transitions.every(item => item.ok === true), 'Concurrent advance calls must all succeed idempotently.');
  assert.equal(transitions.filter(item => item.data?.advanced).length, 1);
  const [revealA, revealB, revealVisitor] = await Promise.all([snapshot(a), snapshot(b), snapshot(visitor)]);
  assert.equal(revealA.run.phase, 'reveal');
  assert.equal(revealA.round.id, roundId, 'Settlement must not skip past the settled round.');
  assert.ok(Date.parse(revealA.round.reveal_deadline_at) > Date.parse(revealA.server_time), 'Reveal must stay visible until a future server deadline.');
  assert.deepEqual(revealA.reveal, revealB.reveal);
  assert.deepEqual(revealA.reveal, revealVisitor.reveal);
  assert.deepEqual(revealA.roster, revealB.roster);
  const awards = new Map();
  for (const option of revealA.reveal.options) {
    const expectedBase = option.count ? Math.floor(option.pool_cents / option.count) : 0;
    assert.equal(option.base_payout_cents, expectedBase);
    assert.equal(option.payout_cents, expectedBase * state.round.payout_multiplier);
    awards.set(option.option_id, option.payout_cents);
  }
  assert.equal(revealA.reveal.results.length, 3);
  assert.deepEqual(revealA.reveal.options, expected.options, 'Database option settlement differs from authored reference.');
  const byId = rows => [...rows].sort((left, right) => left.participant_id.localeCompare(right.participant_id));
  assert.deepEqual(byId(revealA.reveal.results), byId(expected.results), 'Database awards/ranks differ from known choices and authored reference.');
  for (const result of revealA.reveal.results) {
    assert.equal(result.award_cents, result.choice_option_id === null ? 0 : awards.get(result.choice_option_id));
    assert.equal(result.total_after_cents, oldTotals.get(result.participant_id) + result.award_cents);
    // Awarded exactly once: the public roster total equals one application of the award.
    assert.equal(revealA.roster.find(player => player.participant_id === result.participant_id)?.total_cents, result.total_after_cents);
  }
  assert.equal(revealA.reveal.results.find(result => result.participant_id === ownIds[0])?.choice_option_id, options[0].option_id);
  assert.equal(revealA.reveal.results.filter(result => !ownIds.includes(result.participant_id))[0]?.choice_option_id, null, 'Rejected late choice must not count.');
  // Retry settlement and receipt retrieval during the reveal interval.
  await Promise.all([advance(a), advance(b), advance(c)]);
  const recovery = await snapshot(b);
  assert.equal(recovery.run.phase, 'reveal');
  assert.deepEqual(recovery.roster, revealA.roster);
  assert.deepEqual(recovery.reveal, revealA.reveal);
  const receipt = await submit(a, options[0].option_id);
  assert.equal(receipt.ok, true);
  assert.equal(receipt.data.duplicate, true);
  for (const client of clients) await client.auth.signOut({ scope: 'local' });
});
