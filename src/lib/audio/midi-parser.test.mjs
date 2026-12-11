import assert from 'node:assert/strict';
import { test } from 'node:test';

import { MidiParseError, parseMidi } from './index.ts';
import { MIDI_BYTES } from './fake-web-audio.mjs';

function smf(tracks, { format = 1, division = 480, declared = tracks.length } = {}) {
  const parts = [
    [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, format, declared >> 8, declared & 0xff, division >> 8, division & 0xff],
  ];
  for (const body of tracks) {
    const n = body.length;
    parts.push([0x4d, 0x54, 0x72, 0x6b, (n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff, ...body]);
  }
  return new Uint8Array(parts.flat());
}
const EOT = [0x00, 0xff, 0x2f, 0x00];

test('parses the canonical theme: tempo, meter, loop length, programs and every note', () => {
  const song = parseMidi(MIDI_BYTES);
  assert.equal(song.format, 1);
  assert.equal(song.ppq, 480);
  assert.equal(song.trackCount, 5);
  assert.equal(song.tempo, 500000);
  assert.deepEqual(song.meter, { numerator: 2, denominator: 4 });
  assert.equal(song.endTick, 15360);
  assert.deepEqual(song.programs, { 0: 80, 1: 38, 2: 81 });
  const perChannel = {};
  for (const n of song.notes) perChannel[n.channel] = (perChannel[n.channel] ?? 0) + 1;
  assert.deepEqual(perChannel, { 0: 67, 1: 40, 2: 126, 9: 158 }); // matches the Python validator
  for (const n of song.notes) assert.ok(n.tick < n.endTick && n.endTick <= 15360);
  for (let i = 1; i < song.notes.length; i += 1) assert.ok(song.notes[i - 1].tick <= song.notes[i].tick);
  assert.equal(parseMidi(MIDI_BYTES.slice().buffer).notes.length, 391, 'accepts ArrayBuffer input');
});

test('running status and velocity-zero note-offs', () => {
  const song = parseMidi(
    smf([[0x00, 0x90, 0x3c, 0x64, 0x00, 0x40, 0x50, 0x83, 0x60, 0x3c, 0x00, 0x00, 0x40, 0x00, ...EOT]]),
  );
  assert.deepEqual(
    song.notes.map((n) => [n.pitch, n.tick, n.endTick, n.velocity]),
    [
      [60, 0, 480, 100],
      [64, 0, 480, 80],
    ],
  );
  assert.equal(song.tempo, 500000, 'defaults to 120 BPM without a tempo event');
});

test('running status across program change, explicit note-off and controller', () => {
  const song = parseMidi(
    smf([[0x00, 0xc1, 0x26, 0x00, 0xb1, 0x07, 0x70, 0x00, 0x91, 0x2b, 0x70, 0x60, 0x81, 0x2b, 0x40, 0x00, 0x91, 0x2d, 0x70, 0x60, 0x2d, 0x00, ...EOT]]),
  );
  assert.deepEqual(song.programs, { 1: 38 });
  assert.deepEqual(song.volumes, { 1: 0x70 });
  assert.deepEqual(
    song.notes.map((n) => [n.channel, n.pitch, n.tick, n.endTick]),
    [
      [1, 43, 0, 96],
      [1, 45, 96, 192],
    ],
  );
});

test('skips well-formed irrelevant metadata, sysex and unknown chunks', () => {
  const data = smf([[0x00, 0xff, 0x01, 0x02, 0x68, 0x69, 0x00, 0xf0, 0x03, 0x7e, 0x7f, 0xf7, 0x00, 0x90, 0x3c, 0x40, 0x10, 0x80, 0x3c, 0x00, ...EOT]]);
  const withUnknown = new Uint8Array([...data.slice(0, 14), 0x58, 0x46, 0x49, 0x48, 0, 0, 0, 2, 0x61, 0x62, ...data.slice(14)]);
  assert.equal(parseMidi(withUnknown).notes.length, 1);
});

test('rejects malformed and unsupported files', () => {
  const good = [0x00, 0x90, 0x3c, 0x64, 0x10, 0x80, 0x3c, 0x40, ...EOT];
  const base = smf([good]);
  const cases = {
    empty: new Uint8Array(),
    'bad magic': new Uint8Array([0x4d, 0x54, 0x68, 0x78, ...base.slice(4)]),
    'short header': new Uint8Array([...base.slice(0, 4), 0, 0, 0, 5, ...base.slice(8)]),
    'track count mismatch': smf([good], { declared: 2 }),
    'format 2': smf([good], { format: 2 }),
    'format 0 with two tracks': smf([good, good], { format: 0 }),
    'SMPTE division': smf([good], { division: 0xe728 }),
    'track overrun': new Uint8Array([...base.slice(0, 18), 0, 0, 3, 0xe7, ...base.slice(22)]),
    'missing end of track': smf([good.slice(0, -4)]),
    'data after end of track': smf([[...good, 0x00, 0x90, 0x3c, 0x64]]),
    'status where data expected': smf([[0x00, 0x90, 0x3c, 0x94, ...EOT]]),
    'running status without status': smf([[0x00, 0x3c, 0x64, ...EOT]]),
    'meta cancels running status': smf([[0x00, 0x90, 0x3c, 0x64, 0x00, 0xff, 0x01, 0x01, 0x78, 0x10, 0x3c, 0x00, ...EOT]]),
    'vlq too long': smf([[0x81, 0x81, 0x81, 0x81, 0x01, 0x90, 0x3c, 0x64, ...EOT]]),
    'realtime byte': smf([[0x00, 0xf8, ...EOT]]),
    'tempo change mid-file': smf([[0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20, 0x10, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20, ...EOT]]),
    'tempo not at tick 0': smf([[0x10, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20, ...EOT]]),
    'bad tempo length': smf([[0x00, 0xff, 0x51, 0x02, 0x07, 0xa1, ...EOT]]),
    'meter change': smf([[0x00, 0xff, 0x58, 0x04, 2, 2, 24, 8, 0x10, 0xff, 0x58, 0x04, 3, 2, 24, 8, ...EOT]]),
    'meta overruns track': smf([[0x00, 0xff, 0x01, 0x7f, 0x41, ...EOT]]),
    'note-off without note-on': smf([[0x00, 0x80, 0x3c, 0x40, ...EOT]]),
    'note never released': smf([[0x00, 0x90, 0x3c, 0x64, ...EOT]]),
    'overlapping restrike': smf([[0x00, 0x90, 0x3c, 0x64, 0x10, 0x3c, 0x64, 0x10, 0x3c, 0x00, 0x10, 0x3c, 0x00, ...EOT]]),
  };
  for (const [label, bytes] of Object.entries(cases)) {
    assert.throws(() => parseMidi(bytes), MidiParseError, label);
  }
});

test('every truncation of the real file is rejected with MidiParseError', () => {
  for (let cut = 0; cut < MIDI_BYTES.length; cut += 1) {
    assert.throws(() => parseMidi(MIDI_BYTES.subarray(0, cut)), MidiParseError, `cut at ${cut}`);
  }
});
