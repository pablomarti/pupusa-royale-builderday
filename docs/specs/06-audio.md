# 06 — Music and sound

## Purpose

Give Pupusa Royale an original Salvadoran arcade voice through a xuc/cumbia-inspired chiptune loop and clear, brief feedback. Music supports the secret choice → reveal → payout rhythm. Every instruction, deadline and result remains understandable with sound off. This is a specification only; implementation starts after integration approval.

## Must-have versus stretch

Must-have:

- An original, downloadable, valid Standard MIDI File at `public/audio/pupusa-royale.mid`, composed for this game. A renamed audio recording, JSON score or placeholder does not meet this requirement.
- Browser playback of that MIDI arrangement through an isolated Web Audio module; MIDI availability and audible playback are separate acceptance checks. Do not rely on the browser natively playing `.mid` or on Web MIDI hardware permissions.
- One seamless music loop and synthesized cues for the six proposed presentation events in the shared plan.
- Explicit user activation, a visible Spanish sound control with Salvadoran voseo, saved mute preference, hidden-tab suspension, bounded volume and graceful silent failure. Website-facing sound labels, accessibility text and error/loading messages stay in Spanish; keep instructions clear and use caliche naturally rather than forcing it into controls.
- Original melodies, harmony arrangement and sound effects. No quoted traditional, commercial or game melodies, borrowed MIDI, samples, soundfonts, remote audio services or attribution-dependent assets.

Stretch: a second arrangement for the final round, separate music/effect sliders, reduced repetition variations and an original victory MIDI. None blocks the first audio gate.

## Responsibilities and owned paths

Proposed future ownership, subject to integration:

- `public/audio/pupusa-royale.mid`: the actual musical deliverable.
- `public/audio/README.md`: composition credits, originality statement, tempo/meter/length, track/channel map and regeneration/playback instructions.
- `src/lib/audio/**`: score source, MIDI export utility, parser/scheduler, synthesizer, cue definitions and focused verification fixtures/checks. Confirm the source root with section 01 before implementation.
- This section owns audio behavior and asset correctness. Section 03 owns the sound button, accessible labels and gesture wiring; section 07 owns production listening checks and projector verification. No edits to their files are authorized by this spec.

No package/config edits or new dependencies are assumed. If a dependency proves necessary, propose it to section 01 and the integrator first. Keep asset loading local and same-origin.

## Composition and assets

Use a newly authored 16-bar loop at 120 BPM in 2/4: 32 quarter-note beats, nominally 16 seconds. The meter and tempo are creative choices, not a claim of a definitive traditional arrangement. Aim for xuc/cumbia-inspired dance energy through a two-beat bass pulse, offbeat chord stabs, syncopated lead answers and a light güiro-like noise rhythm. Listen for a coherent tune with space for UI cues; merely repeating a scale does not pass musical review.

Arrange four distinct roles:

| Role | MIDI assignment | Browser voice and timing |
| --- | --- | --- |
| Lead | Channel 1, GM program 81 (zero-based 80, square lead) | Soft square wave; short attack/release; original two-bar call and response, varied across the loop; mostly eighth notes with occasional sixteenth pickups. |
| Bass | Channel 2, GM program 39 (zero-based 38, synth bass 1) | Triangle wave; low register; quarter-note roots with occasional offbeat approach notes; leave headroom below the lead. |
| Chord stabs | Channel 3, GM program 82 (zero-based 81, saw lead) | Filtered saw wave at low gain; short offbeat dyads/triads, no sustained wash. |
| Percussion | Channel 10 (zero-based 9), explicit note map | Synthesized kick, snare/rim, closed hat and güiro-like filtered noise; eighth-note texture with restrained syncopation. Document the chosen GM percussion note numbers. |

The final melody and voicing are composed during implementation and reviewed by listening. Use a compact original harmonic progression with a clear return at bar 1. Do not imitate a named song or artist. Avoid vocals and external samples. Generate noise buffers locally.

Export SMF type 1 at 480 ticks per quarter note, with a conductor track containing tempo (500,000 microseconds/quarter) and 2/4 time signature, plus the four instrumental tracks. Include program changes, explicit note-offs and end-of-track events. Notes and release tails must finish within the 15,360-tick loop; do not depend on a dangling note at wrap. State the loop length explicitly in the score/manifest rather than inferring it from the last audible note.

Keep an editable score source and deterministic export utility in the owned module. Browser playback reads the checked-in `.mid`; it must not play a separate approximation of the score. The initial parser may support only this documented subset: format 1, fixed tempo, PPQ timing, track/meta lengths, running status, program changes and note-on/off (including velocity-zero note-offs). Skip well-formed irrelevant metadata safely; reject malformed data and unsupported timing rather than guessing. No general-purpose MIDI editor is required.

## Interfaces and dependencies

Proposed local contract for integrator review; this does not change `docs/PLAN.md`:

```ts
type AudioEvent =
  | { type: 'round-open'; runId: string; roundId: string }
  | { type: 'choice-accepted'; runId: string; roundId: string }
  | { type: 'countdown-tick'; runId: string; roundId: string; remaining: 3 | 2 | 1 }
  | { type: 'reveal'; runId: string; roundId: string }
  | { type: 'money-awarded'; runId: string; roundId: string; amountCents: number }
  | { type: 'run-finished'; runId: string };

interface GameAudio {
  activate(): Promise<void>; // Called synchronously from a trusted user gesture.
  setMuted(muted: boolean): void;
  setMusicPlaying(playing: boolean): void;
  handle(event: AudioEvent): void;
  dispose(): void;
}
```

- Expose a client-only factory with no browser access at module import or server render. One controller per page; no global context per component. `activate()` is safe to repeat and handles resume failures internally. These methods never throw into the game flow; provide a small status subscription/read API for `locked`, `ready`, `muted` and `unavailable` UI states when integrated.
- Section 03 calls activation directly inside an explicit “Activá el sonido” interaction, before awaiting network or asset work. A join or choice tap must not silently opt the player into music. After activation, section 03 requests music during an active run, including reveal, and stops it in lobby/finished. Music never activates itself from a snapshot or Realtime callback.
- Events originate from section 03's authoritative-state presentation layer. Audio never reads Supabase, sees hidden choices, settles a round or advances a deadline. `choice-accepted` fires only after acceptance is confirmed, not on the initial tap.
- `money-awarded` describes the local player's settled round delta. Use at most one cue per round, never one per opponent or cent. Ties use the same ending cue; music does not decide rank or winner.
- The caller suppresses historical events on initial load/reconnect and supplies current IDs. The module additionally deduplicates by `(type, runId, roundId, remaining)` where applicable, clears old round keys when a new round opens, and caps retained keys. Repeated snapshots cannot stack sounds. Old-run/old-round events after a new round opens are discarded. IDs are opaque, not lexically ordered; caller transition ordering remains authoritative.
- Section 07's spectator view starts silent and can explicitly opt in through the same controller. Each device's mute state is local; there is no room-wide audio control.

## Concrete behavior and edge cases

### Activation, preference and lifecycle

- Default to locked and silent on a first visit. Persist a versioned mute preference in local storage; storage failures fall back to in-memory state. A saved unmuted preference does not bypass browser gesture requirements after refresh.
- The visible control uses “Activá el sonido” when locked/muted and “Silenciá” when enabled, with an accessible name and pressed-state semantics supplied by section 03. Use “Silenciá el sonido” as the full accessible action name, “Cargando música…” while loading and “Sonido no disponible” if the context cannot work. On a muted but previously activated controller, unmuting attempts resume from that gesture. Unmuting after a reload also activates in that gesture.
- Muting immediately stops scheduled effects and fades music to zero over about 40 ms; no queued sounds replay on unmute. Stop/dispose cancels sources and scheduler work. Repeated mounts or development remounts must not create duplicate loops or listeners.
- On `visibilitychange` to hidden or page exit, cancel pending sources, reset the music cursor and suspend the context. Do not let a suspended-context event queue accumulate. Returning visible leaves audio paused until section 03 has refreshed current game state; resume only if already activated, unmuted and currently requested to play. If the browser blocks resume, show the activation control and keep gameplay running.
- An interruption such as a phone call follows the same recovery rule. A stale countdown or payout is never replayed. If music restarts after recovery, start at bar 1 with a short fade rather than trying to reconstruct missed bars.

### Music scheduling and mix

- Use the Web Audio clock, a roughly 25 ms scheduling poll and a roughly 100 ms lookahead. Schedule from integer MIDI ticks converted to seconds; loop boundaries derive from the explicit 32-beat length, never accumulated timeout intervals. If a foreground stall exceeds the lookahead, skip missed notes and restart on a fresh loop boundary instead of bursting catch-up notes.
- Share one context and master gain. Use conservative fixed voice levels, a maximum simultaneous voice budget (24, including effects) and a limiter/compressor or verified equivalent headroom. Ramp gains to prevent clicks, release all notes at stop, and disconnect ended sources. Music voices yield to important cues if the cap is reached.
- Duck music by about 6 dB for reveal/finish cues, then restore over about 250 ms. Effects remain brief and below painful levels on phone speakers; no sudden full-scale square waves. Mute governs both music and effects.

### Event cues

| Event | Cue | Rules |
| --- | --- | --- |
| `round-open` | Two short bright notes, about 180 ms total | Once per newly presented round. |
| `choice-accepted` | Soft ascending confirmation, about 120 ms | Once; rejected/late choices get visual feedback from section 03. |
| `countdown-tick` | Dry click, about 40 ms | Only 3, 2, 1 while choosing and visibly current; do not queue missed ticks or assert server deadline validity. |
| `reveal` | Short noise roll plus original resolving chord, about 450 ms | Higher priority than a simultaneous countdown; cancel the tick. |
| `money-awarded` | Short rising arpeggio for positive delta; low neutral pluck for zero/negative delta | Wait until the reveal cue ends if both arrive together; pending delay bounded to 600 ms, then drop. No shaming/loss alarm. |
| `run-finished` | Original ending cadence, under 1.2 seconds | Cancel lower-priority pending cues; fade the loop. |

Cue priority is finish → reveal → payout → confirmation/open → countdown. Never allow reconnect bursts. No-choice players hear the reveal and their neutral payout cue only if those events are presented live.

### Failure handling

- Fetch and parse the MIDI once after activation; a missing asset, invalid MIDI or blocked/unsupported AudioContext yields a silent music state without blocking joins, choices or results. Synthesized effects may continue if their context works. Expose status for an optional non-blocking “Música no disponible” label; no modal or repeated toast.
- If the entire context is unavailable, sound controls report that condition accessibly; game controls remain functional. Catch fetch/resume/suspend failures and clean up partially created nodes. Diagnostics are concise and contain no player, account or private context.
- After a load failure, allow one retry on the next explicit activation action. Do not poll the asset indefinitely. Navigating away aborts pending fetches; a late fetch cannot restart disposed audio.

## Acceptance criteria

1. The checked-in `.mid` downloads successfully and opens in an independent MIDI reader/player with conductor, lead, bass, chords and percussion intact. Its meter, tempo and 32-beat length match the documented arrangement; notes have balanced on/off events.
2. Audible browser music is rendered from that file. Listening through multiple loops finds a recognizable original motif, dance pulse, distinct roles and no boundary gap, click or stuck note. Independent MIDI playback may use different timbres but preserves the notes and rhythm.
3. First load, refresh, saved-unmuted load and spectator load are silent until a direct gesture. Activation works on the supported phone browser; muting silences all sources promptly and survives refresh.
4. Live transitions produce each intended cue once; duplicate snapshots, late responses, reconnect and remount do not replay historical feedback. A hidden tab stays silent; returning refreshes state before music resumes and does not replay missed cues.
5. Blocked audio, missing/invalid MIDI, denied storage and interrupted playback leave a complete usable game. No unhandled rejection or repeated retry loop occurs.
6. Source and asset inventory contain only original authored score/synthesis and local assets. Browser operation requests no MIDI device permission, third-party audio URL or secret.

## Minimal meaningful verification

- Run one focused MIDI structural check: header/type/PPQ, track lengths, conductor metadata, legal event bytes, running-status handling, note pairing and declared loop boundary. Verify the export utility reproduces the committed file byte-for-byte. Include a malformed/truncated fixture to confirm safe rejection.
- Exercise controller behavior with a controlled clock/context: duplicate event suppression, cue priority, stale-event cancellation, mute/hidden/dispose cleanup and rejected activation/load promises. Avoid tests that merely repeat cue constants.
- Listen in a desktop browser and on a real phone, recording browser/device and results. Test headphones or low speaker volume before evaluating the final mix. Verify gesture activation, mute, at least three loop wraps, hidden/visible recovery and one run ending.
- With section 07, drive one authoritative reveal/payout in two sessions, duplicate the state refresh, and confirm one cue per device. Repeat with MIDI blocked and with all audio unavailable; scoring and UI must still complete. These are future checks, not claims of current production verification.

## Implementation slices aligned to gates

- **A–B:** no audio dependency on foundation or the first playable slice. Reconcile event IDs, sound-control ownership and lifecycle hooks. Core play remains silent and complete.
- **C:** connect accepted presentation events and exercise their ordering with silent/stubbed audio. Establish repeat-run reset and historical-event suppression.
- **D, asset slice:** compose/export the original MIDI, document it and pass independent structural/playback review. Then implement file-driven browser synthesis and explicit activation/mute.
- **D, integration slice:** add cues, ducking, tab/interruption recovery and silent fallbacks. Integrator deploys after local checks; section 07 verifies actual production playback.
- **E:** complete the phone/two-session evidence checks and resolve failures before musical variations or extra controls.

## Unresolved decisions and contract proposals

- Integrator must approve the proposed controller API, payload IDs and `amountCents` meaning. The shared plan currently lists event names only. Propose settled round delta rather than total balance for `money-awarded`.
- Section 03 must expose an explicit sound action and coordinate visibility recovery after its authoritative snapshot refresh. Audio cannot infer that refresh completion on its own.
- Confirm source root, asset base path and supported browser/device matrix with sections 01/07. No assumption of unrestricted autoplay or background playback is acceptable.
- Confirm final composition by listening during implementation; this spec fixes deliverable structure and direction, not an unreviewed finished melody. Review the original score before integration.
