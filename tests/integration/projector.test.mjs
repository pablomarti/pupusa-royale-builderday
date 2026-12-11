import test from 'node:test';
import assert from 'node:assert/strict';
import { publicProjection, remainingSeconds, acceptSnapshot, dollars, playerJoinUrl } from '../../src/features/projector/model.ts';

const fixture = () => ({
  contract_version: 1, room_id: 'room', current_run_id: 'run', version: 10,
  server_time: '2026-01-01T00:00:00Z',
  run: { id: 'run', phase: 'choosing', lobby_deadline_at: null },
  round: { id: 'round', choosing_deadline_at: '2026-01-01T00:00:15Z', reveal_deadline_at: null },
  roster: [{ participant_id: 'a', nickname: '<script>no</script>', kind: 'human', total_cents: 1599, rank: 1, user_id: 'private-auth-id' }],
  me: { role: 'participant', choice: { option_id: 'secret' }, record: { best_cents: 99999 } },
  reveal: { results: [{ choice_option_id: 'secret' }] }, final: { champion_ids: ['a'] },
});

test('choosing projection drops caller receipt, identity extras and premature results', () => {
  const view = publicProjection(fixture());
  assert.equal(view.reveal, null);
  assert.equal(view.final, null);
  assert.equal('me' in view, false);
  assert.equal('user_id' in view.roster[0], false);
  assert.equal(JSON.stringify(view).includes('secret'), false);
  assert.equal(view.roster[0].total_cents, 1599);
});

test('reveal and final appear only in their authoritative phases', () => {
  const snapshot = fixture();
  snapshot.run.phase = 'reveal';
  assert.deepEqual(publicProjection(snapshot).reveal, snapshot.reveal);
  assert.equal(publicProjection(snapshot).final, null);
  snapshot.run.phase = 'finished';
  assert.deepEqual(publicProjection(snapshot).final, snapshot.final);
});

test('server-aligned countdown clamps at zero without changing phase', () => {
  const snapshot = publicProjection(fixture());
  assert.equal(remainingSeconds(snapshot, Date.parse('2026-01-01T00:00:00Z')), 15);
  assert.equal(remainingSeconds(snapshot, Date.parse('2026-01-01T00:00:14.500Z')), 1);
  assert.equal(remainingSeconds(snapshot, Date.parse('2026-01-01T00:01:00Z')), 0);
  assert.equal(snapshot.run.phase, 'choosing');
  snapshot.run.phase = 'finished';
  assert.equal(remainingSeconds(snapshot, Date.now()), null);
});

test('room versions reject delayed snapshots, including across replay', () => {
  const current = publicProjection(fixture());
  assert.equal(acceptSnapshot(current, { ...current, version: 9 }), false);
  assert.equal(acceptSnapshot(current, { ...current, room_id: 'other' }), false);
  assert.equal(acceptSnapshot(current, { ...current, version: 11, run: { ...current.run, id: 'replay' } }), true);
});

test('money uses integer cents without losing cents in display', () => {
  assert.match(dollars(1599), /15[.,]99/);
  assert.match(dollars(0), /0[.,]00/);
});

test('join URL targets the player route and excludes incoming tokens and projector queries', () => {
  const url = new URL(playerJoinUrl('https://example.test/projector?token=private#session', 'room-id'));
  assert.equal(url.pathname, '/');
  assert.deepEqual([...url.searchParams], [['room', 'room-id']]);
  assert.equal(url.hash, '');
});
