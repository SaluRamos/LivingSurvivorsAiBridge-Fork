import base64
from email.parser import BytesParser
from email.policy import default as default_email_policy
import http.server
import io
import json
import os
import site
import sys
import threading
import traceback
import wave


def _register_nvidia_dll_dirs():
    candidates = []
    roots = [sys.prefix]
    try:
        roots.extend(site.getsitepackages())
    except Exception:
        pass

    for root in roots:
        if not root or not os.path.isdir(root):
            continue
        nvidia_dir = os.path.join(root, "nvidia")
        if os.path.isdir(nvidia_dir):
            for pkg in sorted(os.listdir(nvidia_dir)):
                bin_dir = os.path.join(nvidia_dir, pkg, "bin")
                if os.path.isdir(bin_dir):
                    candidates.append(bin_dir)
        site_nvidia = os.path.join(root, "Lib", "site-packages", "nvidia")
        if os.path.isdir(site_nvidia):
            for pkg in sorted(os.listdir(site_nvidia)):
                bin_dir = os.path.join(site_nvidia, pkg, "bin")
                if os.path.isdir(bin_dir):
                    candidates.append(bin_dir)
        torch_lib = os.path.join(root, "Lib", "site-packages", "torch", "lib")
        if os.path.isdir(torch_lib):
            candidates.append(torch_lib)

    seen = set()
    unique = []
    for p in candidates:
        norm = os.path.normcase(os.path.abspath(p))
        if norm not in seen:
            seen.add(norm)
            unique.append(p)

    if unique:
        current_path = os.environ.get("PATH", "")
        os.environ["PATH"] = os.pathsep.join(unique) + (os.pathsep + current_path if current_path else "")
        if hasattr(os, "add_dll_directory"):
            for p in unique:
                try:
                    os.add_dll_directory(p)
                except Exception:
                    pass


_register_nvidia_dll_dirs()

import av  # noqa: E402
import ctranslate2  # noqa: E402
from faster_whisper import WhisperModel  # noqa: E402
import numpy as np  # noqa: E402

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODELS_DIR = os.path.join(BASE_DIR, "models")
PORT = int(os.environ.get("WHISPER_PORT", "8000"))
MODEL_NAME = os.environ.get("WHISPER_MODEL", "small").strip() or "small"
REQUESTED_DEVICE = os.environ.get("WHISPER_DEVICE", "auto").strip().lower() or "auto"

LOCK = threading.Lock()
MODEL = None
ACTIVE_DEVICE = "cpu"
ACTIVE_COMPUTE_TYPE = "int8"


def _resolve_device_candidates(requested: str):
    cuda_count = 0
    try:
        cuda_count = int(ctranslate2.get_cuda_device_count())
    except Exception:
        cuda_count = 0

    if requested == "cpu":
        return [("cpu", 0, "int8")]

    if requested.startswith("cuda"):
        idx = 0
        if ":" in requested:
            try:
                idx = max(0, int(requested.split(":", 1)[1]))
            except Exception:
                idx = 0
        return [("cuda", idx, "float16"), ("cuda", idx, "int8_float16"), ("cpu", 0, "int8")]

    if cuda_count > 0:
        return [("cuda", 0, "float16"), ("cuda", 0, "int8_float16"), ("cpu", 0, "int8")]
    return [("cpu", 0, "int8")]


def load_whisper_model():
    global MODEL, ACTIVE_DEVICE, ACTIVE_COMPUTE_TYPE
    os.makedirs(MODELS_DIR, exist_ok=True)
    candidates = _resolve_device_candidates(REQUESTED_DEVICE)
    last_err = None

    for dev, dev_idx, compute_type in candidates:
        try:
            print(
                f"[WhisperSTT] Carregando modelo '{MODEL_NAME}' em {dev}:{dev_idx} ({compute_type})...",
                flush=True,
            )
            model = WhisperModel(
                MODEL_NAME,
                device=dev,
                device_index=dev_idx,
                compute_type=compute_type,
                download_root=MODELS_DIR,
            )
            # Valida execução mínima no backend selecionado para detectar DLL CUDA ausente no startup
            if dev == "cuda":
                silent_audio = np.zeros(1600, dtype=np.float32)
                list(model.transcribe(silent_audio, language="pt", beam_size=1)[0])
            MODEL = model
            ACTIVE_DEVICE = f"{dev}:{dev_idx}" if dev == "cuda" else "cpu"
            ACTIVE_COMPUTE_TYPE = compute_type
            print(
                f"[WhisperSTT] Pronto! modelo={MODEL_NAME} | device={ACTIVE_DEVICE} | compute={ACTIVE_COMPUTE_TYPE}",
                flush=True,
            )
            return
        except Exception as exc:
            last_err = exc
            print(
                f"[WhisperSTT] Aviso ao inicializar em {dev} ({compute_type}): {str(exc)[:300]}",
                file=sys.stderr,
                flush=True,
            )

    raise RuntimeError(f"Falha ao carregar modelo Whisper '{MODEL_NAME}': {last_err}")


def _decode_audio_to_16k_float32(audio_bytes: bytes) -> np.ndarray:
    if audio_bytes[:4] == b"RIFF" and audio_bytes[8:12] == b"WAVE":
        try:
            with wave.open(io.BytesIO(audio_bytes), "rb") as wf:
                channels = wf.getnchannels()
                sampwidth = wf.getsampwidth()
                rate = wf.getframerate()
                frames = wf.readframes(wf.getnframes())
            if sampwidth == 2 and len(frames) >= 2:
                pcm = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
                if channels > 1:
                    pcm = pcm.reshape(-1, channels).mean(axis=1)
                if rate != 16000 and len(pcm) > 0:
                    target_len = max(1, int(round(len(pcm) * 16000.0 / float(rate))))
                    x_old = np.linspace(0.0, 1.0, num=len(pcm), endpoint=False)
                    x_new = np.linspace(0.0, 1.0, num=target_len, endpoint=False)
                    pcm = np.interp(x_new, x_old, pcm).astype(np.float32)
                return pcm.astype(np.float32)
        except Exception:
            pass

    resampler = av.audio.resampler.AudioResampler(format="s16", layout="mono", rate=16000)
    raw_chunks = []
    with av.open(io.BytesIO(audio_bytes), mode="r") as container:
        for frame in container.decode(audio=0):
            for resampled in resampler.resample(frame):
                arr = resampled.to_ndarray()
                raw_chunks.append(arr.reshape(-1))
        for resampled in resampler.resample(None):
            arr = resampled.to_ndarray()
            raw_chunks.append(arr.reshape(-1))
    if not raw_chunks:
        return np.zeros(0, dtype=np.float32)
    pcm_s16 = np.concatenate(raw_chunks)
    return (pcm_s16.astype(np.float32) / 32768.0).astype(np.float32)


def _parse_bool_flag(raw_val, default=True):
    if raw_val is None:
        return default
    if isinstance(raw_val, bool):
        return raw_val
    norm = str(raw_val).strip().lower()
    if norm in ("0", "false", "no", "off"):
        return False
    if norm in ("1", "true", "yes", "on"):
        return True
    return default


def _parse_transcription_request(content_type: str, body: bytes):
    ct_lower = str(content_type or "").lower()
    if "application/json" in ct_lower:
        payload = json.loads(body.decode("utf-8") or "{}")
        audio_b64 = str(payload.get("audioBase64") or "")
        audio_bytes = base64.b64decode(audio_b64) if audio_b64 else b""
        lang = str(payload.get("language") or "pt").strip() or "pt"
        use_vad = _parse_bool_flag(payload.get("vadFilter", payload.get("vad_filter")), True)
        return audio_bytes, lang, use_vad

    if "multipart/form-data" in ct_lower:
        header_bytes = f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode("latin-1")
        msg = BytesParser(policy=default_email_policy).parsebytes(header_bytes + body)
        audio_bytes = b""
        lang = "pt"
        use_vad = True
        for part in msg.iter_parts():
            name = part.get_param("name", header="content-disposition")
            if name == "file":
                payload = part.get_payload(decode=True)
                if payload:
                    audio_bytes = payload
            elif name == "language":
                payload = part.get_payload(decode=True)
                if payload:
                    val = payload.decode("utf-8", errors="ignore").strip()
                    if val:
                        lang = val
            elif name in ("vad_filter", "vadFilter"):
                payload = part.get_payload(decode=True)
                if payload is not None:
                    use_vad = _parse_bool_flag(payload.decode("utf-8", errors="ignore"), True)
        return audio_bytes, lang, use_vad

    return body, "pt", True


class WhisperHandler(http.server.BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        return

    def _send_json(self, status_code: int, payload: dict):
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if self.path.split("?", 1)[0] == "/health":
            self._send_json(
                200,
                {
                    "ok": MODEL is not None,
                    "engine": "faster-whisper",
                    "model": MODEL_NAME,
                    "device": ACTIVE_DEVICE,
                    "computeType": ACTIVE_COMPUTE_TYPE,
                    "vadFilter": True,
                },
            )
            return
        self._send_json(404, {"ok": False, "error": "Not Found"})

    def do_POST(self):
        route = self.path.split("?", 1)[0]
        if route not in ("/v1/audio/transcriptions", "/transcribe"):
            self._send_json(404, {"ok": False, "error": "Not Found"})
            return

        if MODEL is None:
            self._send_json(503, {"ok": False, "error": "Modelo Whisper ainda não carregado."})
            return

        try:
            content_len = int(self.headers.get("Content-Length") or "0")
            if content_len <= 0 or content_len > 16 * 1024 * 1024:
                self._send_json(400, {"ok": False, "error": "Corpo da requisição vazio ou grande demais."})
                return
            body = self.rfile.read(content_len)
            audio_bytes, lang, use_vad = _parse_transcription_request(self.headers.get("Content-Type", ""), body)
            if not audio_bytes or len(audio_bytes) < 100:
                self._send_json(400, {"ok": False, "error": "Arquivo de áudio vazio ou inválido."})
                return

            audio_f32 = _decode_audio_to_16k_float32(audio_bytes)
            if len(audio_f32) < 400:
                self._send_json(200, {"text": "", "language": lang, "duration": 0.0})
                return

            with LOCK:
                segments, info = MODEL.transcribe(
                    audio_f32,
                    language=lang,
                    beam_size=3,
                    vad_filter=use_vad,
                    vad_parameters={
                        "threshold": 0.42,
                        "min_speech_duration_ms": 120,
                        "min_silence_duration_ms": 350,
                        "speech_pad_ms": 220,
                    },
                    no_speech_threshold=0.60,
                    log_prob_threshold=-1.0,
                    compression_ratio_threshold=2.2,
                    condition_on_previous_text=False,
                )
                parts = []
                for seg in segments:
                    if getattr(seg, "no_speech_prob", 0.0) > 0.72:
                        continue
                    txt = str(getattr(seg, "text", "") or "").strip()
                    if txt:
                        parts.append(txt)
                text = " ".join(parts).strip()

            self._send_json(
                200,
                {
                    "text": text,
                    "language": getattr(info, "language", lang),
                    "duration": round(float(getattr(info, "duration", 0.0) or 0.0), 3),
                },
            )
        except Exception as exc:
            traceback.print_exc()
            self._send_json(500, {"ok": False, "error": str(exc)})


class ThreadingHTTPServer(http.server.ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


if __name__ == "__main__":
    cuda_devs = 0
    try:
        cuda_devs = int(ctranslate2.get_cuda_device_count())
    except Exception:
        cuda_devs = 0
    print(
        f"[WhisperSTT] Startup | ctranslate2={ctranslate2.__version__} | cuda_devices={cuda_devs} | requested_device={REQUESTED_DEVICE} | port={PORT}",
        flush=True,
    )
    load_whisper_model()
    server = ThreadingHTTPServer(("127.0.0.1", PORT), WhisperHandler)
    print(f"[WhisperSTT] Servidor HTTP ouvindo em http://127.0.0.1:{PORT}", flush=True)
    server.serve_forever()
