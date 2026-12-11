import assert from 'node:assert/strict';
import { after, test } from 'node:test';

import { STORAGE_KEY, createGameAudio } from './index.ts';
import {
  FakeAudioContext,
  fakeAbortController,
  fakeDocument,
  fakeFetch,
  fakeTimers,
  flush,
  memoryStorage,
  throwingStorage,
} from './fake-web-audio.mjs';

const unhandled = [];
process.on('unhandledRejection', (reason) => unhandled.push(reason));
after(() => assert.deepEqual(unhandled, [], 'no promise rejection may escape the audio module'));

function setup({ resumeMode = 'resolve', fetchModes = ['ok'], storage = memoryStorage(), contextFails = false } = {}) {
  const contexts = [];
  const timers = fakeTimers();
  const doc = fakeDocument();
  const win = fakeDocument();
  const fetch = fakeFetch(...fetchModes);
  const aborts = [];
  let contextRequests = 0;
  const audio = createGameAudio({
    createContext() {
      contextRequests += 1;
      if (contextFails) throw new Error('NotSupportedError');
      const ctx = new FakeAudioContext({ resumeMode });
      contexts.push(ctx);
      return ctx;
    },
    fetch,
    storage,
    document: doc,
    window: win,
    timers,
    createAbortController() {
      const controller = fakeAbortController();
      aborts.push(controller);
      return controller;
    },
  });
  const h = {
    audio,
    contexts,
    timers,
    doc,
    win,
    fetch,
    storage,
    aborts,
    get contextRequests() {
      return contextRequests;
    },
    get ctx() {
      return contexts[contexts.length - 1];
    },
    /** Advance the audio clock and timers together in 25 ms poll steps. */
    step(seconds, onStep) {
      for (let i = 0; i < Math.round((seconds * 1000) / 25); i += 1) {
        if (h.ctx) h.ctx.currentTime += 0.025;
        timers.advance(25);
        onStep?.();
      }
    },
    cues: () => (h.ctx ? h.ctx.cueSources().length : 0),
    music: () => (h.ctx ? h.ctx.musicSources().length : 0),
  };
  return h;
}

async function activated(options) {
  const h = setup(options);
  await h.audio.activate();
  await flush();
  return h;
}

const ev = {
  open: (runId, roundId) => ({ type: 'round-open', runId, roundId }),
  choice: (runId, roundId) => ({ type: 'choice-accepted', runId, roundId }),
  tick: (runId, roundId, remaining) => ({ type: 'countdown-tick', runId, roundId, remaining }),
  reveal: (runId, roundId) => ({ type: 'reveal', runId, roundId }),
  money: (runId, roundId, amountCents) => ({ type: 'money-awarded', runId, roundId, amountCents }),
  finish: (runId) => ({ type: 'run-finished', runId }),
};

function assertSilentAfter(ctx, time, sources = ctx.sources) {
  for (const s of sources) assert.ok(!s.soundsAfter(time), `source ${s.kind} at ${s.startTime} still sounds after ${time}`);
}

test('defaults to locked and silent: nothing is created before an explicit activation', async () => {
  const h = setup();
  assert.equal(h.audio.getStatus(), 'locked');
  h.audio.handle(ev.open('run', 'r1'));
  h.audio.setMusicPlaying(true);
  h.step(1);
  await flush();
  assert.equal(h.contextRequests, 0);
  assert.equal(h.fetch.calls.length, 0);
  assert.equal(h.timers.pending, 0);
  assert.equal(h.doc.listenerCount('visibilitychange'), 0);
  assert.equal(h.audio.getDiagnostics().contextState, 'none');
});

test('activation creates and resumes the context synchronously inside the gesture', async () => {
  const h = setup();
  const statuses = [];
  h.audio.subscribe((s) => statuses.push(s));
  const pending = h.audio.activate();
  assert.equal(h.contexts.length, 1, 'context created before any await');
  assert.equal(h.ctx.resumeCalls, 1, 'resume() called before any await');
  await pending;
  await flush();
  assert.equal(h.audio.getStatus(), 'ready');
  assert.equal(statuses.at(-1), 'ready');
  assert.equal(h.fetch.calls.length, 1);
  assert.equal(h.fetch.calls[0].url, '/audio/pupusa-royale.mid');
  assert.equal(h.audio.getDiagnostics().music, 'ready');
  assert.deepEqual(JSON.parse(h.storage.map.get(STORAGE_KEY)), { version: 1, muted: false });
  assert.equal(h.ctx.master.gain.target(), 0.8);
  await h.audio.activate(); // repeat activation is harmless
  assert.equal(h.contexts.length, 1);
  assert.equal(h.fetch.calls.length, 1);
});

test('mute preference: versioned, never bypasses the gesture, survives broken storage', async () => {
  const saved = (value) => memoryStorage({ [STORAGE_KEY]: value });
  assert.equal(setup({ storage: saved(JSON.stringify({ version: 1, muted: true })) }).audio.getStatus(), 'muted');
  const unmuted = setup({ storage: saved(JSON.stringify({ version: 1, muted: false })) });
  assert.equal(unmuted.audio.getStatus(), 'locked', 'saved unmuted still needs a gesture');
  assert.equal(unmuted.contextRequests, 0);
  assert.equal(setup({ storage: saved('{oops') }).audio.getStatus(), 'locked');
  assert.equal(setup({ storage: saved(JSON.stringify({ version: 2, muted: true })) }).audio.getStatus(), 'locked');

  const broken = setup({ storage: throwingStorage() });
  assert.equal(broken.audio.getStatus(), 'locked');
  await broken.audio.activate();
  assert.equal(broken.audio.getStatus(), 'ready');
  broken.audio.setMuted(true);
  assert.equal(broken.audio.getStatus(), 'muted', 'falls back to in-memory preference');

  const none = setup({ storage: null });
  await none.audio.activate();
  assert.equal(none.audio.getStatus(), 'ready');

  const muted = setup({ storage: saved(JSON.stringify({ version: 1, muted: true })) });
  muted.audio.setMuted(false); // unmuting after reload activates within that gesture
  assert.equal(muted.ctx.resumeCalls, 1);
  await flush();
  assert.equal(muted.audio.getStatus(), 'ready');
});

test('music is scheduled from the MIDI on the audio clock and loops on exact 16 s boundaries', async () => {
  const h = await activated();
  h.audio.setMusicPlaying(true);
  assert.equal(h.timers.intervals, 1);
  let maxVoices = 0;
  h.step(16.6, () => {
    const d = h.audio.getDiagnostics();
    maxVoices = Math.max(maxVoices, d.activeVoices);
    // Nothing is scheduled further ahead than the 100 ms lookahead.
    for (const s of h.ctx.sources) assert.ok(s.startTime <= h.ctx.currentTime + 0.1 + 1e-9);
  });
  const d = h.audio.getDiagnostics();
  assert.equal(d.loopCount, 1);
  assert.equal(d.restarts, 0);
  assert.equal(d.musicPlaying, true);
  assert.ok(maxVoices > 0 && maxVoices <= 24, `voices ${maxVoices}`);
  const starts = h.ctx.musicSources().map((s) => s.startTime);
  const first = Math.min(...starts);
  assert.ok(Math.abs(first - 0.06) < 1e-9, 'first downbeat after a short lead-in');
  assert.ok(starts.some((t) => Math.abs(t - (first + 16)) < 1e-9), 'second loop starts exactly 16 s later');
  const waves = new Set(h.ctx.musicSources().map((s) => s.type ?? 'noise'));
  for (const wave of ['square', 'triangle', 'sawtooth', 'noise']) assert.ok(waves.has(wave), `uses ${wave}`);
  // One loop holds 391 notes; with lookahead nothing beyond the second loop's first beats exists.
  assert.ok(h.music() >= 391 && h.music() < 391 + 40, `scheduled ${h.music()}`);
});

test('a foreground stall skips missed notes and restarts on a fresh boundary without a burst', async () => {
  const h = await activated();
  h.audio.setMusicPlaying(true);
  h.step(2);
  const before = h.ctx.sources.length;
  h.ctx.currentTime += 5; // timers frozen for 5 s
  h.timers.advance(25);
  const now = h.ctx.currentTime;
  const fresh = h.ctx.sources.slice(before);
  assert.equal(h.audio.getDiagnostics().restarts, 1);
  assert.ok(fresh.length > 0 && fresh.length <= 8, `${fresh.length} notes after stall`);
  for (const s of fresh) assert.ok(s.startTime >= now + 0.059, 'nothing scheduled in the past');
});

test('muting stops scheduled sound immediately, persists, and never replays muted events', async () => {
  const h = await activated();
  h.audio.setMusicPlaying(true);
  h.step(1);
  h.audio.handle(ev.open('run', 'r1'));
  const muteAt = h.ctx.currentTime;
  h.audio.setMuted(true);
  assertSilentAfter(h.ctx, muteAt + 0.05);
  assert.equal(h.ctx.master.gain.target(), 0);
  assert.equal(h.audio.getStatus(), 'muted');
  assert.equal(h.audio.getDiagnostics().activeVoices, 0);
  assert.equal(h.timers.intervals, 0, 'scheduler stopped');
  assert.equal(JSON.parse(h.storage.map.get(STORAGE_KEY)).muted, true);

  const total = h.ctx.sources.length;
  h.audio.handle(ev.choice('run', 'r1'));
  h.audio.handle(ev.reveal('run', 'r1'));
  h.step(1);
  assert.equal(h.ctx.sources.length, total, 'muted controller creates nothing');

  const cuesBefore = h.cues();
  h.audio.setMuted(false);
  await flush();
  h.step(0.5);
  assert.equal(h.audio.getStatus(), 'ready');
  assert.equal(h.cues(), cuesBefore, 'events heard while muted are not replayed');
  assert.ok(h.music() > 0 && h.audio.getDiagnostics().musicPlaying, 'requested music restarts from bar 1');
});

test('hidden tab cancels and suspends; visible stays paused until the caller refreshes', async () => {
  const h = await activated();
  h.audio.setMusicPlaying(true);
  h.step(1);
  h.audio.handle(ev.open('run', 'r1'));
  const hideAt = h.ctx.currentTime;
  h.doc.setVisibility('hidden');
  await flush();
  assertSilentAfter(h.ctx, hideAt);
  assert.equal(h.ctx.suspendCalls, 1);
  assert.equal(h.timers.intervals, 0);
  assert.equal(h.audio.getDiagnostics().musicRequested, false, 'music request invalidated');

  h.doc.setVisibility('visible');
  h.step(1);
  h.audio.handle(ev.choice('run', 'r1')); // live event before refresh: dropped, never queued
  await flush();
  const count = h.ctx.sources.length;
  h.step(1);
  assert.equal(h.ctx.sources.length, count, 'still paused after becoming visible');
  assert.equal(h.ctx.resumeCalls, 1);

  const cues = h.cues();
  h.audio.setMusicPlaying(true); // caller refreshed authoritative state
  assert.equal(h.ctx.resumeCalls, 2);
  await flush();
  h.step(0.5);
  assert.ok(h.audio.getDiagnostics().musicPlaying);
  assert.ok(h.ctx.sources.length > count);
  assert.equal(h.cues(), cues, 'no missed cue is replayed');
  h.audio.handle(ev.choice('run', 'r1'));
  assert.equal(h.cues(), cues, 'event already presented while paused stays deduplicated');
});

test('page exit behaves like hidden and aborts a pending load without spending the retry', async () => {
  const h = setup({ fetchModes: ['deferred', 'ok'] });
  await h.audio.activate();
  await flush();
  assert.equal(h.audio.getDiagnostics().music, 'loading');
  h.win.dispatch('pagehide');
  assert.equal(h.aborts[0].signal.aborted, true);
  h.fetch.deferred[0].resolve();
  await flush();
  assert.equal(h.audio.getDiagnostics().music, 'idle', 'late response ignored');
  await h.audio.activate();
  await flush();
  assert.equal(h.audio.getDiagnostics().music, 'ready');
});

test('an interruption needs a refresh, and a blocked resume asks for a new gesture', async () => {
  const h = await activated();
  h.audio.setMusicPlaying(true);
  h.step(1);
  const at = h.ctx.currentTime;
  h.ctx.interrupt();
  await flush();
  assertSilentAfter(h.ctx, at);
  assert.equal(h.audio.getDiagnostics().musicPlaying, false);

  h.ctx.resumeMode = 'blocked';
  h.audio.setMusicPlaying(true);
  await flush();
  assert.equal(h.audio.getStatus(), 'locked', 'UI must show the activation control again');
  assert.equal(h.audio.getDiagnostics().lastError, 'resume-blocked');

  h.ctx.resumeMode = 'resolve';
  await h.audio.activate();
  await flush();
  h.step(0.2);
  assert.equal(h.audio.getStatus(), 'ready');
  assert.ok(h.audio.getDiagnostics().musicPlaying);
});

test('rejected or hanging resume is contained and reported as locked', async () => {
  const rejected = setup({ resumeMode: 'reject' });
  await rejected.audio.activate();
  await flush();
  assert.equal(rejected.audio.getStatus(), 'locked');
  rejected.audio.handle(ev.open('run', 'r1'));
  assert.equal(rejected.ctx.sources.length, 0);

  const hanging = setup({ resumeMode: 'hang' });
  const pending = hanging.audio.activate();
  hanging.timers.advance(1500);
  await pending;
  assert.equal(hanging.audio.getStatus(), 'locked');
  hanging.ctx.pendingResume(); // browser eventually allows it
  await flush();
  assert.equal(hanging.audio.getStatus(), 'ready');
});

test('unavailable Web Audio is reported without throwing into the game', async () => {
  const h = setup({ contextFails: true });
  await h.audio.activate();
  assert.equal(h.audio.getStatus(), 'unavailable');
  h.audio.handle(ev.open('run', 'r1'));
  h.audio.setMusicPlaying(true);
  h.audio.setMuted(true);
  assert.equal(h.audio.getStatus(), 'unavailable');
  assert.equal(h.fetch.calls.length, 0);
});

test('failed MIDI keeps effects working and retries once on the next explicit activation', async () => {
  const h = await activated({ fetchModes: ['reject', 'ok'] });
  assert.equal(h.audio.getDiagnostics().music, 'failed');
  assert.equal(h.audio.getStatus(), 'ready');
  h.audio.handle(ev.open('run', 'r1'));
  assert.equal(h.cues(), 2, 'cue still plays');
  h.audio.setMusicPlaying(true);
  await flush();
  assert.equal(h.fetch.calls.length, 1, 'no automatic retry');
  assert.equal(h.music(), 0);
  await h.audio.activate();
  await flush();
  h.step(0.2);
  assert.equal(h.fetch.calls.length, 2);
  assert.equal(h.audio.getDiagnostics().music, 'ready');
  assert.ok(h.music() > 0, 'music starts once the retry succeeds');

  const twice = await activated({ fetchModes: ['http-error', 'invalid'] });
  await twice.audio.activate();
  await flush();
  assert.equal(twice.audio.getDiagnostics().lastError, 'midi-invalid');
  await twice.audio.activate();
  await flush();
  assert.equal(twice.fetch.calls.length, 2, 'never polls the asset indefinitely');
  assert.equal(twice.audio.getDiagnostics().music, 'failed');
});

test('events are deduplicated, stale rounds/runs ignored and IDs never compared lexically', async () => {
  const h = await activated();
  const expectCues = (event, added, label) => {
    const before = h.cues();
    h.audio.handle(event);
    assert.equal(h.cues() - before, added, label);
    h.step(1.5); // let each cue finish so priority rules do not interfere
  };
  expectCues(ev.open('run1', 'r1'), 2, 'round-open');
  expectCues(ev.open('run1', 'r1'), 0, 'duplicate round-open');
  expectCues(ev.tick('run1', 'r1', 3), 1, 'tick 3');
  expectCues(ev.tick('run1', 'r1', 3), 0, 'duplicate tick 3');
  expectCues(ev.tick('run1', 'r1', 2), 1, 'tick 2');
  expectCues(ev.tick('run1', 'r1', 3), 0, 'late tick 3');
  expectCues(ev.choice('run1', 'r1'), 1, 'choice accepted');
  expectCues(ev.choice('run1', 'r1'), 0, 'duplicate choice');
  expectCues(ev.reveal('run1', 'r1'), 4, 'reveal');
  expectCues(ev.tick('run1', 'r1', 1), 0, 'tick after reveal');
  expectCues(ev.money('run1', 'r1', 500), 4, 'positive payout arpeggio');
  expectCues(ev.money('run1', 'r1', -100), 0, 'one payout per round');
  expectCues(ev.open('run1', 'a'), 2, 'next round with a lexically smaller id');
  expectCues(ev.reveal('run1', 'r1'), 0, 'old round reveal');
  expectCues(ev.open('run1', 'r1'), 0, 'old round cannot reopen');
  expectCues(ev.money('run1', 'a', 0), 1, 'neutral payout pluck');
  expectCues(ev.finish('run1'), 7, 'run finished');
  expectCues(ev.finish('run1'), 0, 'duplicate finish');
  expectCues(ev.open('run1', 'b'), 0, 'finished run stays closed');
  expectCues(ev.open('run0', 'x'), 2, 'new run with a lexically smaller id');
  expectCues(ev.choice('run1', 'a'), 0, 'old run event');
  expectCues(ev.finish('run1'), 0, 'old run finish');
  for (const bad of [null, 42, {}, { type: 'toString', runId: 'x', roundId: 'y' }, ev.open('', 'r'), ev.tick('run0', 'x', 4), ev.money('run0', 'x', Number.NaN)]) {
    assert.doesNotThrow(() => h.audio.handle(bad));
  }
  assert.equal(h.cues(), 2 + 1 + 1 + 1 + 4 + 4 + 2 + 1 + 7 + 2);
});

test('retained event keys stay bounded across many rounds', async () => {
  const h = await activated();
  for (let i = 0; i < 200; i += 1) {
    h.audio.handle(ev.open('run', `round-${i}`));
    h.step(0.25);
  }
  const cues = h.cues();
  h.audio.handle(ev.open('run', 'round-198'));
  h.audio.handle(ev.reveal('run', 'round-150'));
  assert.equal(h.cues(), cues, 'recent closed rounds are still ignored');
  assert.equal(cues, 400);
});

test('cue priority: reveal cancels a tick, payout waits for reveal (bounded), finish cancels pending cues', async () => {
  const h = await activated();
  h.audio.setMusicPlaying(true);
  h.step(1);
  h.audio.handle(ev.open('run', 'r1'));
  h.step(1);
  const t = h.ctx.currentTime;
  h.audio.handle(ev.tick('run', 'r1', 3));
  const tick = h.ctx.cueSources().at(-1);
  h.audio.handle(ev.reveal('run', 'r1'));
  assert.ok(!tick.soundsAfter(t + 0.001), 'tick cancelled by reveal');
  const ducked = h.ctx.musicBus.gain.events.some(([kind, value]) => kind === 'linear' && Math.abs(value - 0.275) < 1e-9);
  assert.ok(ducked, 'music ducked about 6 dB under the reveal');

  const before = h.cues();
  h.audio.handle(ev.money('run', 'r1', 2500));
  const payout = h.ctx.cueSources().slice(before);
  assert.equal(payout.length, 4);
  const firstStart = Math.min(...payout.map((s) => s.startTime));
  assert.ok(firstStart >= t + 0.45 && firstStart <= t + 0.6, `payout waits for reveal: ${firstStart - t}`);

  h.audio.handle(ev.finish('run'));
  for (const s of payout) assert.ok(!s.soundsAfter(t), 'pending payout cancelled by finish');
  assert.equal(h.audio.getDiagnostics().musicRequested, false, 'finish fades the loop');
  h.step(0.5);
  assert.equal(h.audio.getDiagnostics().musicPlaying, false);
});

test('voice budget never exceeds 24, cues take priority over music', async () => {
  const h = await activated();
  h.audio.setMusicPlaying(true);
  h.step(0.5);
  for (let i = 0; i < 20; i += 1) h.audio.handle(ev.open('run', `burst-${i}`));
  assert.ok(h.audio.getDiagnostics().activeVoices <= 24);
  h.step(2, () => assert.ok(h.audio.getDiagnostics().activeVoices <= 24));
});

test('dispose cancels sound, timers, listeners and pending work; late results are ignored', async () => {
  const h = await activated();
  h.audio.setMusicPlaying(true);
  h.step(1);
  h.audio.handle(ev.open('run', 'r1'));
  const at = h.ctx.currentTime;
  const statuses = [];
  h.audio.subscribe((s) => statuses.push(s));
  h.audio.dispose();
  assertSilentAfter(h.ctx, at);
  assert.equal(h.timers.pending, 0);
  assert.equal(h.ctx.closeCalls, 1);
  assert.equal(h.doc.listenerCount('visibilitychange'), 0);
  assert.equal(h.win.listenerCount('pagehide'), 0);
  for (const call of [
    () => h.audio.handle(ev.choice('run', 'r1')),
    () => h.audio.setMusicPlaying(true),
    () => h.audio.setMuted(false),
    () => h.audio.dispose(),
    () => h.audio.subscribe(() => {})(),
  ]) {
    assert.doesNotThrow(call);
  }
  await h.audio.activate();
  assert.equal(h.contexts.length, 1, 'no new context after dispose');
  assert.deepEqual(statuses, []);

  // Dispose while resume is still pending.
  const hanging = setup({ resumeMode: 'hang' });
  const pending = hanging.audio.activate();
  hanging.audio.setMusicPlaying(true);
  hanging.audio.dispose();
  hanging.ctx.pendingResume();
  await pending;
  await flush();
  hanging.timers.advance(2000);
  assert.equal(hanging.ctx.sources.length, 0);
  assert.equal(hanging.timers.pending, 0);

  // Dispose while the MIDI fetch is in flight.
  const loading = setup({ fetchModes: ['deferred'] });
  await loading.audio.activate();
  loading.audio.setMusicPlaying(true);
  await flush();
  loading.audio.dispose();
  assert.equal(loading.aborts[0].signal.aborted, true);
  loading.fetch.deferred[0].resolve();
  await flush();
  loading.timers.advance(1000);
  assert.equal(loading.ctx.sources.length, 0, 'late fetch cannot restart disposed audio');
});

test('remounting creates one set of listeners; faulty status listeners are contained', async () => {
  const doc = fakeDocument();
  const make = () =>
    createGameAudio({
      createContext: () => new FakeAudioContext(),
      fetch: fakeFetch('ok'),
      storage: null,
      document: doc,
      window: null,
      timers: fakeTimers(),
    });
  const first = make();
  await first.activate();
  first.dispose();
  const second = make();
  const seen = [];
  second.subscribe(() => {
    throw new Error('UI bug');
  });
  const unsubscribe = second.subscribe((s) => seen.push(s));
  await second.activate();
  await flush();
  assert.equal(doc.listenerCount('visibilitychange'), 1);
  assert.equal(second.getStatus(), 'ready');
  unsubscribe();
  second.setMuted(true);
  assert.equal(second.getStatus(), 'muted');
  assert.ok(seen.includes('ready') && !seen.includes('muted'));
  second.dispose();
  assert.equal(doc.listenerCount('visibilitychange'), 0);
});
