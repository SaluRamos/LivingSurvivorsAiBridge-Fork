import http.server
import json
import os
import threading
import numpy as np
import torch
import torchaudio
from chatterbox.tts_turbo import ChatterboxTurboTTS

PORT = int(os.environ.get("CHATTERBOX_PORT", "8881"))
INITIAL_DEVICE = os.environ.get("CHATTERBOX_DEVICE", "auto").strip().lower() or "auto"

LOCK = threading.Lock()
ACTIVE_DEVICE = "cpu"
MODEL = None


def enum_devices():
    devices = []
    if torch.cuda.is_available():
        for i in range(torch.cuda.device_count()):
            name = torch.cuda.get_device_name(i)
            props = torch.cuda.get_device_properties(i)
            vram_mb = int(props.total_memory // (1024 * 1024))
            devices.append({"id": f"cuda:{i}", "label": f"CUDA {i}: {name} ({vram_mb} MB)"})
    devices.append({"id": "cpu", "label": "CPU (Processador — Lento)"})
    return devices


def resolve_device(spec: str) -> str:
    s = (spec or "auto").strip().lower()
    if s == "auto":
        return "cuda:0" if torch.cuda.is_available() else "cpu"
    if s.startswith("cuda") and torch.cuda.is_available():
        idx = 0
        if ":" in s:
            try:
                idx = int(s.split(":", 1)[1])
            except Exception:
                idx = 0
        if 0 <= idx < torch.cuda.device_count():
            return f"cuda:{idx}"
    return "cpu"


def load_model(device_spec: str) -> str:
    global MODEL, ACTIVE_DEVICE
    dev = resolve_device(device_spec)
    print(f"[ChatterboxTurbo] Loading model on [{dev}]...", flush=True)
    new_model = ChatterboxTurboTTS.from_pretrained(device=dev)
    with LOCK:
        MODEL = new_model
        ACTIVE_DEVICE = dev
    print(f"[ChatterboxTurbo] Ready on 127.0.0.1:{PORT} [{dev}]", flush=True)
    return dev


load_model(INITIAL_DEVICE)


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        pass

    def do_GET(self):
        if self.path == "/health":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({
                "ok": True,
                "engine": "chatterbox-turbo",
                "device": ACTIVE_DEVICE,
            }).encode("utf-8"))
            return
        if self.path == "/devices":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({
                "ok": True,
                "activeDevice": ACTIVE_DEVICE,
                "hasCuda": torch.cuda.is_available(),
                "devices": enum_devices(),
            }).encode("utf-8"))
            return
        self.send_response(404)
        self.end_headers()

    def do_POST(self):
        global MODEL, ACTIVE_DEVICE
        if self.path == "/device":
            try:
                length = int(self.headers.get("Content-Length", "0"))
                data = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
                used = load_model(str(data.get("device", "auto")))
                out = json.dumps({"ok": True, "device": used}).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(out)))
                self.end_headers()
                self.wfile.write(out)
            except Exception as e:
                msg = json.dumps({"ok": False, "error": str(e)}).encode("utf-8")
                self.send_response(500)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(msg)))
                self.end_headers()
                self.wfile.write(msg)
            return

        if self.path != "/tts":
            self.send_response(404)
            self.end_headers()
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length)
            data = json.loads(raw.decode("utf-8") or "{}")
            text = str(data.get("text", "")).strip()
            if not text:
                self.send_response(400)
                self.end_headers()
                return

            ref_wav = str(data.get("audio_prompt_path", "")).strip() or None
            with LOCK:
                if ref_wav and os.path.exists(ref_wav):
                    wav = MODEL.generate(text, audio_prompt_path=ref_wav)
                else:
                    wav = MODEL.generate(text)
                sr = int(getattr(MODEL, "sr", 24000))

            if wav.ndim > 1:
                wav = wav.mean(dim=0, keepdim=True)
            if sr != 24000:
                wav = torchaudio.functional.resample(wav, sr, 24000)

            arr = wav.squeeze(0).detach().cpu().numpy().astype(np.float32)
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
