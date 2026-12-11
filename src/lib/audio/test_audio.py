"""Tests for the MIDI reader, structural validator and deterministic export.

    python3 -B -m unittest discover -s src/lib/audio -p 'test_*.py'
"""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import export  # noqa: E402
import score  # noqa: E402
import synth  # noqa: E402
import validate  # noqa: E402
from midifile import MidiError, parse, pair_notes, tick_to_seconds  # noqa: E402


def smf(*tracks: bytes, fmt: int = 1, division: int = 480) -> bytes:
    header = b"MThd" + (6).to_bytes(4, "big") + fmt.to_bytes(2, "big")
    header += len(tracks).to_bytes(2, "big") + division.to_bytes(2, "big")
    return header + b"".join(b"MTrk" + len(t).to_bytes(4, "big") + t for t in tracks)


EOT = b"\x00\xff\x2f\x00"


class MidiReaderTests(unittest.TestCase):
    def test_running_status_and_velocity_zero_note_off(self):
        body = (
            b"\x00\x90\x3c\x64"  # note-on C4
            b"\x00\x40\x50"  # running status: note-on E4
            b"\x83\x60\x3c\x00"  # delta 480, running status: C4 off via velocity 0
            b"\x00\x40\x00"  # E4 off
            + EOT
        )
        midi = parse(smf(body))
        track = midi.tracks[0]
        self.assertTrue(track.used_running_status)
        notes = pair_notes(track)
        self.assertEqual([(n.pitch, n.start, n.end, n.velocity) for n in notes], [(60, 0, 480, 100), (64, 0, 480, 80)])

    def test_running_status_mixed_with_explicit_note_off_and_program(self):
        body = b"\x00\xc1\x26\x00\x91\x2b\x70\x60\x81\x2b\x40\x00\x91\x2d\x70\x60\x2d\x00" + EOT
        notes = pair_notes(parse(smf(body)).tracks[0])
        self.assertEqual([(n.channel, n.pitch, n.start, n.end) for n in notes], [(1, 43, 0, 96), (1, 45, 96, 192)])

    def test_meta_event_cancels_running_status(self):
        body = b"\x00\x90\x3c\x64\x00\xff\x01\x01x\x10\x3c\x00" + EOT
        with self.assertRaisesRegex(MidiError, "running status"):
            parse(smf(body))

    def test_running_status_without_status(self):
        with self.assertRaisesRegex(MidiError, "running status"):
            parse(smf(b"\x00\x3c\x64" + EOT))

    def test_sysex_and_unknown_chunks_are_tolerated(self):
        data = smf(b"\x00\xf0\x03\x7e\x7f\xf7" + EOT)
        data = data[:14] + b"XFIH\x00\x00\x00\x02ab" + data[14:]
        midi = parse(data)
        self.assertEqual(midi.tracks[0].events[0].kind, "sysex")

    def test_tempo_and_duration(self):
        conductor = b"\x00\xff\x51\x03\x07\xa1\x20\x00\xff\x58\x04\x02\x02\x18\x08\xf7\x00\xff\x2f\x00"
        midi = parse(smf(conductor))  # End of Track delta is VLQ F7 00 = 15232 ticks
        self.assertEqual(midi.tracks[0].end_tick, 15232)
        self.assertAlmostEqual(tick_to_seconds(midi, 960), 1.0)

    def test_tempo_change_mid_file(self):
        body = b"\x00\xff\x51\x03\x07\xa1\x20\x83\x60\xff\x51\x03\x0f\x42\x40" + EOT
        midi = parse(smf(body))
        self.assertAlmostEqual(tick_to_seconds(midi, 960), 0.5 + 1.0)

    def test_malformed_files(self):
        good = b"\x00\x90\x3c\x64\x10\x80\x3c\x40" + EOT
        cases = {
            "bad magic": b"MThx" + smf(good)[4:],
            "short header length": smf(good)[:4] + (5).to_bytes(4, "big") + smf(good)[8:],
            "track count mismatch": smf(good)[:10] + (2).to_bytes(2, "big") + smf(good)[12:],
            "SMPTE division": smf(good, division=0xE728),
            "format 0 with two tracks": smf(good, good, fmt=0),
            "track length overrun": smf(good)[:18] + (999).to_bytes(4, "big") + smf(good)[22:],
            "missing end of track": smf(good[:-4]),
            "data after end of track": smf(good + b"\x00\x90\x3c\x64"),
            "status byte where data expected": smf(b"\x00\x90\x3c\x94" + EOT),
            "vlq too long": smf(b"\x81\x81\x81\x81\x01\x90\x3c\x64" + EOT),
            "realtime byte in track": smf(b"\x00\xf8" + EOT),
        }
        for label, data in cases.items():
            with self.subTest(label), self.assertRaises(MidiError):
                parse(data)

    def test_every_truncation_of_real_file_is_rejected_cleanly(self):
        data = score.build_midi()
        for cut in range(len(data)):
            with self.subTest(cut=cut), self.assertRaises(MidiError):
                parse(data[:cut])

    def test_unpaired_notes(self):
        cases = {
            "off without on": b"\x00\x80\x3c\x40" + EOT,
            "never released": b"\x00\x90\x3c\x64" + EOT,
            "overlapping restrike": b"\x00\x90\x3c\x64\x10\x3c\x64\x10\x3c\x00\x10\x3c\x00" + EOT,
        }
        for label, body in cases.items():
            with self.subTest(label), self.assertRaises(MidiError):
                pair_notes(parse(smf(body)).tracks[0])


class ExportedThemeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.midi_bytes = score.build_midi()
        cls.midi = parse(cls.midi_bytes)

    def test_validator_accepts_export(self):
        _, problems = validate.validate_midi_bytes(self.midi_bytes)
        self.assertEqual(problems, [])

    def test_header_tempo_meter_duration(self):
        self.assertEqual(self.midi_bytes[:14], b"MThd\x00\x00\x00\x06\x00\x01\x00\x05\x01\xe0")
        conductor = self.midi.tracks[0]
        self.assertEqual(conductor.metas(0x51)[0].data, (500_000).to_bytes(3, "big"))
        self.assertEqual(conductor.metas(0x58)[0].data, bytes((2, 2, 24, 8)))
        self.assertEqual({t.end_tick for t in self.midi.tracks}, {16 * 960})
        self.assertEqual(tick_to_seconds(self.midi, 16 * 960), 16.0)

    def test_track_map(self):
        expected = [(None, None), (0, 80), (1, 38), (2, 81), (9, None)]
        for track, (channel, program) in zip(self.midi.tracks, expected):
            channels = {e.channel for e in track.events if e.kind == "channel"}
            programs = [e.data[0] for e in track.events if e.command == 0xC0]
            self.assertEqual(channels, set() if channel is None else {channel})
            self.assertEqual(programs, [] if program is None else [program])

    def test_exporter_uses_running_status(self):
        self.assertTrue(all(t.used_running_status for t in self.midi.tracks[1:]))

    def test_every_note_is_paired_and_inside_the_loop(self):
        for track in self.midi.tracks[1:]:
            for note in pair_notes(track):
                self.assertTrue(0 <= note.start < note.end <= 16 * 960)

    def test_score_bars_have_full_length(self):
        for bars in (score.LEAD, score.BASS):
            self.assertEqual(len(bars), 16)
            score.parse_bars(bars)  # raises on a short or long bar
        self.assertEqual(len(score.HARMONY), 16)

    def test_validator_rejects_mutations(self):
        def mutated(old: bytes, new: bytes) -> bytes:
            self.assertIn(old, self.midi_bytes)
            return self.midi_bytes.replace(old, new, 1)

        cases = {
            "tempo": mutated(b"\xff\x51\x03\x07\xa1\x20", b"\xff\x51\x03\x07\xa1\x21"),
            "meter": mutated(b"\xff\x58\x04\x02\x02", b"\xff\x58\x04\x03\x02"),
            "lead program": mutated(b"\xc0\x50", b"\xc0\x51"),
            "bass program": mutated(b"\xc1\x26", b"\xc1\x27"),
            "ppq": self.midi_bytes[:12] + (96).to_bytes(2, "big") + self.midi_bytes[14:],
            "truncated": self.midi_bytes[:-1],
        }
        for label, data in cases.items():
            with self.subTest(label):
                _, problems = validate.validate_midi_bytes(data)
                self.assertTrue(problems)


class DeterminismTests(unittest.TestCase):
    def test_midi_export_is_deterministic_and_committed(self):
        first, second = score.build_midi(), score.build_midi()
        self.assertEqual(first, second)
        self.assertEqual(export.MIDI_PATH.read_bytes(), first, "run export.py to refresh the MIDI")

    def test_wav_preview_is_deterministic_and_committed(self):
        midi = score.build_midi()
        wav = synth.render(midi)
        self.assertEqual(wav, synth.render(midi))
        self.assertEqual(validate.validate_wav_bytes(wav), [])
        self.assertEqual(export.WAV_PATH.read_bytes(), wav, "run export.py to refresh the preview")


if __name__ == "__main__":
    unittest.main()
