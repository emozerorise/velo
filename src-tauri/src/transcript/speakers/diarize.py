"""Local, isolated worker. Only time spans and anonymous IDs leave the process."""
import json
import sys
import wave
from pathlib import Path

import numpy as np
import sherpa_onnx as so

root, audio, result = map(Path, sys.argv[1:])
cfg = so.OfflineSpeakerDiarizationConfig(
    segmentation=so.OfflineSpeakerSegmentationModelConfig(
        pyannote=so.OfflineSpeakerSegmentationPyannoteModelConfig(
            model=str(root / 'segmentation.onnx')),
        num_threads=2,
    ),
    embedding=so.SpeakerEmbeddingExtractorConfig(
        model=str(root / 'embedding.onnx'), num_threads=2),
    clustering=so.FastClusteringConfig(num_clusters=-1, threshold=0.9),
    min_duration_on=0.25,
    min_duration_off=0.2,
)
engine = so.OfflineSpeakerDiarization(cfg)
with wave.open(str(audio), 'rb') as stream:
    assert stream.getnchannels() == 1 and stream.getsampwidth() == 2
    assert stream.getframerate() == engine.sample_rate
    samples = np.frombuffer(stream.readframes(stream.getnframes()), dtype='<i2')
turns = engine.process(samples.astype(np.float32) / 32768).sort_by_start_time()
ids = {}
result.write_text(json.dumps([[t.start, t.end, ids.setdefault(t.speaker, len(ids))]
                              for t in turns]), encoding='utf-8')
