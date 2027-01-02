import http.server
import json
import os
import re
import sys
import threading
import traceback
from contextlib import closing
import numpy as np
from neutts import NeuTTSMini

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(BASE_DIR), "sources"))
from tts_pcm_stream import send_pcm_stream

LOCAL_MODELS_DIR = os.path.join(BASE_DIR, "models")
PORT = int(os.environ.get("NEUTTS_MINI_PORT", "8883"))
_HAS_LOCAL_MODEL = (
    os.path.isfile(os.path.join(LOCAL_MODELS_DIR, "neutts-backbone-q8_0.gguf"))
    and os.path.isfile(os.path.join(LOCAL_MODELS_DIR, "neutts-decoder-q8_0.gguf"))
)
MODEL_ID = os.environ.get("NEUTTS_MINI_MODEL", "").strip() or (
    LOCAL_MODELS_DIR if _HAS_LOCAL_MODEL else "neuphonic/neutts-mini-1"
)
INITIAL_LANG = os.environ.get("NEUTTS_MINI_LANG", "pt").strip() or "pt"


def has_japanese() -> bool:
    """Japones exige o dicionario `japanese/sys.dic` (107 MB) ao lado dos .gguf (baixado por download_assets.py)."""
    if not os.path.isdir(MODEL_ID):
        return True  # repositorio HF: o proprio neutts baixa o dicionario no primeiro uso
    return os.path.isfile(os.path.join(MODEL_ID, "japanese", "sys.dic"))
N_THREADS = int(os.environ.get("NEUTTS_MINI_THREADS", "0") or "0")

LOCK = threading.Lock()
ACTIVE_DEVICE = "cpu"
MODEL = None

# Metadados das 22 vozes nativas do NeuTTS Mini 1 (para mapeamento de fallback por idioma/genero)
BUILTIN_VOICE_META = {
    "beatriz": ("pt", "female"),
    "rafael": ("pt", "male"),
    "amelia": ("en", "female"),
    "oscar": ("en", "male"),
    "lucia": ("es", "female"),
    "carmen": ("es", "female"),
    "diego": ("es", "male"),
    "camille": ("fr", "female"),
    "chloe": ("fr", "female"),
    "louis": ("fr", "male"),
    "lena": ("de", "female"),
    "jonas": ("de", "male"),
    "felix": ("de", "male"),
    "giulia": ("it", "female"),
    "marco": ("it", "male"),
    "haruka": ("ja", "female"),
    "kenji": ("ja", "male"),
    "minji": ("ko", "female"),
    "junho": ("ko", "male"),
    "mei": ("zh", "female"),
    "wei": ("zh", "male"),
    "hao": ("zh", "male"),
}

DEFAULT_VOICE_BY_LANG_GENDER = {
    ("pt", "female"): "beatriz",
    ("pt", "male"): "rafael",
    ("en", "female"): "amelia",
    ("en", "male"): "oscar",
    ("es", "female"): "lucia",
    ("es", "male"): "diego",
    ("fr", "female"): "camille",
    ("fr", "male"): "louis",
    ("de", "female"): "lena",
    ("de", "male"): "jonas",
    ("it", "female"): "giulia",
    ("it", "male"): "marco",
    ("ja", "female"): "haruka",
    ("ja", "male"): "kenji",
    ("ko", "female"): "minji",
    ("ko", "male"): "junho",
    ("zh", "female"): "mei",
    ("zh", "male"): "wei",
}


def list_builtin_voices():
    speakers = list(getattr(NeuTTSMini, "SPEAKERS", BUILTIN_VOICE_META.keys()))
    out = []
    for vid in speakers:
        lang, gender = BUILTIN_VOICE_META.get(vid, ("en", "female"))
        out.append({
            "id": vid,
            "file": f"{vid}.mtv",
            "language": lang,
            "gender": gender,
        })
    out.sort(key=lambda x: (0 if x["language"] == "pt" else 1, x["language"], x["id"]))
    return out


def map_language_code(lang_code: str) -> str:
    code = str(lang_code or "pt-br").strip().lower().replace("_", "-")
    if code == "en-gb":
        return "en-GB"
    if code.startswith("pt"):
        return "pt"
    if code.startswith("en"):
        return "en"
    if code.startswith("es"):
        return "es"
    if code.startswith("fr"):
        return "fr"
    if code.startswith("de"):
        return "de"
    if code.startswith("it"):
        return "it"
    if code.startswith("ja"):
        return "ja"
    if code.startswith("ko"):
        return "ko"
    if code.startswith("zh"):
        return "zh"
    return "pt"


def infer_gender_hint(voice_id: str, gender_hint: str) -> str:
    g = str(gender_hint or "").strip().lower()
    if g.startswith("m"):
        return "male"
    if g.startswith("f"):
        return "female"
    v = str(voice_id or "").strip().lower()
    if v in BUILTIN_VOICE_META:
        return BUILTIN_VOICE_META[v][1]
    if re.match(r"^[a-z]m_", v):
        return "male"
    return "female"


def resolve_speaker(voice_id: str, lang_code: str, gender_hint: str = "") -> str:
    vid = str(voice_id or "").strip().lower()
    speakers = set(getattr(NeuTTSMini, "SPEAKERS", BUILTIN_VOICE_META.keys()))
    if vid in speakers:
        return vid
    base_lang = lang_code.split("-", 1)[0].lower()
    gender = infer_gender_hint(vid, gender_hint)
    mapped = DEFAULT_VOICE_BY_LANG_GENDER.get((base_lang, gender))
    if mapped and mapped in speakers:
        return mapped
    return "beatriz" if gender == "female" else "rafael"


def split_text_chunks(text: str, max_chars: int = 240):
    """NeuTTS Mini limita cada chamada a ~30s; divide textos longos por frases."""
    clean = re.sub(r"\s+", " ", str(text or "")).strip()
    if not clean:
        return []
    if len(clean) <= max_chars:
        return [clean]

    sentences = re.split(r"(?<=[.!?…])\s+", clean)
    chunks = []
    cur = ""
    for sent in sentences:
        sent = sent.strip()
        if not sent:
            continue
        if len(sent) > max_chars:
            if cur:
                chunks.append(cur)
                cur = ""
            words = sent.split(" ")
            part = ""
            for w in words:
                cand = f"{part} {w}".strip() if part else w
                if len(cand) <= max_chars:
                    part = cand
                else:
                    if part:
                        chunks.append(part)
                    part = w[:max_chars]
            if part:
                chunks.append(part)
            continue

        cand = f"{cur} {sent}".strip() if cur else sent
        if len(cand) <= max_chars:
            cur = cand
        else:
            if cur:
                chunks.append(cur)
            cur = sent
    if cur:
        chunks.append(cur)
    return chunks or [clean[:max_chars]]


def enum_devices():
    return [{"id": "cpu", "label": "CPU (Runtime nativo neutts.dll — Leve)"}]


def load_model() -> str:
    global MODEL, ACTIVE_DEVICE
    py_ver = f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}"
    has_hf = bool(os.environ.get("HF_TOKEN") or os.environ.get("HUGGINGFACE_HUB_TOKEN"))
    source_kind = "local_gguf" if os.path.isdir(MODEL_ID) else "huggingface_hub"
    print(
        f"[NeuTTSMini] python={py_ver} runtime=neutts.dll(gguf-cpu) device=cpu threads={N_THREADS} source={source_kind} hf_env={has_hf}",
        flush=True,
    )
    print(f"[NeuTTSMini] Loading {MODEL_ID} on [cpu]...", flush=True)
    new_model = NeuTTSMini(
        backbone_repo=MODEL_ID,
        language=INITIAL_LANG,
        seed=None,  # SEMPRE aleatoria: cada chamada sorteia uma seed nova (nunca fixar)
        n_threads=N_THREADS,
        neural_engine="off",
        watermark=False,
        telemetry=False,
    )
    with LOCK:
        MODEL = new_model
        ACTIVE_DEVICE = "cpu"
    print(f"[NeuTTSMini] Ready on 127.0.0.1:{PORT} [cpu] ({MODEL_ID}, {len(list_builtin_voices())} voices, japanese={'on' if has_japanese() else 'DICIONARIO AUSENTE'}, seed=aleatoria)", flush=True)
    return "cpu"


try:
    load_model()
except PermissionError as exc:
    first_line = str(exc).splitlines()[0] if str(exc) else str(exc)
    print(f"[NeuTTSMini] ERRO DE AUTENTICACAO HUGGING FACE: {first_line}", flush=True)
    print(
        f"[NeuTTSMini] Como resolver: (1) coloque neutts-backbone-q8_0.gguf e neutts-decoder-q8_0.gguf em '{LOCAL_MODELS_DIR}', "
        "OU (2) aceite os termos em https://huggingface.co/neuphonic/neutts-mini-1 e salve seu Token Hugging Face (hf_...) no painel web.",
        flush=True,
    )
    sys.exit(1)
except Exception as exc:
    print(f"[NeuTTSMini] ERRO FATAL ao carregar modelo: {type(exc).__name__}: {exc}", flush=True)
    traceback.print_exc()
    sys.exit(1)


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
                "engine": "neutts-mini",
                "model": MODEL_ID,
                "device": ACTIVE_DEVICE,
            })
            return
        if self.path == "/devices":
            self._send_json(200, {
                "ok": True,
                "activeDevice": ACTIVE_DEVICE,
                "hasCuda": False,
                "devices": enum_devices(),
            })
            return
        if self.path == "/voices":
            voices = list_builtin_voices()
            self._send_json(200, {
                "ok": True,
                "count": len(voices),
                "voices": voices,
            })
            return
        self.send_response(404)
        self.end_headers()

    def do_POST(self):
        if self.path == "/device":
            self._send_json(200, {"ok": True, "device": ACTIVE_DEVICE})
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

            lang = map_language_code(str(data.get("lang", "pt-br")))
            voice_req = str(data.get("voice", "")).strip()
            gender_hint = str(data.get("gender", "")).strip()
            speaker = resolve_speaker(voice_req, lang, gender_hint)
            if (lang == "ja" or BUILTIN_VOICE_META.get(speaker, ("", ""))[0] == "ja") and not has_japanese():
                self._send_json(503, {"error": "Japones indisponivel: falta o dicionario neutts-mini-tts/models/japanese/sys.dic. Salve o Token Hugging Face no painel para baixar automaticamente."})
                return
            chunks = split_text_chunks(text, max_chars=240)

            if data.get("stream") is True:
                def stream_pcm():
                    if int(getattr(MODEL, "sample_rate", 24000)) != 24000:
                        raise ValueError("Streaming NeuTTS requer saída de 24 kHz.")
                    for chunk in chunks:
                        with closing(MODEL.infer_stream(chunk, speaker=speaker, language=lang)) as audio:
                            for wav in audio:
                                arr = np.asarray(wav, dtype=np.float32).reshape(-1)
                                if arr.size:
                                    yield (np.clip(arr, -1.0, 1.0) * 32767.0).astype("<i2").tobytes()

                with LOCK:
                    send_pcm_stream(self, closing(stream_pcm()), {"X-NeuTTS-Voice": speaker})
                return

            audio_parts = []
            with LOCK:
                sr = int(getattr(MODEL, "sample_rate", 24000))
                for chunk in chunks:
                    wav = MODEL.infer(chunk, speaker=speaker, language=lang)
                    arr_part = np.asarray(wav, dtype=np.float32).reshape(-1)
                    if arr_part.size > 0:
                        audio_parts.append(arr_part)

            arr = np.concatenate(audio_parts) if audio_parts else np.zeros(0, dtype=np.float32)
            if sr != 24000 and arr.size > 0:
                new_len = max(1, int(round(len(arr) * (24000.0 / float(sr)))))
                x_old = np.linspace(0.0, 1.0, len(arr), endpoint=False)
                x_new = np.linspace(0.0, 1.0, new_len, endpoint=False)
                arr = np.interp(x_new, x_old, arr).astype(np.float32)

            pcm16 = (np.clip(arr, -1.0, 1.0) * 32767.0).astype("<i2").tobytes()
            self.send_response(200)
            self.send_header("Content-Type", "audio/pcm")
            self.send_header("X-NeuTTS-Voice", speaker)
            self.send_header("Content-Length", str(len(pcm16)))
            self.end_headers()
            self.wfile.write(pcm16)
        except Exception as e:
            print(f"[NeuTTSMini] ERRO no /tts (voice={data.get('voice', '')}): {type(e).__name__}: {e}", flush=True)
            traceback.print_exc()
            self._send_json(500, {"error": f"{type(e).__name__}: {e}"})


if __name__ == "__main__":
    server = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
