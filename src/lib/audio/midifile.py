"""Strict, dependency-free Standard MIDI File reader.

Deliberately independent of score.py so it can check the exporter's output.
Supports format 0/1, PPQ division, running status, meta and sysex events.
Every structural defect (bad magic, truncation, overrun, bad data bytes,
running status without a prior status, missing End of Track) raises MidiError.
"""

from __future__ import annotations

from dataclasses import dataclass, field

# Data bytes that follow each channel-voice status nibble.
_DATA_LENGTH = {0x80: 2, 0x90: 2, 0xA0: 2, 0xB0: 2, 0xC0: 1, 0xD0: 1, 0xE0: 2}


class MidiError(ValueError):
    """The bytes are not a well-formed Standard MIDI File."""


@dataclass(frozen=True)
class Event:
    tick: int  # absolute tick within its track
    kind: str  # "channel", "meta" or "sysex"
    status: int  # full status byte (0x80-0xEF, 0xFF for meta, 0xF0/0xF7 for sysex)
    data: bytes  # channel data bytes, or meta/sysex payload
    meta_type: int | None = None

    @property
    def channel(self) -> int | None:
        return self.status & 0x0F if self.kind == "channel" else None

    @property
    def command(self) -> int | None:
        return self.status & 0xF0 if self.kind == "channel" else None


@dataclass
class Track:
    events: list[Event] = field(default_factory=list)
    used_running_status: bool = False

    @property
    def end_tick(self) -> int:
        return self.events[-1].tick if self.events else 0

    def metas(self, meta_type: int) -> list[Event]:
        return [e for e in self.events if e.kind == "meta" and e.meta_type == meta_type]

    def name(self) -> str | None:
        names = self.metas(0x03)
        return names[0].data.decode("latin-1") if names else None


@dataclass
class MidiFile:
    format: int
    division: int
    tracks: list[Track]


@dataclass(frozen=True)
class Note:
    channel: int
    pitch: int
    velocity: int
    start: int
    end: int


class _Reader:
    def __init__(self, data: bytes, offset: int, end: int, where: str):
        self.data, self.pos, self.end, self.where = data, offset, end, where

    def byte(self) -> int:
        if self.pos >= self.end:
            raise MidiError(f"{self.where}: unexpected end of data at byte {self.pos}")
        value = self.data[self.pos]
        self.pos += 1
        return value

    def take(self, count: int) -> bytes:
        if self.pos + count > self.end:
            raise MidiError(f"{self.where}: {count} bytes requested at {self.pos}, chunk ends at {self.end}")
        chunk = self.data[self.pos : self.pos + count]
        self.pos += count
        return chunk

    def vlq(self) -> int:
        value = 0
        for _ in range(4):
            b = self.byte()
            value = (value << 7) | (b & 0x7F)
            if not b & 0x80:
                return value
        raise MidiError(f"{self.where}: variable-length quantity longer than 4 bytes at {self.pos}")


def _data_byte(reader: _Reader) -> int:
    value = reader.byte()
    if value & 0x80:
        raise MidiError(f"{reader.where}: expected data byte, found status 0x{value:02X} at {reader.pos - 1}")
    return value


def _parse_track(data: bytes, start: int, end: int, index: int) -> Track:
    reader = _Reader(data, start, end, f"track {index}")
    track = Track()
    tick = 0
    running: int | None = None
    ended = False
    while reader.pos < reader.end:
        if ended:
            raise MidiError(f"track {index}: data after End of Track")
        tick += reader.vlq()
        first = reader.byte()
        if first == 0xFF:
            meta_type = reader.byte()
            if meta_type & 0x80:
                raise MidiError(f"track {index}: invalid meta type 0x{meta_type:02X}")
            payload = reader.take(reader.vlq())
            track.events.append(Event(tick, "meta", 0xFF, payload, meta_type))
            if meta_type == 0x2F:
                if payload:
                    raise MidiError(f"track {index}: End of Track carries a payload")
                ended = True
            running = None  # conservative: no running status across meta events
        elif first in (0xF0, 0xF7):
            payload = reader.take(reader.vlq())
            track.events.append(Event(tick, "sysex", first, payload))
            running = None
        elif first >= 0xF0:
            raise MidiError(f"track {index}: system message 0x{first:02X} is not allowed in a MIDI file")
        else:
            if first & 0x80:
                status = first
                values = []
            else:
                if running is None:
                    raise MidiError(f"track {index}: running status used without a previous status byte")
                status = running
                values = [first]
                track.used_running_status = True
            while len(values) < _DATA_LENGTH[status & 0xF0]:
                values.append(_data_byte(reader))
            running = status
            track.events.append(Event(tick, "channel", status, bytes(values)))
    if not ended:
        raise MidiError(f"track {index}: missing End of Track meta event")
    return track


def parse(data: bytes) -> MidiFile:
    if len(data) < 14 or data[:4] != b"MThd":
        raise MidiError("missing MThd header")
    header_length = int.from_bytes(data[4:8], "big")
    if header_length < 6:
        raise MidiError(f"header length {header_length} is shorter than 6")
    if 8 + header_length > len(data):
        raise MidiError("header chunk is truncated")
    fmt, count, division = (int.from_bytes(data[8 + i : 10 + i], "big") for i in (0, 2, 4))
    if fmt not in (0, 1, 2):
        raise MidiError(f"unknown format {fmt}")
    if division & 0x8000 or division == 0:
        raise MidiError("only non-zero ticks-per-quarter division is supported")
    pos = 8 + header_length
    tracks: list[Track] = []
    while pos < len(data):
        if pos + 8 > len(data):
            raise MidiError(f"chunk header truncated at byte {pos}")
        kind = data[pos : pos + 4]
        length = int.from_bytes(data[pos + 4 : pos + 8], "big")
        body = pos + 8
        if body + length > len(data):
            raise MidiError(f"chunk {kind!r} at byte {pos} overruns the file")
        if kind == b"MTrk":
            tracks.append(_parse_track(data, body, body + length, len(tracks)))
        pos = body + length  # unknown chunk types are skipped, as the spec requires
    if len(tracks) != count:
        raise MidiError(f"header declares {count} tracks, found {len(tracks)}")
    if fmt == 0 and count != 1:
        raise MidiError("format 0 must contain exactly one track")
    return MidiFile(fmt, division, tracks)


def pair_notes(track: Track) -> list[Note]:
    """Match note-ons with note-offs (note-on velocity 0 counts as off).

    Raises MidiError for a note-off with no sounding note, a re-strike of a
    pitch that is still sounding on the same channel, or a note left hanging
    at End of Track.
    """
    sounding: dict[tuple[int, int], tuple[int, int]] = {}
    notes: list[Note] = []
    for event in track.events:
        if event.kind != "channel" or event.command not in (0x80, 0x90):
            continue
        key = (event.channel, event.data[0])
        if event.command == 0x90 and event.data[1] > 0:
            if key in sounding:
                raise MidiError(f"overlapping note {key[1]} on channel {key[0]} at tick {event.tick}")
            sounding[key] = (event.tick, event.data[1])
        else:
            if key not in sounding:
                raise MidiError(f"note-off without note-on: note {key[1]} channel {key[0]} at tick {event.tick}")
            start, velocity = sounding.pop(key)
            notes.append(Note(key[0], key[1], velocity, start, event.tick))
    if sounding:
        (channel, note), (start, _) = sorted(sounding.items())[0]
        raise MidiError(f"note {note} on channel {channel} from tick {start} is never released")
    return sorted(notes, key=lambda n: (n.start, n.channel, n.pitch))


def tempo_map(midi: MidiFile) -> list[tuple[int, int]]:
    """(tick, microseconds per quarter) changes, defaulting to 120 BPM at tick 0."""
    changes = {0: 500_000}
    for track in midi.tracks:
        for event in track.metas(0x51):
            if len(event.data) != 3:
                raise MidiError("tempo meta event must carry 3 bytes")
            changes[event.tick] = int.from_bytes(event.data, "big")
    return sorted(changes.items())


def tick_to_seconds(midi: MidiFile, tick: int) -> float:
    seconds = 0.0
    tempos = tempo_map(midi)
    for i, (at, tempo) in enumerate(tempos):
        if at >= tick:
            break
        until = min(tick, tempos[i + 1][0]) if i + 1 < len(tempos) else tick
        seconds += (until - at) * tempo / 1_000_000 / midi.division
    return seconds
