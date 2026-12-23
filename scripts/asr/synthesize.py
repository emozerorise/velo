"""Recreate only the bundled synthetic prompts with a local macOS voice."""

import json
import subprocess
import tempfile
import wave
from pathlib import Path

import numpy as np
from scipy.signal import resample_poly


def synthesize(binary, line):
    result = subprocess.run([binary, line], capture_output=True, timeout=20, check=True)
    rate = int(next(x for x in result.stderr.splitlines() if x.isdigit()))
    data = resample_poly(np.frombuffer(result.stdout, dtype="<f4"), 16000, rate)
    if len(data) < 8000 or np.max(np.abs(data)) < 0.02:
        raise ValueError("Missing speech from Thai voice")
    return (np.clip(data, -1, 1) * 32767).astype("<i2").tobytes()


def main(destination, controls=False):
    here = Path(__file__).parent
    manifest = "controls.json" if controls else "synthetic.json"
    clips = json.loads((here / manifest).read_text(encoding="utf8"))
    destination.mkdir(parents=True, exist_ok=False)
    with tempfile.TemporaryDirectory() as tmp:
        binary = Path(tmp) / "speech"
        subprocess.run(["swiftc", here / "speech.swift", "-o", binary], check=True)
        for clip in clips:
            lines = clip["reference"].splitlines()
            if clip["group"] == "silence":
                frames = bytes(clip["sourceMs"] * 32)
            else:
                frames = b"".join(synthesize(binary, line) for line in lines)
            with wave.open(str(destination / clip["file"]), "wb") as out:
                out.setparams((1, 2, 16000, 0, "NONE", "NONE"))
                out.writeframes(frames)
            print(clip["id"], len(frames) / 32, "ms")


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--controls", action="store_true")
    args = parser.parse_args()
    main(args.destination, args.controls)
