"""Local Chatterbox Multilingual V3 inference server."""

import http.server
import json
import os
from pathlib import Path
import re
import threading
import traceback

import numpy as np
import torch
import torchaudio
from chatterbox.mtl_tts import ChatterboxMultilingualTTS

ENGINE = "chatterbox-multilingual"
MODEL_ID = "t3_mtl23ls_v3"
PORT = int(os.environ.get("CHATTERBOX_MULTILINGUAL_PORT", "8884"))
DEVICE = os.environ.get("CHATTERBOX_MULTILINGUAL_DEVICE", "auto")
ROOT = Path(__file__).resolve().parent.parent
VOICE_DIRS = [ROOT / "chatterbox-tts" / "voices", ROOT / "resources" / "voices"]
LOCK = threading.Lock()
MODEL = None
BUILTIN_VOICE = None
ACTIVE_DEVICE = None


def list_voices():
    voices = {"default": None}
    for directory in VOICE_DIRS:
        for file in sorted(directory.glob("*.wav")):
            voices.setdefault(file.stem, file)
    return voices


def resolve_voice(voice, explicit_path):
    if explicit_path:
        path = Path(explicit_path)
        if path.suffix.lower() != ".wav" or not path.is_file():
            raise ValueError("Referência de voz .wav não encontrada.")
        return voice or path.stem, path
    stem = Path(voice).stem if voice else "default"
    voices = list_voices()
    for key in (stem, f"{stem}-kokoro"):
        if key in voices:
            return key, voices[key]
    return "default", None


def list_devices():
    devices = [{"id": "cpu", "label": "CPU (Processador)"}]
    if torch.cuda.is_available():
        devices.extend(
            {"id": f"cuda:{index}", "label": f"CUDA {index}: {torch.cuda.get_device_name(index)}"}
            for index in range(torch.cuda.device_count())
        )
    return devices


def load_device(requested):
    global MODEL, ACTIVE_DEVICE, BUILTIN_VOICE
    request = requested.strip().lower()
    if request == "auto":
        request = "cuda:0" if torch.cuda.is_available() else "cpu"
    devices = list_devices()
    if request not in {device["id"] for device in devices}:
        raise ValueError(f"Dispositivo indisponível: {requested}.")
    if MODEL is not None and ACTIVE_DEVICE == request:
        return request
    print(f"[ChatterboxMultilingual] torch={torch.__version__} cuda_available={torch.cuda.is_available()} "
          f"devices={devices} model={MODEL_ID} selected={request}", flush=True)
    model = ChatterboxMultilingualTTS.from_pretrained(device=request, t3_model="v3")
    BUILTIN_VOICE = model.conds
    MODEL, ACTIVE_DEVICE = model, request
    return request


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def send_json(self, status, value):
        body = json.dumps(value).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            self.send_json(200, {"ok": True, "engine": ENGINE, "model": MODEL_ID, "device": ACTIVE_DEVICE})
        elif self.path == "/devices":
            self.send_json(200, {"ok": True, "activeDevice": ACTIVE_DEVICE,
                                 "hasCuda": torch.cuda.is_available(), "devices": list_devices()})
        elif self.path == "/voices":
            voices = [{"id": voice, "file": path.name if path else "conds.pt"} for voice, path in list_voices().items()]
            self.send_json(200, {"ok": True, "count": len(voices), "voices": voices})
        else:
            self.send_json(404, {"ok": False, "error": "Rota desconhecida."})

    def do_POST(self):
        if self.path not in ("/device", "/tts"):
            self.send_json(404, {"ok": False, "error": "Rota desconhecida."})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 65536:
                raise ValueError("Corpo JSON vazio ou maior que 64 KiB.")
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict):
                raise ValueError("O corpo precisa ser um objeto JSON.")
            if self.path == "/device":
                with LOCK:
                    device = load_device(str(data.get("device", "auto")))
                self.send_json(200, {"ok": True, "device": device})
                return
            self.synthesize(data)
        except (ValueError, TypeError) as error:
            self.send_json(400, {"ok": False, "error": str(error)})
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            return
        except Exception as error:
            traceback.print_exc()
            self.send_json(500, {"ok": False, "error": f"{type(error).__name__}: {error}"})

    def synthesize(self, data):
        text = str(data.get("text") or "").strip()
        language = re.split("[-_]", str(data.get("lang") or "pt").lower(), maxsplit=1)[0]
        if not text:
            raise ValueError("Texto vazio.")
        if language not in ChatterboxMultilingualTTS.get_supported_languages():
            raise ValueError(f"Idioma não suportado: {language}.")
        voice, reference = resolve_voice(str(data.get("voice") or ""), data.get("audio_prompt_path"))
        with LOCK, torch.inference_mode():
            # Avoid reusing the last NPC's conditioning when the built-in voice is requested.
            MODEL.conds = BUILTIN_VOICE
            try:
                wav = MODEL.generate(text, language_id=language, audio_prompt_path=str(reference) if reference else None)
                if wav.shape[0] > 1:
                    wav = wav.mean(dim=0, keepdim=True)
                if MODEL.sr != 24000:
                    wav = torchaudio.functional.resample(wav, MODEL.sr, 24000)
                arr = wav.squeeze(0).float().cpu().numpy()
            finally:
                MODEL.conds = BUILTIN_VOICE
        if not arr.size or not np.isfinite(arr).all():
            raise RuntimeError("Síntese retornou áudio vazio ou inválido.")
        pcm = (np.clip(arr, -1, 1) * 32767).astype("<i2").tobytes()
        self.send_response(200)
        self.send_header("Content-Type", "audio/pcm")
        self.send_header("X-TTS-Voice", voice)
        self.send_header("Content-Length", str(len(pcm)))
        self.end_headers()
        self.wfile.write(pcm)


if __name__ == "__main__":
    load_device(DEVICE)
    with http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler) as server:
        print(f"[ChatterboxMultilingual] Ready on 127.0.0.1:{PORT} [{ACTIVE_DEVICE}]", flush=True)
        server.serve_forever()
