"""Narration through ElevenLabs. Reads ELEVENLABS_API_KEY if it is set and never prints it.
  python tools/voice.py audition            the same line in three voices
  python tools/voice.py scenes VOICE_ID     one file per scene, skipping any that exist
"""
import base64, json, os, sys, urllib.request
from pathlib import Path
HERE = Path(__file__).resolve().parent.parent
MODEL, SETTINGS = "eleven_v4", {"stability": 0.5, "similarity_boost": 0.75}
VOICES = {"river": "SAz9YHcvj6GT2YYXdXww", "chris": "iP95p4xoKVk53GoZ742B", "eric": "cjVigY5qzO86Huf0OWal"}
SCENES = json.loads((HERE / "scenes.json").read_text())

def speak(text, voice, out):
    body = json.dumps({"text": text, "model_id": MODEL, "voice_settings": SETTINGS}).encode()
    request = urllib.request.Request(
        f"https://api.elevenlabs.io/v1/text-to-speech/{voice}/with-timestamps?output_format=mp3_44100_128", body,
        {"content-type": "application/json", "xi-api-key": os.environ.get("ELEVENLABS_API_KEY", "set-by-proxy")})
    try:
        answer = json.load(urllib.request.urlopen(request, timeout=90))
    except urllib.error.HTTPError as error:
        sys.exit(f"ElevenLabs answered {error.code}: {error.read()[:300]!r}")
    out.with_suffix(".mp3").write_bytes(base64.b64decode(answer["audio_base64"]))
    out.with_suffix(".json").write_text(json.dumps(answer["alignment"]))
    print(out.stem, round(answer["alignment"]["character_end_times_seconds"][-1], 2), "s")

if sys.argv[1] == "audition":
    for name, voice in VOICES.items():
        speak(SCENES[3]["text"], voice, HERE / "build" / f"audition-{name}")
else:
    for scene in SCENES:
        out = HERE / "public/voice" / scene["id"]
        if not out.with_suffix(".mp3").exists():
            speak(scene.get("say", scene["text"]), sys.argv[2], out)
