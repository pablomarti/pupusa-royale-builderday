# Pupusa Royale theme: "Xuc del Comal"

An original chiptune loop for Pupusa Royale, inspired by Salvadoran xuc and cumbia. The style takes the
two-beat bass, offbeat chord stabs, and guiro scrape with rim and kick. None of the melody, bass line,
rhythm pattern, or sound comes from an existing song or sample.

| File | Role |
| --- | --- |
| `pupusa-royale.mid` | **Canonical asset.** Standard MIDI File, type 1, 480 PPQ, 120 BPM, 2/4, 16 bars = 16.0 s, loops seamlessly |
| `pupusa-royale-preview.wav` | Listening preview only, rendered from the MIDI bytes by a built-in synth (mono, 22,050 Hz, 16-bit, exactly 16 s) |

## Track map

Channels and GM programs are zero-based (programs as sent in the Program Change byte).

| Track | Name | Channel | GM program | Part |
| --- | --- | --- | --- | --- |
| 0 | Conductor | – | – | Title, tempo 500,000 µs/quarter, 2/4, G major key signature, section markers |
| 1 | Lead - square | 0 | 80 (Lead 1, square) | Syncopated call-and-response melody |
| 2 | Bass - synth | 1 | 38 (Synth Bass 1) | Two-beat bass: root on beat 1, fifth on beat 2, walking pickups |
| 3 | Chords - saw | 2 | 81 (Lead 2, sawtooth) | Offbeat stabs, doubled to sixteenths in B |
| 4 | Percussion | 9 | – (GM drums) | Kick 36, rim 37, short/long guiro 73/74, timbales 65/66 for fills |

## Form

| Bars | Section | Harmony (one chord per bar) |
| --- | --- | --- |
| 1–4 | A: call (1–2) and response (3–4) | G G D G |
| 5–8 | A2: same call, a climbing response, cadence and pickup | G C D G |
| 9–12 | B: contrasting 3+3+2 tresillo arpeggios, lighter kick, busier rim | Em C Am D7 |
| 13–16 | Turnaround: choppy syncopation and a timbale fill that leads back to bar 1 | G C Am/D D7 |

## Originality

- The melody, bass, harmony voicings and drum patterns were composed for this project and are written
  out in `src/lib/audio/score.py`. They are not transcribed or adapted from any existing tune.
- The preview contains no samples. Every sound is synthesized in `src/lib/audio/synth.py` from pulse,
  triangle, sawtooth and LFSR-noise generators.

## Regenerate and verify

Everything uses the Python 3 standard library only. Run from the repository root:

```sh
python3 -B src/lib/audio/export.py           # write both files from the score
python3 -B src/lib/audio/export.py --check   # exit 1 if committed files are stale
python3 -B src/lib/audio/validate.py         # independent structural check of .mid and .wav
python3 -B -m unittest discover -s src/lib/audio -p 'test_*.py'
```

Source modules in `src/lib/audio/`:

- `score.py`: editable score (one string per bar, in sixteenths) and the MIDI encoder, which uses running status
- `export.py`: writes the outputs and checks they are current
- `synth.py`: deterministic WAV renderer driven by the parsed MIDI
- `midifile.py`: strict MIDI reader, independent of the score. Handles running status, note pairing and the tempo map
- `validate.py`: checks the MIDI against the audio contract (format, PPQ, tempo, meter, duration, track/channel/program map, paired notes, groove rules) and checks the WAV format
- `test_audio.py`: tests the reader (running status, truncated and malformed files), the validator and deterministic export

Output is byte-for-byte deterministic. Edit `score.py`, run the export, and commit both files together.

## Browser playback

`src/lib/audio/index.ts` is a dependency-free, client-only module. It fetches and parses
`/audio/pupusa-royale.mid` in the browser, then schedules its notes through Web Audio. It never plays
the WAV, and it never uses native `.mid` playback or Web MIDI. Importing it touches no browser global,
so it is safe under SSR.

```ts
import { createGameAudio, type AudioEvent, type AudioStatus } from '$lib/audio'; // path per section 01

const audio = createGameAudio(); // one per page; options are optional test/host injections
audio.activate(): Promise<void>; // call synchronously in the "Activá el sonido" click; never rejects
audio.setMuted(muted: boolean): void; // false = unmute + activate inside that gesture; persisted
audio.setMusicPlaying(playing: boolean): void; // music during an active run (incl. reveal); false in lobby/finished
audio.handle(event: AudioEvent): void; // live presentation events only; never throws
audio.getStatus(): AudioStatus; // 'locked' | 'ready' | 'muted' | 'unavailable'
audio.subscribe(listener: (status: AudioStatus) => void): () => void; // on status or music-load change
audio.getDiagnostics(): AudioDiagnostics; // QA only: music state, context state, voices, loops, last error
audio.dispose(): void; // cancels sound, scheduler, fetch, listeners; closes the context
```

```ts
type AudioEvent =
  | { type: 'round-open'; runId: string; roundId: string }
  | { type: 'choice-accepted'; runId: string; roundId: string }
  | { type: 'countdown-tick'; runId: string; roundId: string; remaining: 3 | 2 | 1 }
  | { type: 'reveal'; runId: string; roundId: string }
  | { type: 'money-awarded'; runId: string; roundId: string; amountCents: number } // signed local round delta
  | { type: 'run-finished'; runId: string };
```

The module also exports `parseMidi(bytes)`, `MidiParseError`, `STORAGE_KEY` and `DEFAULT_MIDI_URL`.
`createGameAudio(options)` accepts `midiUrl`, `createContext`, `fetch`, `storage`, `document`, `window`,
`timers` and `createAbortController`. Production code needs none of them.

Behavior:

- **Silent by default.** Status starts as `locked` (or `muted` if that was saved). Nothing is created
  before `activate()`. The mute preference is stored as `{"version":1,"muted":…}` under
  `pupusa-royale.audio`, and storage errors fall back to memory. A saved unmuted preference still
  waits for a gesture.
- **Music.** The scheduler polls every 25 ms and looks 100 ms ahead on the AudioContext clock. The loop
  boundary is exactly 32 beats taken from the MIDI ticks. A stall longer than the lookahead skips the
  missed notes and restarts at bar 1, with no catch-up burst.
- **Voices.** Square lead, triangle bass, low-passed saw chords, a triangle-chirp kick, a band-passed
  rim, a toothed band-pass noise guiro and square timbales. Everything feeds a compressor. At most 24
  voices play at once: music yields to cues, and a cue can take over a lower-priority voice.
- **Cues.**
  - Priority: finish > reveal > payout > choice/open > countdown. A higher cue cancels lower pending
    ones.
  - Payout waits for the reveal to finish (at most 600 ms, otherwise it is dropped).
  - Reveal and finish duck the music about 6 dB.
  - Finish also fades out the loop.
- **Events.**
  - Duplicates are dropped, keyed by type, run, round and `remaining`.
  - After a new `round-open`, events for older rounds or runs are ignored. Memory for this is bounded,
    and IDs are never ordered by comparing them.
  - Countdown ticks after the reveal, or arriving out of order, are dropped.
  - Events received while muted, hidden or locked are recorded but never replayed.
- **Hidden tab, page exit or OS interruption.** Pending sound is cancelled, the context is suspended
  and the music request is cleared. When the page is visible again it stays silent until the caller
  refreshes game state and calls `setMusicPlaying(...)`. If the browser then refuses to resume, the
  status becomes `locked` and a new gesture is needed.
- **Failures.** A missing or invalid MIDI sets music to `failed` (effects keep working). It retries once
  on the next explicit `activate()`. Every promise is contained, and late async results after `dispose()`
  are ignored.

`public/audio/player.js` is generated from `index.ts` by Node's built-in `stripTypeScriptTypes`, so
the standalone preview runs the same source. `public/audio/preview.html` is a Spanish QA page with
sound and music toggles, buttons for each cue, the MIDI download link and live status figures. Serve
`public/` over HTTP and open `/audio/preview.html`.

```sh
node src/lib/audio/export-browser.mjs           # regenerate public/audio/player.js
node src/lib/audio/export-browser.mjs --check   # exit 1 if player.js is stale
node --test --test-timeout=10000 'src/lib/audio/*.test.mjs'   # Node 24: parser, controller, SSR import, build parity
```
