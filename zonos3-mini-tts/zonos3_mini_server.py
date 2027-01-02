"""Local Zyphra ZONOS3-Mini inference server."""

import http.server
import json
import os
from pathlib import Path
import re
import threading
import traceback

from huggingface_hub import hf_hub_download
import numpy as np
from safetensors.torch import load_file
import soundfile as sf
import torch
import torchaudio
from transformers import AutoProcessor, Zonos3MiniForConditionalGeneration
import zyphra_textnorm

ENGINE = "zonos3-mini"
MODEL_ID = os.environ.get("ZONOS3_MINI_MODEL", "Zyphra/ZONOS3-Mini").strip() or "Zyphra/ZONOS3-Mini"
PORT = int(os.environ.get("ZONOS3_MINI_PORT", "8885"))
DEVICE = os.environ.get("ZONOS3_MINI_DEVICE", "auto")
ROOT = Path(__file__).resolve().parent.parent
VOICE_DIRS = [ROOT / "chatterbox-tts" / "voices", ROOT / "resources" / "voices"]
LOCK = threading.Lock()
MODEL = None
PROCESSOR = None
ACTIVE_DEVICE = None
SPEAKER_EMBEDDING_CACHE = {}
BUILTIN_VOICES = {}


def load_builtin_voices_catalog():
    global BUILTIN_VOICES
    if BUILTIN_VOICES:
        return BUILTIN_VOICES
    try:
        voices_json_path = hf_hub_download(MODEL_ID, "voices/voices.json")
        with open(voices_json_path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
        if isinstance(data, dict):
            BUILTIN_VOICES = data
    except Exception as exc:
        print(f"[ZONOS3Mini] Aviso ao carregar voices/voices.json: {exc}", flush=True)
    return BUILTIN_VOICES


def list_local_wav_voices():
    voices = {}
    for directory in VOICE_DIRS:
        if directory.is_dir():
            for file in sorted(directory.glob("*.wav")):
                voices.setdefault(file.stem, file)
    return voices


def list_all_voices():
    catalog = load_builtin_voices_catalog()
    out = []
    seen = set()
    # Prioriza vozes nativas em Portugues no topo
    ordered_names = sorted(
        catalog.keys(),
        key=lambda name: (
            0 if str(catalog[name].get("language", "")).lower().startswith("portuguese") else 1,
            name.lower(),
        ),
    )
    for name in ordered_names:
        meta = catalog[name]
        seen.add(name.lower())
        out.append({
            "id": name,
            "file": f"voices/{name}.safetensors",
            "language": meta.get("language"),
            "style": meta.get("style"),
            "gender": meta.get("gender"),
        })
    for stem, wav_path in list_local_wav_voices().items():
        if stem.lower() not in seen:
            seen.add(stem.lower())
            out.append({"id": stem, "file": wav_path.name})
    return out


def normalize_lang_code(lang: str) -> str:
    code = str(lang or "pt-br").strip().lower()
    base = re.split(r"[-_]", code, maxsplit=1)[0]
    if base == "no":
        return "nb"
    return base or "pt"


def pick_default_builtin_voice(language: str, gender: str = "") -> str:
    catalog = load_builtin_voices_catalog()
    if not catalog:
        return ""
    is_male = str(gender or "").strip().lower().startswith("m")
    if language == "pt":
        preferred = "Thiago" if is_male else "Leonor"
        if preferred in catalog:
            return preferred
    elif language == "en":
        preferred = "Wyatt" if is_male else "Savannah"
        if preferred in catalog:
            return preferred
    elif language == "es":
        preferred = "Rodrigo" if is_male else "Ximena"
        if preferred in catalog:
            return preferred
    elif language == "fr" and "Gaspard" in catalog:
        return "Gaspard"
    elif language == "de":
        preferred = "Wolfgang" if is_male else "Liesel"
        if preferred in catalog:
            return preferred
    elif language == "it":
        preferred = "Lorenzo" if is_male else "Ginevra"
        if preferred in catalog:
            return preferred
    elif language == "ko":
        preferred = "Minjun" if is_male else "Seoyeon"
        if preferred in catalog:
            return preferred
    elif language == "zh":
        preferred = "Haoran" if is_male else "Meilin"
        if preferred in catalog:
            return preferred
    elif language == "hi":
        preferred = "Arjun" if is_male else "Ananya"
        if preferred in catalog:
            return preferred
    return "Leonor" if "Leonor" in catalog else next(iter(catalog.keys()))


def get_speaker_embedding_from_wav(wav_path: Path):
    cache_key = f"{ACTIVE_DEVICE}::wav::{wav_path.resolve()}"
    cached = SPEAKER_EMBEDDING_CACHE.get(cache_key)
    if cached is not None:
        return cached

    audio_np, sr = sf.read(str(wav_path), dtype="float32", always_2d=False)
    if audio_np.ndim > 1:
        audio_np = audio_np.mean(axis=-1)
    if audio_np.size == 0:
        raise ValueError(f"Arquivo de referencia de voz vazio: {wav_path}")

    target_sr = int(getattr(PROCESSOR.feature_extractor, "sampling_rate", 16000))
    if int(sr) != target_sr:
        t_wav = torchaudio.functional.resample(torch.from_numpy(audio_np).unsqueeze(0), int(sr), target_sr)
        audio_np = t_wav.squeeze(0).numpy()

    features = PROCESSOR.feature_extractor(
        audio_np,
        sampling_rate=target_sr,
        return_tensors="pt",
    ).to(MODEL.device)
    with torch.inference_mode():
        emb = MODEL.get_speaker_embeddings(
            features.input_features,
            features.input_features_mask,
        ).speaker_embeddings
    SPEAKER_EMBEDDING_CACHE[cache_key] = emb
    return emb


def get_builtin_voice_embedding(voice_name: str):
    cache_key = f"{ACTIVE_DEVICE}::builtin::{voice_name}"
    cached = SPEAKER_EMBEDDING_CACHE.get(cache_key)
    if cached is not None:
        return cached
    safetensors_path = hf_hub_download(MODEL_ID, f"voices/{voice_name}.safetensors")
    voice_data = load_file(safetensors_path)
    emb = voice_data["embedding"][None].to(MODEL.device)
    SPEAKER_EMBEDDING_CACHE[cache_key] = emb
    return emb


def resolve_voice(voice: str, explicit_path: str, language: str, gender: str = ""):
    if explicit_path:
        path = Path(explicit_path)
        if path.suffix.lower() != ".wav" or not path.is_file():
            raise ValueError("Referencia de voz .wav nao encontrada.")
        return voice or path.stem, get_speaker_embedding_from_wav(path)

    requested = str(voice or "").strip()
    catalog = load_builtin_voices_catalog()
    builtin_by_lower = {k.lower(): k for k in catalog.keys()}

    if requested and requested.lower() != "default":
        stem = Path(requested).stem
        if stem.lower() in builtin_by_lower:
            canonical = builtin_by_lower[stem.lower()]
            return canonical, get_builtin_voice_embedding(canonical)
        local_wavs = list_local_wav_voices()
        for key in (stem, f"{stem}-kokoro"):
            if key in local_wavs:
                return key, get_speaker_embedding_from_wav(local_wavs[key])

    fallback_name = pick_default_builtin_voice(language, gender)
    if fallback_name:
        return fallback_name, get_builtin_voice_embedding(fallback_name)

    local_wavs = list_local_wav_voices()
    if local_wavs:
        first_key = next(iter(local_wavs.keys()))
        return first_key, get_speaker_embedding_from_wav(local_wavs[first_key])
    return "default", None


def list_devices():
    devices = [{"id": "cpu", "label": "CPU (Processador)"}]
    if torch.cuda.is_available():
        for index in range(torch.cuda.device_count()):
            props = torch.cuda.get_device_properties(index)
            vram_mb = int(props.total_memory // (1024 * 1024))
            devices.append({
                "id": f"cuda:{index}",
                "label": f"CUDA {index}: {torch.cuda.get_device_name(index)} ({vram_mb} MB)",
            })
    return devices


def load_device(requested: str) -> str:
    global MODEL, PROCESSOR, ACTIVE_DEVICE
    request = str(requested or "auto").strip().lower()
    if request == "auto":
        request = "cuda:0" if torch.cuda.is_available() else "cpu"
    devices = list_devices()
    if request not in {device["id"] for device in devices}:
        raise ValueError(f"Dispositivo indisponivel: {requested}.")
    if MODEL is not None and PROCESSOR is not None and ACTIVE_DEVICE == request:
        return request

    dtype = (
        torch.bfloat16
        if request.startswith("cuda") and torch.cuda.is_bf16_supported()
        else (torch.float16 if request.startswith("cuda") else torch.float32)
    )
    print(
        f"[ZONOS3Mini] torch={torch.__version__} cuda_available={torch.cuda.is_available()} "
        f"devices={devices} model={MODEL_ID} selected={request} dtype={dtype}",
        flush=True,
    )
    processor = AutoProcessor.from_pretrained(MODEL_ID)
    if hasattr(processor, "audio_tokenizer") and processor.audio_tokenizer is not None:
        processor.audio_tokenizer.to(request)
    model = Zonos3MiniForConditionalGeneration.from_pretrained(MODEL_ID, dtype=dtype).to(request)
    model.eval()

    PROCESSOR = processor
    MODEL = model
    ACTIVE_DEVICE = request
    SPEAKER_EMBEDDING_CACHE.clear()
    load_builtin_voices_catalog()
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
            self.send_json(200, {
                "ok": True,
                "activeDevice": ACTIVE_DEVICE,
                "hasCuda": torch.cuda.is_available(),
                "devices": list_devices(),
            })
        elif self.path == "/voices":
            voices = list_all_voices()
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
        if not text:
            raise ValueError("Texto vazio.")
        language = normalize_lang_code(str(data.get("lang") or "pt-br"))
        gender = str(data.get("gender") or "")
        requested_voice = str(data.get("voice") or "")
        explicit_path = str(data.get("audio_prompt_path") or "").strip()
        raw_speed = data.get("speed")

        with LOCK, torch.inference_mode():
            voice_name, speaker_embeddings = resolve_voice(requested_voice, explicit_path, language, gender)
            content = []
            if speaker_embeddings is not None:
                content.append({"type": "audio"})
            content.append({"type": "text", "text": text})
            conversation = [{"role": "user", "content": content}]

            processor_kwargs = {}
            if zyphra_textnorm.supported(language):
                processor_kwargs["language"] = language
            else:
                processor_kwargs["text_normalization"] = False
            if speaker_embeddings is not None:
                processor_kwargs["speaker_embeddings"] = speaker_embeddings
            if raw_speed is not None and raw_speed != "":
                try:
                    spd = float(raw_speed)
                    if np.isfinite(spd) and abs(spd - 1.0) >= 0.03:
                        processor_kwargs["condition_values"] = {
                            "speaking_rate": max(6.5, min(29.3, 15.2 * spd))
                        }
                except (TypeError, ValueError):
                    pass

            inputs = PROCESSOR.apply_chat_template(
                conversation,
                tokenize=True,
                return_dict=True,
                processor_kwargs=processor_kwargs,
            ).to(MODEL.device)

            outputs = MODEL.generate(**inputs, return_dict_in_generate=True)
            decoded = PROCESSOR.decode(outputs.audio_sequences, outputs.sequences)
            wav = decoded[0] if isinstance(decoded, (list, tuple)) else decoded
            if wav.ndim > 1:
                wav = wav.mean(dim=0)

            src_sr = int(getattr(getattr(PROCESSOR, "audio_tokenizer", None), "config", None).sampling_rate or 44100)
            if src_sr != 24000 and wav.numel() > 0:
                wav = torchaudio.functional.resample(wav.float().unsqueeze(0), src_sr, 24000).squeeze(0)
            arr = wav.float().cpu().numpy()

        if not arr.size or not np.isfinite(arr).all():
            raise RuntimeError("Sintese retornou audio vazio ou invalido.")
        pcm = (np.clip(arr, -1.0, 1.0) * 32767.0).astype("<i2").tobytes()
        self.send_response(200)
        self.send_header("Content-Type", "audio/pcm")
        self.send_header("X-TTS-Voice", voice_name)
        self.send_header("X-TTS-Device", str(ACTIVE_DEVICE or "unknown"))
        self.send_header("Content-Length", str(len(pcm)))
        self.end_headers()
        self.wfile.write(pcm)


if __name__ == "__main__":
    load_device(DEVICE)
    with http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler) as server:
        print(f"[ZONOS3Mini] Ready on 127.0.0.1:{PORT} [{ACTIVE_DEVICE}]", flush=True)
        server.serve_forever()
