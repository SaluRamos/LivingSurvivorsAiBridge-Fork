import http.server
import json
import os
import tempfile
import threading
from email.parser import BytesParser
from email.policy import default as default_email_policy

import torch
from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor


MODEL_ID = "CohereLabs/cohere-transcribe-2.0-nano"
PORT = int(os.environ.get("COHERE_STT_PORT", "8001"))
REQUESTED_DEVICE = os.environ.get("COHERE_STT_DEVICE", "auto").strip().lower()
MODEL = None
PROCESSOR = None
ACTIVE_DEVICE = "cpu"
LOCK = threading.Lock()


def load_model():
    global MODEL, PROCESSOR, ACTIVE_DEVICE
    cuda_available = torch.cuda.is_available()
    cuda_devices = [torch.cuda.get_device_name(i) for i in range(torch.cuda.device_count())] if cuda_available else []
    if REQUESTED_DEVICE.startswith("cuda"):
        if not cuda_available:
            raise RuntimeError(f"GPU {REQUESTED_DEVICE} foi selecionada, mas PyTorch não tem CUDA disponível.")
        device = "cuda:0" if REQUESTED_DEVICE == "cuda" else REQUESTED_DEVICE
        device_index = int(device.split(":", 1)[1])
        if device_index >= torch.cuda.device_count():
            raise RuntimeError(f"GPU {device} não existe. GPUs CUDA disponíveis: {torch.cuda.device_count()}.")
    elif REQUESTED_DEVICE == "auto" and torch.cuda.is_available():
        device = "cuda:0"
    else:
        device = "cpu"
    print(f"[CohereSTT] torch={torch.__version__} cuda_available={cuda_available} devices={cuda_devices} selected_device={device}", flush=True)
    PROCESSOR = AutoProcessor.from_pretrained(MODEL_ID)
    dtype = torch.float16 if device.startswith("cuda") else torch.float32
    MODEL = AutoModelForSpeechSeq2Seq.from_pretrained(MODEL_ID, dtype=dtype).to(device).eval()
    ACTIVE_DEVICE = device
    print(f"[CohereSTT] Pronto! model={MODEL_ID} | device={ACTIVE_DEVICE}", flush=True)


def parse_request(content_type, body):
    header = f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode("latin-1")
    message = BytesParser(policy=default_email_policy).parsebytes(header + body)
    audio = b""
    language = None
    transcript_mode = "verbatim"
    for part in message.iter_parts():
        name = part.get_param("name", header="content-disposition")
        payload = part.get_payload(decode=True) or b""
        if name == "file":
            audio = payload
        elif name == "language":
            value = payload.decode("utf-8", errors="ignore").strip()
            language = None if value.lower() in ("", "auto") else value
        elif name == "transcript_mode":
            value = payload.decode("utf-8", errors="ignore").strip().lower()
            if value in ("clean", "verbatim"):
                transcript_mode = value
    return audio, language, transcript_mode


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, _format, *_args):
        return

    def send_json(self, status, payload):
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if self.path.split("?", 1)[0] == "/health":
            self.send_json(200, {"ok": MODEL is not None, "engine": "cohere-transcribe-2.0-nano-local", "model": MODEL_ID, "device": ACTIVE_DEVICE})
        else:
            self.send_json(404, {"ok": False, "error": "Not Found"})

    def do_POST(self):
        if self.path.split("?", 1)[0] not in ("/v1/audio/transcriptions", "/transcribe"):
            self.send_json(404, {"ok": False, "error": "Not Found"})
            return
        try:
            content_length = int(self.headers.get("Content-Length") or "0")
            if content_length <= 0 or content_length > 16 * 1024 * 1024:
                self.send_json(400, {"ok": False, "error": "Corpo vazio ou grande demais."})
                return
            audio_bytes, language, transcript_mode = parse_request(self.headers.get("Content-Type", ""), self.rfile.read(content_length))
            if len(audio_bytes) < 100:
                self.send_json(400, {"ok": False, "error": "Arquivo de áudio vazio ou inválido."})
                return
            with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as audio_file:
                audio_file.write(audio_bytes)
                audio_path = audio_file.name
            try:
                with LOCK, torch.inference_mode():
                    inputs = PROCESSOR.apply_transcription_request(audio_path, language=language, transcript_mode=transcript_mode)
                    inputs = inputs.to(MODEL.device, dtype=MODEL.dtype)
                    output = MODEL.generate(**inputs)
                    text = PROCESSOR.decode(output, skip_special_tokens=True, audio_chunk_index=inputs.get("audio_chunk_index"))[0]
                self.send_json(200, {"text": str(text or "").strip(), "language": language or "auto"})
            finally:
                try:
                    os.unlink(audio_path)
                except OSError:
                    pass
        except Exception as exc:
            self.send_json(500, {"ok": False, "error": str(exc)[:500]})


if __name__ == "__main__":
    load_model()
    print(f"[CohereSTT] Servidor local ouvindo em 127.0.0.1:{PORT}", flush=True)
    http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
