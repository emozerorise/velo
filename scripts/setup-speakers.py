"""Optional local speaker runtime. Run with Python 3.12 and uv installed."""
import hashlib
import os
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path

base = (Path(os.environ["APPDATA"]) if sys.platform == "win32" else
        Path.home() / "Library/Application Support" if sys.platform == "darwin" else
        Path(os.environ.get("XDG_DATA_HOME", Path.home() / ".local/share")))
root = base / "com.velo.player" / "speaker-ai"
root.mkdir(parents=True, exist_ok=True)
env = root / "venv"
python = env / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")
if not python.exists():
    subprocess.run(["uv", "venv", "--python", "3.12", str(env)], check=True)
subprocess.run(["uv", "pip", "install", "--python", str(python),
                "sherpa-onnx==2.0.4", "numpy==2.5.5"], check=True)


def fetch(asset, digest, target, member=None):
    url = "https://github.com/k2-fsa/sherpa-onnx/releases/download/" + asset
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        path = Path(tmp) / "artifact"
        urllib.request.urlretrieve(url, path)
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError("Unexpected model checksum")
        if member:
            with tarfile.open(path) as archive:
                model = Path(tmp) / "model"
                model.write_bytes(archive.extractfile(member).read())
            path = model
        path.replace(root / target)


fetch("speaker-segmentation-models/sherpa-onnx-pyannote-segmentation-3-0.tar.bz2",
      "24615ee884c897d9d2ba09bb4d30da6bb1b15e685065962db5b02e76e4996488",
      "segmentation.onnx", "sherpa-onnx-pyannote-segmentation-3-0/model.onnx")
fetch("speaker-recongition-models/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx",
      "53cab20ba8f2eb2f6e2d89ecc18e88ef3222169b61b4419cbc13666744a4574b",
      "embedding.onnx")
print("Speaker models ready in", root)
