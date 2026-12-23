"""Transcribes files with Whisper and scores them: python tools/hear.py FILE... -- expected text"""
import re, subprocess, sys
import jiwer
import numpy as np
from faster_whisper import WhisperModel
cut = sys.argv.index("--"); files, want = sys.argv[1:cut], " ".join(sys.argv[cut + 1:])
NUM = {"100":"one hundred","14":"fourteen","5":"five","4":"four"}
def plain(t):
    t = re.sub(r"\d+", lambda m: NUM.get(m[0], m[0]), t.lower().replace("’", "'").replace("-", " "))
    return re.sub(r"\s+", " ", re.sub(r"[^a-z' ]", " ", t)).strip()
model = WhisperModel("small.en", compute_type="int8", cpu_threads=4)
for file in files:
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", file, "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], capture_output=True, check=True).stdout
    parts, info = model.transcribe(np.frombuffer(raw, np.float32), beam_size=5, word_timestamps=True)
    parts = list(parts); text = " ".join(p.text.strip() for p in parts)
    words = [w for p in parts for w in p.words]
    spoken = words[-1].end - words[0].start
    print(f"{file}: WER {jiwer.wer(plain(want), plain(text)):.3f}  {len(want.split())/spoken*60:.0f} wpm  {info.duration:.1f}s\n  {text}")
