import assert from 'node:assert/strict';
import { test } from 'node:test';

const BROWSER_GLOBALS = ['window', 'document', 'localStorage', 'AudioContext', 'webkitAudioContext', 'navigator'];

test('importing the module touches no browser globals and starts nothing (SSR safe)', async () => {
  const touched = [];
  const saved = new Map();
  for (const name of BROWSER_GLOBALS) {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, {
      configurable: true,
      get() {
        touched.push(name);
        return undefined;
      },
    });
  }
  try {
    const mod = await import('./index.ts?import-safety');
    assert.deepEqual(touched, [], 'import must not read browser globals');
    assert.equal(typeof mod.createGameAudio, 'function');

    // Server render / non-browser runtime: the factory works and stays silent.
    const audio = mod.createGameAudio();
    assert.equal(audio.getStatus(), 'locked');
    audio.handle({ type: 'round-open', runId: 'run', roundId: 'r1' });
    audio.setMusicPlaying(true);
    await audio.activate(); // no AudioContext here
    assert.equal(audio.getStatus(), 'unavailable');
    assert.equal(touched.includes('AudioContext'), true, 'context lookup happens only on activation');
    audio.dispose();
  } finally {
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  }
});
