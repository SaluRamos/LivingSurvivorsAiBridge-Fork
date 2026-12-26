import http.server
import json
import os
import sys
import numpy as np
from kokoro_onnx import Kokoro

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_PATH = os.path.join(BASE_DIR, "models", "kokoro-v1.0.onnx")
VOICES_PATH = os.path.join(BASE_DIR, "models", "voices-v1.0.bin")
PORT = int(os.environ.get("KOKORO_PORT", "8880"))

print(f"[KokoroTTS] Loading {MODEL_PATH}...", flush=True)
kokoro = Kokoro(MODEL_PATH, VOICES_PATH)
AVAILABLE_VOICES = set(kokoro.get_voices()) if hasattr(kokoro, "get_voices") else set()
print(f"[KokoroTTS] Ready on 127.0.0.1:{PORT} ({len(AVAILABLE_VOICES)} voices)", flush=True)


def pick_voice(requested: str) -> str:
    if not AVAILABLE_VOICES or requested in AVAILABLE_VOICES:
        return requested
    if "pf_dora" in AVAILABLE_VOICES:
        return "pf_dora"
    return next(iter(AVAILABLE_VOICES))


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        pass

    def do_GET(self):
        if self.path == "/health":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"ok": True, "voices": len(AVAILABLE_VOICES)}).encode("utf-8"))
            return
        if self.path == "/voices":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"voices": sorted(list(AVAILABLE_VOICES))}).encode("utf-8"))
            return
        self.send_response(404)
        self.end_headers()

    def do_POST(self):
        if self.path != "/tts":
            self.send_response(404)
            self.end_headers()
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length)
            data = json.loads(raw.decode("utf-8"))
            text = str(data.get("text", "")).strip()
            if not text:
                self.send_response(400)
                self.end_headers()
                return

            voice = pick_voice(str(data.get("voice", "pf_dora")))
            lang = str(data.get("lang", "pt-br"))
            speed = float(data.get("speed", 1.0))

            samples, sr = kokoro.create(text, voice=voice, speed=speed, lang=lang)
            arr = np.asarray(samples, dtype=np.float32)
            if sr != 24000 and len(arr) > 0:
                new_len = max(1, int(round(len(arr) * (24000.0 / float(sr)))))
                x_old = np.linspace(0.0, 1.0, len(arr), endpoint=False)
                x_new = np.linspace(0.0, 1.0, new_len, endpoint=False)
                arr = np.interp(x_new, x_old, arr).astype(np.float32)

            pcm16 = (np.clip(arr, -1.0, 1.0) * 32767.0).astype("<i2").tobytes()
            self.send_response(200)
            self.send_header("Content-Type", "audio/pcm")
            self.send_header("Content-Length", str(len(pcm16)))
            self.end_headers()
            self.wfile.write(pcm16)
        except Exception as e:
            msg = json.dumps({"error": str(e)}).encode("utf-8")
            self.send_response(500)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(msg)))
            self.end_headers()
            self.wfile.write(msg)


if __name__ == "__main__":
    server = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
