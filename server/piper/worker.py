"""
Piper TTS worker for Vispr Flow (https://github.com/OHF-Voice/piper1-gpl, GPL-3.0; run as a separate process).
argv[1]: JSON {lang: {"path": ".../voice.onnx", "speaker": int|null}}
stdin:  one JSON request per line  {"id": str, "lang": "ta|hi|en", "text": str, "lengthScale": float}
stdout: one JSON reply per line    {"id": str, "wav": base64} or {"id": str, "error": str}
Voices stay loaded, so each sentence takes well under a second on CPU.
"""
import base64
import io
import json
import sys
import wave

from piper import PiperVoice, SynthesisConfig

voices = {}
for lang, spec in json.loads(sys.argv[1]).items():
    try:
        voices[lang] = (PiperVoice.load(spec["path"]), spec.get("speaker"))
    except Exception as exc:  # a missing voice disables that language only
        print(json.dumps({"warn": f"{lang}: {exc}"}), flush=True)

print(json.dumps({"ready": sorted(voices)}), flush=True)

for line in sys.stdin:
    req = {}
    try:
        req = json.loads(line)
        voice, speaker = voices[req["lang"]]
        scale = min(2.0, max(0.5, float(req.get("lengthScale", 1.0))))
        buf = io.BytesIO()
        with wave.open(buf, "wb") as out:
            voice.synthesize_wav(req["text"], out, syn_config=SynthesisConfig(speaker_id=speaker, length_scale=scale))
        print(json.dumps({"id": req["id"], "wav": base64.b64encode(buf.getvalue()).decode("ascii")}), flush=True)
    except Exception as exc:
        print(json.dumps({"id": req.get("id"), "error": str(exc)}), flush=True)
