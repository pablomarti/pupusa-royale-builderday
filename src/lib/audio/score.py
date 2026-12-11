"""Original score for "Xuc del Comal", the Pupusa Royale theme, plus its MIDI encoder.

A Salvadoran xuc/cumbia-inspired chiptune loop. Every melody, bass line and
pattern below was written for this project; nothing is transcribed or adapted
from an existing tune. Standard library only. Regenerate files with export.py.

Form (16 bars of 2/4 at 120 BPM = 32 quarter notes = 16 seconds):
  bars 1-4   A   call (1-2) and response (3-4) in G major
  bars 5-8   A2  same call, a climbing response and a cadence with pickup
  bars 9-12  B   contrast: 3+3+2 tresillo arpeggios over Em-C-Am-D
  bars 13-16 turnaround: choppy syncopation, Am|D, D7 leading back to bar 1
"""

from __future__ import annotations

PPQ = 480
TEMPO_US_PER_QUARTER = 500_000  # 120 BPM
BEATS_PER_BAR = 2  # 2/4
BARS = 16
STEP_TICKS = PPQ // 4  # one sixteenth note
STEPS_PER_BAR = 8
BAR_TICKS = STEP_TICKS * STEPS_PER_BAR
LOOP_TICKS = BAR_TICKS * BARS  # 15360 ticks

TITLE = "Pupusa Royale - Xuc del Comal"
COPYRIGHT = "Original composition for Pupusa Royale"

SECTIONS = (  # (1-based bar, marker text)
    (1, "A: llamada y respuesta"),
    (5, "A2: respuesta que sube"),
    (9, "B: contraste en tresillo"),
    (13, "Vuelta"),
)

# Notation: "pitch:sixteenths" or "r:sixteenths"; each bar must total 8 sixteenths.
LEAD = (
    "r:1 D5:1 G5:2 F#5:1 G5:1 A5:2",  # 1  G   call
    "B5:3 A5:1 G5:2 r:2",  # 2  G
    "r:1 A5:1 F#5:2 D5:1 E5:1 F#5:2",  # 3  D   response
    "G5:3 D5:1 B4:2 r:2",  # 4  G
    "r:1 D5:1 G5:2 F#5:1 G5:1 A5:2",  # 5  G   call again
    "C6:3 B5:1 A5:2 G5:1 E5:1",  # 6  C   response climbs
    "F#5:2 A5:1 F#5:1 D5:2 E5:1 F#5:1",  # 7  D
    "G5:4 r:2 B4:1 D5:1",  # 8  G   cadence + pickup
    "E5:3 G5:3 B5:2",  # 9  Em  tresillo contrast
    "C6:3 B5:3 G5:2",  # 10 C
    "A5:3 G5:3 E5:2",  # 11 Am
    "F#5:3 A5:3 C6:2",  # 12 D7
    "B5:1 r:1 B5:1 A5:1 G5:2 D5:2",  # 13 G   turnaround
    "E5:1 G5:1 r:1 C6:1 r:1 B5:1 A5:2",  # 14 C
    "A5:1 G5:1 E5:2 F#5:1 G5:1 A5:2",  # 15 Am | D
    "C6:2 A5:1 F#5:1 D5:2 r:2",  # 16 D7  -> loops to bar 1
)

# Two-beat bass: root on beat 1, fifth on beat 2, walking pickups into chord changes.
BASS = (
    "G2:3 r:1 D2:3 r:1",  # 1
    "G2:3 r:1 B2:2 C3:1 C#3:1",  # 2  walk up to D
    "D3:3 r:1 A2:3 r:1",  # 3
    "G2:3 r:1 D2:3 r:1",  # 4
    "G2:3 r:1 D2:3 r:1",  # 5
    "C3:3 r:1 G2:3 r:1",  # 6
    "D3:3 r:1 A2:2 r:1 F#2:1",  # 7  -> G
    "G2:3 r:1 D2:2 r:1 D#2:1",  # 8  -> E
    "E2:3 r:1 B2:3 r:1",  # 9
    "C3:3 r:1 G2:3 r:1",  # 10
    "A2:3 r:1 E2:3 r:1",  # 11
    "D2:3 r:1 A2:2 r:1 F#2:1",  # 12 -> G
    "G2:3 r:1 D2:3 r:1",  # 13
    "C3:3 r:1 G2:2 r:1 B2:1",  # 14 -> A
    "A2:3 r:1 D2:3 r:1",  # 15
    "D2:2 r:1 F#2:1 A2:2 r:1 F#2:1",  # 16 -> G at the loop point
)

# One chord per bar; "X/Y" means X on beat 1 and Y on beat 2.
HARMONY = ("G", "G", "D", "G", "G", "C", "D", "G", "Em", "C", "Am", "D7", "G", "C", "Am/D", "D7")
VOICINGS = {
    "G": (55, 59, 62),
    "C": (55, 60, 64),
    "D": (54, 57, 62),
    "Em": (55, 59, 64),
    "Am": (57, 60, 64),
    "D7": (54, 57, 60, 62),
}

KICK, RIM, HIGH_TIMBALE, LOW_TIMBALE, SHORT_GUIRO, LONG_GUIRO = 36, 37, 65, 66, 73, 74

# (name, zero-based channel, zero-based GM program or None, volume CC7, pan CC10)
TRACKS = (
    ("Lead - square", 0, 80, 100, 64),
    ("Bass - synth", 1, 38, 112, 64),
    ("Chords - saw", 2, 81, 80, 72),
    ("Percussion - guiro rim kick", 9, None, 100, 64),
)

_LETTERS = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def pitch(name: str) -> int:
    """Scientific pitch name to MIDI number (C4 = 60)."""
    value = _LETTERS[name[0]]
    rest = name[1:]
    while rest and rest[0] in "#b":
        value += 1 if rest[0] == "#" else -1
        rest = rest[1:]
    return 12 * (int(rest) + 1) + value


def parse_bars(bars: tuple[str, ...]) -> list[tuple[int, int, int]]:
    """Return (start_tick, written_ticks, pitch) for every note in a bar list."""
    notes = []
    for index, bar in enumerate(bars):
        step = 0
        for token in bar.split():
            name, length = token.split(":")
            if name != "r":
                notes.append((index * BAR_TICKS + step * STEP_TICKS, int(length) * STEP_TICKS, pitch(name)))
            step += int(length)
        if step != STEPS_PER_BAR:
            raise ValueError(f"bar {index + 1} has {step} sixteenths, expected {STEPS_PER_BAR}: {bar!r}")
    return notes


def lead_notes():
    notes = []
    for start, written, note in parse_bars(LEAD):
        step = (start % BAR_TICKS) // STEP_TICKS
        velocity = 92 + (14 if written >= 2 * STEP_TICKS else 0) + (6 if step in (0, 4) else 0)
        notes.append((start, max(60, written - 30), note, velocity))
    return notes


def bass_notes():
    return [
        (start, written - 40, note, 104 if start % (PPQ) == 0 else 88)
        for start, written, note in parse_bars(BASS)
    ]


def chord_notes():
    notes = []
    for index, symbol in enumerate(HARMONY):
        first, _, second = symbol.partition("/")
        middle = 9 <= index + 1 <= 12
        steps = (2, 3, 6, 7) if middle else (2, 6)  # offbeat stabs, doubled in B
        for step in steps:
            chord = VOICINGS[second if second and step >= 4 else first]
            gate = 80 if middle else 150
            velocity = (78 if step in (2, 6) else 62) if middle else 84
            for note in chord:
                notes.append((index * BAR_TICKS + step * STEP_TICKS, gate, note, velocity))
    return notes


def drum_notes():
    notes = []
    for index in range(BARS):
        bar = index + 1
        middle = 9 <= bar <= 12
        hits = {
            (0, KICK): 112,
            (0, LONG_GUIRO): 78,
            (2, SHORT_GUIRO): 56,
            (3, SHORT_GUIRO): 66,
            (4, LONG_GUIRO): 72,
            (6, SHORT_GUIRO): 56,
            (7, SHORT_GUIRO): 66,
            (4, RIM): 92,
        }
        if middle:
            hits[(6, RIM)] = 60  # lighter kick, busier rim: the B section floats
        else:
            hits[(4, KICK)] = 84
            if bar % 2 == 0:
                hits[(7, RIM)] = 54
        if bar == 8:
            hits.update({(5, RIM): 70, (6, RIM): 82, (7, RIM): 96})
        if bar == 12:
            hits.update({(6, HIGH_TIMBALE): 88, (7, LOW_TIMBALE): 96})
        if bar == 16:
            hits.update({(4, HIGH_TIMBALE): 84, (5, HIGH_TIMBALE): 76, (6, LOW_TIMBALE): 92, (7, LOW_TIMBALE): 104})
        for (step, note), velocity in sorted(hits.items()):
            notes.append((index * BAR_TICKS + step * STEP_TICKS, 60, note, velocity))
    return notes


# --- Standard MIDI File encoding -------------------------------------------------------


def vlq(value: int) -> bytes:
    if not 0 <= value <= 0x0FFFFFFF:
        raise ValueError(f"value {value} does not fit a MIDI variable-length quantity")
    out = [value & 0x7F]
    value >>= 7
    while value:
        out.append(0x80 | (value & 0x7F))
        value >>= 7
    return bytes(reversed(out))


def meta(kind: int, payload: bytes) -> bytes:
    return bytes((0xFF, kind)) + vlq(len(payload)) + payload


def encode_track(events: list[tuple[int, int, bytes]]) -> bytes:
    """Encode (tick, priority, message) events with running status; appends End of Track."""
    body = bytearray()
    now = 0
    running = None
    for tick, _, message in sorted(events, key=lambda e: (e[0], e[1], e[2])):
        body += vlq(tick - now)
        now = tick
        status = message[0]
        if status < 0xF0 and status == running:
            body += message[1:]
        else:
            body += message
            running = status if status < 0xF0 else None  # meta/sysex cancel running status
    body += vlq(LOOP_TICKS - now) + meta(0x2F, b"")
    return b"MTrk" + len(body).to_bytes(4, "big") + bytes(body)


def conductor_events():
    events = [
        (0, 0, meta(0x03, TITLE.encode("ascii"))),
        (0, 1, meta(0x02, COPYRIGHT.encode("ascii"))),
        (0, 2, meta(0x51, TEMPO_US_PER_QUARTER.to_bytes(3, "big"))),
        (0, 3, meta(0x58, bytes((BEATS_PER_BAR, 2, 24, 8)))),  # 2/4, click per quarter
        (0, 4, meta(0x59, bytes((1, 0)))),  # G major
    ]
    for bar, text in SECTIONS:
        events.append(((bar - 1) * BAR_TICKS, 5, meta(0x06, text.encode("ascii"))))
    return events


def instrument_events(name, channel, program, volume, pan, notes):
    events = [
        (0, 0, meta(0x03, name.encode("ascii"))),
        (0, 1, bytes((0xB0 | channel, 7, volume))),
        (0, 1, bytes((0xB0 | channel, 10, pan))),
    ]
    if program is not None:
        events.append((0, 2, bytes((0xC0 | channel, program))))
    for start, gate, note, velocity in notes:
        end = start + gate
        if end > LOOP_TICKS:
            raise ValueError(f"note {note} at tick {start} rings past the loop boundary")
        events.append((start, 4, bytes((0x90 | channel, note, velocity))))
        events.append((end, 3, bytes((0x90 | channel, note, 0))))  # note-off before note-on
    return events


def build_midi() -> bytes:
    """Return the canonical format-1 Standard MIDI File bytes. Fully deterministic."""
    parts = (lead_notes(), bass_notes(), chord_notes(), drum_notes())
    tracks = [encode_track(conductor_events())]
    for (name, channel, program, volume, pan), notes in zip(TRACKS, parts):
        tracks.append(encode_track(instrument_events(name, channel, program, volume, pan, notes)))
    header = b"MThd" + (6).to_bytes(4, "big") + (1).to_bytes(2, "big")
    header += len(tracks).to_bytes(2, "big") + PPQ.to_bytes(2, "big")
    return header + b"".join(tracks)
