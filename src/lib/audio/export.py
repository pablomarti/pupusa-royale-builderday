"""Export the Pupusa Royale theme: canonical MIDI plus a synthesized WAV preview.

    python3 src/lib/audio/export.py          # write public/audio/pupusa-royale.mid and -preview.wav
    python3 src/lib/audio/export.py --check  # exit 1 if the committed files are stale

The MIDI file is the canonical asset; the WAV is rendered from those exact
MIDI bytes and is only a listening preview. Both outputs are deterministic.
"""

from __future__ import annotations

import hashlib
import sys
from pathlib import Path

import score
import synth

ROOT = Path(__file__).resolve().parents[3]
OUT_DIR = ROOT / "public" / "audio"
MIDI_PATH = OUT_DIR / "pupusa-royale.mid"
WAV_PATH = OUT_DIR / "pupusa-royale-preview.wav"


def build() -> dict[Path, bytes]:
    midi = score.build_midi()
    return {MIDI_PATH: midi, WAV_PATH: synth.render(midi)}


def main(argv: list[str]) -> int:
    outputs = build()
    if "--check" in argv:
        stale = [p for p, data in outputs.items() if not p.exists() or p.read_bytes() != data]
        for path in stale:
            print(f"STALE {path.relative_to(ROOT)}")
        if not stale:
            print("OK outputs match the score")
        return 1 if stale else 0
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for path, data in outputs.items():
        path.write_bytes(data)
        digest = hashlib.sha256(data).hexdigest()[:16]
        print(f"wrote {path.relative_to(ROOT)} ({len(data)} bytes, sha256 {digest})")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
