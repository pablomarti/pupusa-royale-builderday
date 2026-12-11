"""Structural validator for public/audio/pupusa-royale.mid and its WAV preview.

Independent of score.py: the expected contract is restated here from the
audio spec, and the file is read with the strict parser in midifile.py.

    python3 src/lib/audio/validate.py [path/to/file.mid] [path/to/preview.wav]

Exits 0 and prints a summary when the files conform, 1 with a list of problems otherwise.
"""

from __future__ import annotations

import struct
import sys
from pathlib import Path

from midifile import MidiError, MidiFile, parse, pair_notes, tick_to_seconds

ROOT = Path(__file__).resolve().parents[3]
DEFAULT_MIDI = ROOT / "public" / "audio" / "pupusa-royale.mid"
DEFAULT_WAV = ROOT / "public" / "audio" / "pupusa-royale-preview.wav"

EXPECTED_PPQ = 480
EXPECTED_TEMPO = 500_000  # 120 BPM
EXPECTED_METER = (2, 2)  # numerator 2, denominator 2**2 = 4
BARS = 16
BAR_TICKS = EXPECTED_PPQ * 2
LOOP_TICKS = BAR_TICKS * BARS
EXPECTED_SECONDS = 16.0
# Track index -> (channel, zero-based GM program or None for percussion)
EXPECTED_TRACKS = {1: (0, 80), 2: (1, 38), 3: (2, 81), 4: (9, None)}
KICK, RIM = 36, 37
GUIROS = {73, 74}
WAV_RATE = 22_050


def _check(problems: list[str], condition: bool, message: str) -> None:
    if not condition:
        problems.append(message)


def validate_midi_bytes(data: bytes) -> tuple[MidiFile | None, list[str]]:
    """Return (parsed file or None, list of problems). An empty list means valid."""
    try:
        midi = parse(data)
    except MidiError as error:
        return None, [f"unparseable MIDI: {error}"]
    problems: list[str] = []
    _check(problems, midi.format == 1, f"format {midi.format}, expected 1")
    _check(problems, midi.division == EXPECTED_PPQ, f"division {midi.division}, expected {EXPECTED_PPQ}")
    _check(problems, len(midi.tracks) == 5, f"{len(midi.tracks)} tracks, expected conductor + 4")
    if problems:
        return midi, problems

    conductor = midi.tracks[0]
    _check(problems, not any(e.kind == "channel" for e in conductor.events), "conductor track has channel events")
    tempos = [e for t in midi.tracks for e in t.metas(0x51)]
    _check(
        problems,
        [(e.tick, e.data) for e in tempos] == [(0, EXPECTED_TEMPO.to_bytes(3, "big"))],
        "expected exactly one 120 BPM tempo event at tick 0 in the conductor",
    )
    _check(problems, not any(t.metas(0x51) for t in midi.tracks[1:]), "tempo event outside the conductor track")
    meters = [e for t in midi.tracks for e in t.metas(0x58)]
    _check(
        problems,
        len(meters) == 1 and meters[0].tick == 0 and tuple(meters[0].data[:2]) == EXPECTED_METER,
        "expected exactly one 2/4 time signature at tick 0",
    )

    for index, track in enumerate(midi.tracks):
        _check(problems, track.end_tick == LOOP_TICKS, f"track {index} ends at tick {track.end_tick}, expected {LOOP_TICKS}")
    seconds = tick_to_seconds(midi, max(t.end_tick for t in midi.tracks))
    _check(problems, abs(seconds - EXPECTED_SECONDS) < 1e-9, f"duration {seconds}s, expected {EXPECTED_SECONDS}s")

    notes_by_track = {}
    for index, (channel, program) in EXPECTED_TRACKS.items():
        track = midi.tracks[index]
        channels = {e.channel for e in track.events if e.kind == "channel"}
        _check(problems, channels == {channel}, f"track {index} uses channels {sorted(channels)}, expected [{channel}]")
        programs = [e for e in track.events if e.command == 0xC0]
        if program is None:
            _check(problems, not programs, f"track {index} (percussion) should not send program changes")
        else:
            _check(
                problems,
                [(e.tick, e.data[0]) for e in programs] == [(0, program)],
                f"track {index} should set program {program} once at tick 0",
            )
        try:
            notes = pair_notes(track)
        except MidiError as error:
            problems.append(f"track {index}: {error}")
            continue
        notes_by_track[index] = notes
        _check(problems, bool(notes), f"track {index} has no notes")
        for note in notes:
            if not (0 <= note.start < note.end <= LOOP_TICKS):
                problems.append(f"track {index}: note {note.pitch} spans {note.start}-{note.end}, outside the loop")
                break

    if len(notes_by_track) == 4:
        problems += _musical_checks(notes_by_track)
    return midi, problems


def _bar(tick: int) -> int:
    return tick // BAR_TICKS


def _musical_checks(notes) -> list[str]:
    problems: list[str] = []
    lead, bass, chords, drums = (notes[i] for i in (1, 2, 3, 4))

    off_beat = [n for n in lead if n.start % EXPECTED_PPQ]
    _check(problems, len(off_beat) >= len(lead) // 2, "lead melody is not syncopated (too few off-beat onsets)")
    _check(problems, {_bar(n.start) for n in lead} == set(range(BARS)), "lead melody leaves a bar empty")

    def rhythm(bar_range):
        return [tuple(n.start - b * BAR_TICKS for n in lead if _bar(n.start) == b) for b in bar_range]

    _check(problems, rhythm(range(8, 12)) != rhythm(range(0, 4)), "middle phrase (bars 9-12) does not contrast with bars 1-4")
    _check(problems, rhythm(range(12, 16)) != rhythm(range(0, 4)), "turnaround (bars 13-16) repeats the opening rhythm")

    for bar in range(BARS):
        for beat in (0, 1):
            tick = bar * BAR_TICKS + beat * EXPECTED_PPQ
            if not any(n.start == tick for n in bass):
                problems.append(f"bass misses beat {beat + 1} of bar {bar + 1} (two-beat pattern)")
    _check(problems, all(n.start % EXPECTED_PPQ for n in chords), "chord stabs must all fall off the beat")
    _check(problems, {_bar(n.start) for n in chords} == set(range(BARS)), "chords leave a bar empty")

    pitches = {n.pitch for n in drums}
    _check(problems, KICK in pitches and RIM in pitches and pitches & GUIROS, "percussion needs kick, rim and guiro")
    for bar in range(BARS):
        if not any(n.pitch == KICK and n.start == bar * BAR_TICKS for n in drums):
            problems.append(f"no kick on the downbeat of bar {bar + 1}")
    return problems


def validate_wav_bytes(data: bytes) -> list[str]:
    """Check the preview is 16-bit PCM mono at WAV_RATE and exactly 16 seconds long."""
    if len(data) < 44 or data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        return ["not a RIFF/WAVE file"]
    problems: list[str] = []
    _check(problems, int.from_bytes(data[4:8], "little") == len(data) - 8, "RIFF size does not match file size")
    fmt = data[12:36]
    tag, size, audio_format, channels, rate, byte_rate, align, bits = struct.unpack("<4sIHHIIHH", fmt)
    _check(problems, tag == b"fmt " and size == 16 and audio_format == 1, "expected a 16-byte PCM fmt chunk")
    _check(problems, (channels, rate, bits) == (1, WAV_RATE, 16), f"expected mono {WAV_RATE} Hz 16-bit")
    _check(problems, byte_rate == rate * align and align == channels * bits // 8, "inconsistent byte rate/alignment")
    _check(problems, data[36:40] == b"data", "data chunk must follow fmt")
    length = int.from_bytes(data[40:44], "little")
    _check(problems, 44 + length == len(data), "data chunk size does not match file size")
    _check(problems, length == int(EXPECTED_SECONDS * WAV_RATE) * 2, f"preview is not exactly {EXPECTED_SECONDS}s")
    return problems


def main(argv: list[str]) -> int:
    midi_path = Path(argv[1]) if len(argv) > 1 else DEFAULT_MIDI
    wav_path = Path(argv[2]) if len(argv) > 2 else DEFAULT_WAV
    midi, problems = validate_midi_bytes(midi_path.read_bytes())
    if wav_path.exists():
        problems += [f"preview: {p}" for p in validate_wav_bytes(wav_path.read_bytes())]
    else:
        problems.append(f"preview missing: {wav_path}")
    if problems:
        print(f"FAIL {midi_path}")
        for problem in problems:
            print(f"  - {problem}")
        return 1
    counts = ", ".join(
        f"{t.name()} ch{EXPECTED_TRACKS[i][0]}: {len(pair_notes(t))} notes"
        for i, t in enumerate(midi.tracks)
        if i
    )
    seconds = tick_to_seconds(midi, LOOP_TICKS)
    print(f"OK {midi_path.name}: type 1, {midi.division} PPQ, 120 BPM, 2/4, {BARS} bars, {seconds:g}s")
    print(f"   {counts}")
    print(f"OK {wav_path.name}: mono {WAV_RATE} Hz 16-bit, {EXPECTED_SECONDS:g}s")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
