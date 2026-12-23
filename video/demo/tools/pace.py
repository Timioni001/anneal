"""Trims silence, slows every scene by the same amount, evens the loudness and writes build/timing.json with word times."""
import json, re, subprocess
from pathlib import Path
HERE = Path(__file__).resolve().parent.parent
TEMPO = 0.92
timing = {}
for scene in json.loads((HERE / "scenes.json").read_text()):
    source = HERE / "public/voice" / f"{scene['id']}.mp3"
    a = json.loads(source.with_suffix(".json").read_text())
    chars, starts, ends = a["characters"], a["character_start_times_seconds"], a["character_end_times_seconds"]
    first = next(i for i, c in enumerate(chars) if c.isalnum()); last = max(i for i, c in enumerate(chars) if c.isalnum())
    begin, end = max(0, starts[first] - 0.05), ends[last] + 0.25
    words = [{"text": m[0], "start": round((starts[m.start()] - begin) / TEMPO, 3), "end": round((ends[m.end() - 1] - begin) / TEMPO, 3)} for m in re.finditer(r"\S+", "".join(chars))]
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", source, "-af", f"atrim={begin}:{end},asetpts=PTS-STARTPTS,atempo={TEMPO},loudnorm=I=-18:TP=-2,aresample=48000", source.with_suffix(".wav")], check=True)
    length = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", source.with_suffix(".wav")], capture_output=True, text=True).stdout)
    timing[scene["id"]] = {"length": length, "words": words}
    print(scene["id"], round(length, 2))
(HERE / "build/timing.json").write_text(json.dumps(timing, indent=1))
print("speech", round(sum(t["length"] for t in timing.values()), 1))
