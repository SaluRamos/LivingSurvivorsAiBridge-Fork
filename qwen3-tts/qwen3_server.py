import http.server
import json
import os
import threading
import traceback
import numpy as np
import torch
from qwen_tts import Qwen3TTSModel

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
LOCAL_VOICES_DIR = os.path.join(BASE_DIR, "voices")
SHARED_VOICES_DIR = os.path.join(os.path.dirname(BASE_DIR), "resources", "voices")
PORT = int(os.environ.get("QWEN3_PORT", "8882"))
MODEL_ID = os.environ.get("QWEN3_MODEL", "Qwen/Qwen3-TTS-12Hz-0.6B-Base").strip()
INITIAL_DEVICE = os.environ.get("QWEN3_DEVICE", "auto").strip().lower() or "auto"

LOCK = threading.Lock()
ACTIVE_DEVICE = "cpu"
MODEL = None
# Cache apenas de speaker embedding (prompt do locutor), NAO cache de audio final!
SPEAKER_PROMPT_CACHE = {}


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


def map_language_name(lang_code: str) -> str:
    code = str(lang_code or "pt-br").strip().lower()
    if code.startswith("pt"):
        return "Portuguese"
    if code.startswith("en"):
        return "English"
    if code.startswith("es"):
        return "Spanish"
    if code.startswith("fr"):
        return "French"
    if code.startswith("de"):
        return "German"
    if code.startswith("it"):
        return "Italian"
    if code.startswith("ja"):
        return "Japanese"
    if code.startswith("ko"):
        return "Korean"
    if code.startswith("ru"):
        return "Russian"
    if code.startswith("zh"):
        return "Chinese"
    return "Portuguese"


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


def has_flash_attn() -> bool:
    try:
        import importlib.util
        return importlib.util.find_spec("flash_attn") is not None
    except Exception:
        return False


def load_model(device_spec: str) -> str:
    global MODEL, ACTIVE_DEVICE
    dev = resolve_device(device_spec)
    dtype = torch.bfloat16 if dev.startswith("cuda") and torch.cuda.is_bf16_supported() else (torch.float16 if dev.startswith("cuda") else torch.float32)
    print(f"[Qwen3TTS] torch={torch.__version__} cuda_available={torch.cuda.is_available()} devices={torch.cuda.device_count()} requested={device_spec} -> using [{dev}] dtype={dtype}", flush=True)
    print(f"[Qwen3TTS] Loading {MODEL_ID} on [{dev}]...", flush=True)
    attn_candidates = []
    if dev.startswith("cuda"):
        if has_flash_attn():
            attn_candidates.append("flash_attention_2")
        attn_candidates.append("sdpa")
    attn_candidates.append(None)

    new_model = None
    last_err = None
    used_attn = "default"
    for cand in attn_candidates:
        load_kwargs = {"device_map": dev, "dtype": dtype}
        if cand:
            load_kwargs["attn_implementation"] = cand
        try:
            new_model = Qwen3TTSModel.from_pretrained(MODEL_ID, **load_kwargs)
            used_attn = cand or "default"
            break
        except Exception as attn_err:
            last_err = attn_err
            if cand:
                print(f"[Qwen3TTS] Aviso {cand} falhou ({attn_err}); tentando fallback...", flush=True)
    if new_model is None and last_err is not None:
        raise last_err
    with LOCK:
        MODEL = new_model
        ACTIVE_DEVICE = dev
        SPEAKER_PROMPT_CACHE.clear()
    print(f"[Qwen3TTS] Ready on 127.0.0.1:{PORT} [{dev}] attn={used_attn} ({MODEL_ID})", flush=True)
    return dev


def get_speaker_prompt(ref_wav_path: str):
    key = f"{ACTIVE_DEVICE}::{os.path.abspath(ref_wav_path)}"
    prompt = SPEAKER_PROMPT_CACHE.get(key)
    if prompt is None:
        prompt = MODEL.create_voice_clone_prompt(
            ref_audio=ref_wav_path,
            x_vector_only_mode=True,
        )
        SPEAKER_PROMPT_CACHE[key] = prompt
    return prompt


try:
    load_model(INITIAL_DEVICE)
except Exception as exc:
    print(f"[Qwen3TTS] ERRO FATAL ao carregar modelo: {type(exc).__name__}: {exc}", flush=True)
    traceback.print_exc()
    raise


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        pass

    def _send_json(self, status, payload):
        out = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(out)))
        self.end_headers()
        self.wfile.write(out)

    def do_GET(self):
        if self.path == "/health":
            self._send_json(200, {
                "ok": True,
                "engine": "qwen3-tts",
                "model": MODEL_ID,
                "device": ACTIVE_DEVICE,
            })
            return
        if self.path == "/devices":
            self._send_json(200, {
                "ok": True,
                "activeDevice": ACTIVE_DEVICE,
                "hasCuda": torch.cuda.is_available(),
                "devices": enum_devices(),
            })
            return
        if self.path == "/voices":
            presets = list_voice_presets()
            self._send_json(200, {
                "ok": True,
                "count": len(presets),
                "voices": presets,
            })
            return
        self.send_response(404)
        self.end_headers()

    def do_POST(self):
        if self.path == "/device":
            try:
                length = int(self.headers.get("Content-Length", "0"))
                data = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
                used = load_model(str(data.get("device", "auto")))
                self._send_json(200, {"ok": True, "device": used})
            except Exception as e:
                traceback.print_exc()
                self._send_json(500, {"ok": False, "error": f"{type(e).__name__}: {e}"})
            return

        if self.path != "/tts":
            self.send_response(404)
            self.end_headers()
            return

        data = {}
        try:
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length)
            data = json.loads(raw.decode("utf-8") or "{}")
            text = str(data.get("text", "")).strip()
            if not text:
                self._send_json(400, {"error": "text vazio"})
                return

            voice_id = str(data.get("voice", "")).strip()
            language = map_language_name(str(data.get("lang", "pt-br")))
            ref_wav = resolve_voice_path(voice_id, str(data.get("audio_prompt_path", "")).strip())
            if not ref_wav:
                all_presets = list_voice_presets()
                if all_presets:
                    ref_wav = resolve_voice_path(all_presets[0]["id"], "")
            if not ref_wav:
                self._send_json(400, {"error": f"Nenhum preset de voz .wav encontrado para '{voice_id}'."})
                return

            with LOCK:
                voice_prompt = get_speaker_prompt(ref_wav)
                wavs, sr = MODEL.generate_voice_clone(
                    text=text,
                    language=language,
                    voice_clone_prompt=voice_prompt,
                )

            arr = np.asarray(wavs[0], dtype=np.float32)
            if arr.ndim > 1:
                arr = arr.mean(axis=0)
            if int(sr) != 24000:
                import torchaudio
                t_wav = torch.from_numpy(arr).unsqueeze(0)
                t_wav = torchaudio.functional.resample(t_wav, int(sr), 24000)
                arr = t_wav.squeeze(0).cpu().numpy().astype(np.float32)

            pcm16 = (np.clip(arr, -1.0, 1.0) * 32767.0).astype("<i2").tobytes()
            self.send_response(200)
            self.send_header("Content-Type", "audio/pcm")
            self.send_header("Content-Length", str(len(pcm16)))
            self.end_headers()
            self.wfile.write(pcm16)
        except Exception as e:
            print(f"[Qwen3TTS] ERRO no /tts (voice={data.get('voice', '')}): {type(e).__name__}: {e}", flush=True)
            traceback.print_exc()
            self._send_json(500, {"error": f"{type(e).__name__}: {e}"})


if __name__ == "__main__":
    server = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
