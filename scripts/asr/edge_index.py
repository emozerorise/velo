"""Build the byte map for a trusted NeMo release from its reference export.

Usage: python3 scripts/asr/edge_index.py edge.nemo exported-directory
Only tensor names, dimensions and source offsets enter the repository.
"""
import hashlib
import io
import json
import struct
import sys
import tarfile
import zipfile
from pathlib import Path

source, export = map(Path, sys.argv[1:])
target = Path(__file__).resolve().parents[2] / "src-tauri/src/transcript/edge"
data = source.read_bytes()
with tarfile.open(source) as archive:
    start = archive.getmember("./model_weights.ckpt").offset_data
offsets = {}
with zipfile.ZipFile(io.BytesIO(data[start:])) as checkpoint:
    for entry in checkpoint.infolist():
        if not entry.filename.startswith("model_weights/data/"):
            continue
        if entry.compress_type != zipfile.ZIP_STORED:
            raise ValueError("Expected uncompressed weights")
        pos = start + entry.header_offset
        pos += 30 + sum(struct.unpack_from("<HH", data, pos + 26))
        offsets[hashlib.sha256(checkpoint.read(entry)).digest()] = pos

with (export / "model.safetensors").open("rb") as stream:
    header = json.loads(stream.read(int.from_bytes(stream.read(8), "little")))
    spans = []
    for name, info in header.items():
        if name == "__metadata__":
            continue
        left, right = info["data_offsets"]
        tensor = stream.read(right - left)
        pos = offsets[hashlib.sha256(tensor).digest()]
        if data[pos:pos + len(tensor)] != tensor:
            raise ValueError(name)
        spans.append([pos, len(tensor)])
(target / "spans.json").write_text(json.dumps(spans))
(target / "header.json").write_text(json.dumps(header, separators=(",", ":")))
(target / "config.json").write_bytes((export / "config.json").read_bytes())
