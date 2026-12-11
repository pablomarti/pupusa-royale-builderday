"""Tiny chiptune renderer: canonical MIDI bytes -> 16-bit mono WAV preview.

Renders from the *parsed MIDI file* (not from score.py) so the preview always
reflects the canonical .mid. Voices are generated synthetically (pulse,
triangle, saw, LFSR noise); no samples are used. Only integer phase
accumulators and basic float arithmetic are used, with no libm calls in the
signal path, so output is reproducible byte-for-byte. Release tails wrap
around to the start of the buffer, so the preview loops seamlessly.
"""

from __future__ import annotations

import sys
from array import array

from midifile import MidiFile, pair_notes, parse, tick_to_seconds

RATE = 22_050
PEAK = 29_000  # final normalisation target (about -1 dBFS)
PHASE = 1 << 32
HALF = 1 << 31

# 2 ** (k / 12) as literals so pitch never depends on the platform's pow().
_SEMITONE = (
    1.0, 1.0594630943592953, 1.122462048309373, 1.189207115002721,
    1.2599210498948732, 1.3348398541700344, 1.4142135623730951, 1.4983070768766815,
    1.5874010519681994, 1.681792830507429, 1.7817974362806785, 1.8877486253633868,
)  # fmt: skip


def frequency(note: int) -> float:
    octave, step = divmod(note - 69, 12)
    return 440.0 * _SEMITONE[step] * 2.0**octave


def _increment(freq: float) -> int:
    return int(freq * PHASE / RATE + 0.5)


class _Noise:
    """NES-style 15-bit linear-feedback shift register."""

    def __init__(self, seed: int = 1):
        self.state = seed

    def next(self) -> float:
        bit = (self.state ^ (self.state >> 1)) & 1
        self.state = (self.state >> 1) | (bit << 14)
        return 1.0 if self.state & 1 else -1.0


# Melodic instruments keyed by zero-based GM program:
# (waveform, amplitude, attack s, per-second sustain decay, release s, vibrato)
INSTRUMENTS = {
    80: ("pulse50", 0.26, 0.004, 0.55, 0.045, True),  # Lead 1 (square)
    38: ("triangle", 0.55, 0.003, 0.45, 0.030, False),  # Synth Bass 1
    81: ("saw", 0.12, 0.006, 0.08, 0.050, False),  # Lead 2 (sawtooth), offbeat stabs
}
DEFAULT_INSTRUMENT = ("pulse25", 0.15, 0.004, 0.5, 0.04, False)


def _per_sample(per_second: float) -> float:
    """Convert a per-second gain into a per-sample multiplier without libm."""
    # Newton's method on x ** RATE = per_second, using exact integer powers.
    x = 1.0 - (1.0 - per_second) / RATE
    for _ in range(12):
        p = _ipow(x, RATE)
        x -= (p - per_second) * x / (RATE * p)
    return x


def _ipow(base: float, exponent: int) -> float:
    result = 1.0
    while exponent:
        if exponent & 1:
            result *= base
        base *= base
        exponent >>= 1
    return result


def _tone(mix, start, gate, note, velocity, volume, instrument):
    wave, amp, attack_s, decay_s, release_s, vibrato = instrument
    size = len(mix)
    attack = max(1, int(attack_s * RATE))
    release = max(1, int(release_s * RATE))
    decay = _per_sample(decay_s)
    inc = _increment(frequency(note))
    gain = amp * velocity / 127 * volume / 127
    vib_inc = _increment(5.5)
    vib_delay = int(0.12 * RATE)
    phase = vib_phase = 0
    level = 1.0
    for i in range(gate + release):
        if i < attack:
            env = i / attack
        elif i < gate:
            env = level
            level *= decay
        else:
            env = level * (1.0 - (i - gate) / release)
        step = inc
        if vibrato and i > vib_delay:
            vib_phase = (vib_phase + vib_inc) % PHASE
            tri = vib_phase / HALF - 1.0
            step = inc + int(inc * 0.007 * (1.0 - 2.0 * abs(tri)))
        phase = (phase + step) % PHASE
        if wave == "pulse50":
            value = 1.0 if phase < HALF else -1.0
        elif wave == "pulse25":
            value = 1.0 if phase < HALF // 2 else -1.0
        elif wave == "triangle":  # 16-level stepped triangle, NES flavour
            ramp = phase >> 27  # 0..31
            value = ((ramp if ramp < 16 else 31 - ramp) - 7.5) / 7.5
        else:  # saw
            value = phase / HALF - 1.0
        mix[(start + i) % size] += value * env * gain


def _drum(mix, start, note, velocity, volume, noise):
    size = len(mix)
    gain = velocity / 127 * volume / 127

    def add(i, value):
        mix[(start + i) % size] += value * gain

    if note == 36:  # kick: falling triangle chirp with a noise click
        inc, phase, env = _increment(170.0), 0, 0.80
        for i in range(int(0.20 * RATE)):
            phase = (phase + inc) % PHASE
            inc = max(_increment(48.0), int(inc * 0.99965))
            tri = phase / HALF - 1.0
            click = noise.next() * 0.25 if i < 60 else 0.0
            add(i, ((1.0 - 2.0 * abs(tri)) + click) * env)
            env *= 0.99975
    elif note == 37:  # rim click: bright square burst plus noise
        inc, phase, env = _increment(1750.0), 0, 0.42
        for i in range(int(0.04 * RATE)):
            phase = (phase + inc) % PHASE
            add(i, ((1.0 if phase < HALF else -1.0) * 0.6 + noise.next() * 0.4) * env)
            env *= 0.9965
    elif note in (73, 74):  # guiro: ratcheting scrape of high-passed noise
        length = int((0.075 if note == 73 else 0.20) * RATE)
        ridge = _increment(38.0 if note == 73 else 30.0)
        phase, previous = 0, 0.0
        for i in range(length):
            phase = (phase + ridge) % PHASE
            sample = noise.next()
            bright = (sample - previous) * 0.5  # first difference: crude high-pass
            previous = sample
            tooth = 1.0 - phase / PHASE  # each ridge snaps then fades
            fade = 1.0 - i / length
            add(i, bright * tooth * fade * 0.30)
    elif note in (65, 66):  # timbales: detuned square with slight pitch drop
        inc = _increment(415.0 if note == 65 else 290.0)
        phase, env = 0, 0.32
        for i in range(int(0.16 * RATE)):
            phase = (phase + inc) % PHASE
            if i % 64 == 0:
                inc = int(inc * 0.996)
            body = 1.0 if phase < HALF else -1.0
            add(i, (body * 0.8 + noise.next() * 0.2) * env)
            env *= 0.99965
    else:  # anything unexpected: short noise tick
        for i in range(int(0.03 * RATE)):
            add(i, noise.next() * 0.15 * (1.0 - i / (0.03 * RATE)))


def _channel_settings(midi: MidiFile):
    programs: dict[int, int] = {}
    volumes: dict[int, int] = {}
    for track in midi.tracks:
        for event in track.events:
            if event.command == 0xC0:
                programs.setdefault(event.channel, event.data[0])
            elif event.command == 0xB0 and event.data[0] == 7:
                volumes.setdefault(event.channel, event.data[1])
    return programs, volumes


def render(midi_bytes: bytes) -> bytes:
    """Render a whole MIDI file to WAV bytes (mono, RATE Hz, 16-bit PCM)."""
    midi = parse(midi_bytes)
    end_tick = max(track.end_tick for track in midi.tracks)
    size = int(tick_to_seconds(midi, end_tick) * RATE + 0.5)
    mix = [0.0] * size
    programs, volumes = _channel_settings(midi)
    noise = _Noise()

    def sample(tick):
        return int(tick_to_seconds(midi, tick) * RATE + 0.5)

    for track in midi.tracks:
        for note in pair_notes(track):
            start = sample(note.start)
            volume = volumes.get(note.channel, 100)
            if note.channel == 9:
                _drum(mix, start, note.pitch, note.velocity, volume, noise)
            else:
                instrument = INSTRUMENTS.get(programs.get(note.channel, -1), DEFAULT_INSTRUMENT)
                _tone(mix, start, sample(note.end) - start, note.pitch, note.velocity, volume, instrument)

    peak = max(max(mix), -min(mix)) or 1.0
    scale = PEAK / peak
    pcm = array("h", (int(round(value * scale)) for value in mix))
    if sys.byteorder == "big":
        pcm.byteswap()
    data = pcm.tobytes()
    header = b"RIFF" + (36 + len(data)).to_bytes(4, "little") + b"WAVE"
    header += b"fmt " + (16).to_bytes(4, "little")
    header += (1).to_bytes(2, "little") + (1).to_bytes(2, "little")  # PCM, mono
    header += RATE.to_bytes(4, "little") + (RATE * 2).to_bytes(4, "little")
    header += (2).to_bytes(2, "little") + (16).to_bytes(2, "little")
    return header + b"data" + len(data).to_bytes(4, "little") + data
