import http.server
import json
import os
import threading
import numpy as np
import torch
import torchaudio
import perth
if getattr(perth, "PerthImplicitWatermarker", None) is None:
    print("[ChatterboxTurbo] Aviso: perth.PerthImplicitWatermarker indisponivel (resemble-perth); usando watermarker no-op.", flush=True)
    class _NoopWatermarker:
        def apply_watermark(self, wav, sample_rate=24000):
            return wav
    perth.PerthImplicitWatermarker = _NoopWatermarker
from chatterbox.tts_turbo import ChatterboxTurboTTS

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
LOCAL_VOICES_DIR = os.path.join(BASE_DIR, "voices")
SHARED_VOICES_DIR = os.path.join(os.path.dirname(BASE_DIR), "resources", "voices")
PORT = int(os.environ.get("CHATTERBOX_PORT", "8881"))
INITIAL_DEVICE = os.environ.get("CHATTERBOX_DEVICE", "auto").strip().lower() or "auto"


def get_voices_dirs():
    dirs = []
    if os.path.isdir(LOCAL_VOICES_DIR):
        dirs.append(LOCAL_VOICES_DIR)
    if os.path.isdir(SHARED_VOICES_DIR):
        dirs.append(SHARED_VOICES_DIR)
    return dirs


def list_voice_presets():
    seen = set()
    out = []
    for vdir in get_voices_dirs():
        for name in sorted(os.listdir(vdir)):
            if name.lower().endswith(".wav"):
                vid = os.path.splitext(name)[0]
                if vid not in seen:
                    seen.add(vid)
                    out.append({"id": vid, "file": name})
    out.sort(key=lambda x: x["id"])
    return out


def resolve_voice_path(voice_id: str, explicit_path: str):
    if explicit_path and os.path.exists(explicit_path):
        return explicit_path
    vid = os.path.basename(str(voice_id or "").strip())
    if not vid:
        return None
    stem = vid[:-4] if vid.lower().endswith(".wav") else vid
    candidates = [f"{stem}.wav"]
    if not stem.lower().endswith("-kokoro"):
        candidates.append(f"{stem}-kokoro.wav")
    for vdir in get_voices_dirs():
        for fname in candidates:
            cand = os.path.join(vdir, fname)
            if os.path.exists(cand):
                return cand
    return None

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
    print(f"[ChatterboxTurbo] torch={torch.__version__} cuda_available={torch.cuda.is_available()} devices={torch.cuda.device_count()} requested={device_spec} -> using [{dev}]", flush=True)
    print(f"[ChatterboxTurbo] Loading model on [{dev}]...", flush=True)
    new_model = ChatterboxTurboTTS.from_pretrained(device=dev)
    # Evita RuntimeError: expected scalar type Float but found Double (pyloudnorm promove float32 -> float64)
    _orig_norm = new_model.norm_loudness
    def _norm_f32(wav, sr, target_lufs=-27):
        return np.asarray(_orig_norm(wav, sr, target_lufs=target_lufs), dtype=np.float32)
    new_model.norm_loudness = _norm_f32

    _s3_tokzr = new_model.s3gen.tokenizer
    _orig_log_mel = _s3_tokzr.log_mel_spectrogram
    def _log_mel_f32(audio, padding=0):
        if isinstance(audio, torch.Tensor) and audio.dtype == torch.float64:
            audio = audio.float()
        elif isinstance(audio, np.ndarray) and audio.dtype == np.float64:
            audio = audio.astype(np.float32)
        return _orig_log_mel(audio, padding=padding)
    _s3_tokzr.log_mel_spectrogram = _log_mel_f32

    with LOCK:
        MODEL = new_model
        ACTIVE_DEVICE = dev
    print(f"[ChatterboxTurbo] Ready on 127.0.0.1:{PORT} [{dev}]", flush=True)
    return dev


try:
    load_model(INITIAL_DEVICE)
except Exception as exc:
    import traceback
    print(f"[ChatterboxTurbo] ERRO FATAL ao carregar modelo: {type(exc).__name__}: {exc}", flush=True)
    traceback.print_exc()
    raise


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
        if self.path == "/voices":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            presets = list_voice_presets()
            self.wfile.write(json.dumps({
                "ok": True,
                "count": len(presets),
                "voices": presets,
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

            voice_id = str(data.get("voice", "")).strip()
            ref_wav = resolve_voice_path(voice_id, str(data.get("audio_prompt_path", "")).strip())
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
            import traceback
            print(f"[ChatterboxTurbo] ERRO no /tts (voice={data.get('voice', '') if 'data' in locals() else ''}): {type(e).__name__}: {e}", flush=True)
            traceback.print_exc()
            msg = json.dumps({"error": f"{type(e).__name__}: {e}"}).encode("utf-8")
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
