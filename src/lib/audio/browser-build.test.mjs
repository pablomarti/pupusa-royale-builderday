import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { OUTPUT_PATH, isCurrent } from './export-browser.mjs';
import * as source from './index.ts';
import { MIDI_BYTES } from './fake-web-audio.mjs';

test('public/audio/player.js is generated from the current index.ts', () => {
  assert.ok(isCurrent(), 'run: node src/lib/audio/export-browser.mjs');
  const text = readFileSync(OUTPUT_PATH, 'utf8');
  assert.doesNotMatch(text, /^\s*import\s/m, 'browser build must be self-contained');
});

test('the browser build exposes the same API and parses the MIDI identically', async () => {
  const player = await import('../../../public/audio/player.js');
  assert.deepEqual(Object.keys(player).sort(), Object.keys(source).sort());
  assert.deepEqual(player.parseMidi(MIDI_BYTES), source.parseMidi(MIDI_BYTES));
  const audio = player.createGameAudio({ storage: null, document: null, window: null });
  assert.equal(audio.getStatus(), 'locked');
  audio.dispose();
});
