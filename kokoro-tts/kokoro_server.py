import ctypes
import ctypes.wintypes as w
import http.server
import json
import os
import re
import threading
import numpy as np
import onnxruntime as ort
from kokoro_onnx import Kokoro

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_PATH = os.path.join(BASE_DIR, "models", "kokoro-v1.0.onnx")
VOICES_PATH = os.path.join(BASE_DIR, "models", "voices-v1.0.bin")
PORT = int(os.environ.get("KOKORO_PORT", "8880"))
INITIAL_DEVICE = os.environ.get("KOKORO_DEVICE", "cpu").strip().lower() or "cpu"

KOKORO_LOCK = threading.Lock()
ACTIVE_DEVICE = "cpu"
kokoro = None
AVAILABLE_VOICES = set()


def enum_dml_devices():
    devices = [{"id": "cpu", "label": "CPU (Processador — Padrão)"}]
    if "DmlExecutionProvider" not in ort.get_available_providers():
        return devices
    if os.name != "nt":
        devices.append({"id": "dml:0", "label": "DirectML GPU 0"})
        return devices
    try:
        dxgi = ctypes.windll.dxgi

        class GUID(ctypes.Structure):
            _fields_ = [
                ("Data1", w.DWORD),
                ("Data2", w.WORD),
                ("Data3", w.WORD),
                ("Data4", ctypes.c_ubyte * 8),
            ]

        class DXGI_ADAPTER_DESC1(ctypes.Structure):
            _fields_ = [
                ("Description", ctypes.c_wchar * 128),
                ("VendorId", w.UINT),
                ("DeviceId", w.UINT),
                ("SubSysId", w.UINT),
                ("Revision", w.UINT),
                ("DedicatedVideoMemory", ctypes.c_size_t),
                ("DedicatedSystemMemory", ctypes.c_size_t),
                ("SharedSystemMemory", ctypes.c_size_t),
                ("AdapterLuid", ctypes.c_uint64),
                ("Flags", w.UINT),
            ]

        iid = GUID(
            0x770AAE78,
            0xF26F,
            0x4DBA,
            (ctypes.c_ubyte * 8)(0xA8, 0x29, 0x25, 0x3C, 0x83, 0xD1, 0xB3, 0x87),
        )
        factory = ctypes.c_void_p()
        if dxgi.CreateDXGIFactory1(ctypes.byref(iid), ctypes.byref(factory)) == 0:
            vtbl = ctypes.cast(
                ctypes.cast(factory, ctypes.POINTER(ctypes.c_void_p))[0],
                ctypes.POINTER(ctypes.c_void_p),
            )
            enum_adapters1 = ctypes.WINFUNCTYPE(
                ctypes.c_long, ctypes.c_void_p, w.UINT, ctypes.POINTER(ctypes.c_void_p)
            )(vtbl[12])
            i = 0
            while True:
                adp = ctypes.c_void_p()
                if enum_adapters1(factory, i, ctypes.byref(adp)) != 0:
                    break
                avtbl = ctypes.cast(
                    ctypes.cast(adp, ctypes.POINTER(ctypes.c_void_p))[0],
                    ctypes.POINTER(ctypes.c_void_p),
                )
                get_desc1 = ctypes.WINFUNCTYPE(
                    ctypes.c_long, ctypes.c_void_p, ctypes.POINTER(DXGI_ADAPTER_DESC1)
                )(avtbl[10])
                desc = DXGI_ADAPTER_DESC1()
                if get_desc1(adp, ctypes.byref(desc)) == 0 and (desc.Flags & 2) == 0:
                    vram_mb = int(desc.DedicatedVideoMemory // (1024 * 1024))
                    devices.append({
                        "id": f"dml:{i}",
                        "label": f"GPU {i}: {desc.Description.strip()} ({vram_mb} MB)"
                    })
                i += 1
    except Exception:
        devices.append({"id": "dml:0", "label": "DirectML GPU 0"})
    return devices


def load_kokoro_on_device(device_spec: str) -> str:
    global kokoro, AVAILABLE_VOICES, ACTIVE_DEVICE
    spec = (device_spec or "cpu").strip().lower()
    has_dml = "DmlExecutionProvider" in ort.get_available_providers()
    providers = ["CPUExecutionProvider"]
    used = "cpu"
    if spec.startswith("dml:") and has_dml:
        try:
            dev_id = int(spec.split(":", 1)[1])
            providers = [("DmlExecutionProvider", {"device_id": dev_id}), "CPUExecutionProvider"]
            used = f"dml:{dev_id}"
        except Exception:
            providers = ["CPUExecutionProvider"]
            used = "cpu"

    print(f"[KokoroTTS] Loading {MODEL_PATH} on [{used}]...", flush=True)
    sess = ort.InferenceSession(MODEL_PATH, providers=providers)
    new_kokoro = Kokoro.from_session(sess, VOICES_PATH)
    voices = set(new_kokoro.get_voices()) if hasattr(new_kokoro, "get_voices") else set()
    with KOKORO_LOCK:
        kokoro = new_kokoro
        AVAILABLE_VOICES = voices
        ACTIVE_DEVICE = used
    print(f"[KokoroTTS] Ready on 127.0.0.1:{PORT} [{used}] ({len(AVAILABLE_VOICES)} voices)", flush=True)
    return used


load_kokoro_on_device(INITIAL_DEVICE)


def synthesize_with_pauses(text: str, voice: str, speed: float, lang: str):
    tag_re = re.compile(r"\[(stop|pausa|pause)(?:\s+([0-9]+(?:\.[0-9]+)?)s?)?\]", re.IGNORECASE)
    parts = []
    pos = 0
    for m in tag_re.finditer(text):
        seg = text[pos:m.start()].strip()
        if seg:
            parts.append(("text", seg))
        sec = float(m.group(2)) if m.group(2) else 0.6
        sec = max(0.1, min(3.0, sec))
        parts.append(("pause", sec))
        pos = m.end()
    tail = text[pos:].strip()
    if tail:
        parts.append(("text", tail))
    if not parts:
        return np.zeros(0, dtype=np.float32)

    chunks = []
    for kind, val in parts:
        if kind == "pause":
            chunks.append(np.zeros(int(24000 * val), dtype=np.float32))
            continue
        samples, sr = kokoro.create(val, voice=voice, speed=speed, lang=lang)
        arr = np.asarray(samples, dtype=np.float32)
        if sr != 24000 and len(arr) > 0:
            new_len = max(1, int(round(len(arr) * (24000.0 / float(sr)))))
            x_old = np.linspace(0.0, 1.0, len(arr), endpoint=False)
            x_new = np.linspace(0.0, 1.0, new_len, endpoint=False)
            arr = np.interp(x_new, x_old, arr).astype(np.float32)
        chunks.append(arr)
    return np.concatenate(chunks) if chunks else np.zeros(0, dtype=np.float32)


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
            self.wfile.write(json.dumps({
                "ok": True,
                "voices": len(AVAILABLE_VOICES),
                "device": ACTIVE_DEVICE,
            }).encode("utf-8"))
            return
        if self.path == "/voices":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"voices": sorted(list(AVAILABLE_VOICES))}).encode("utf-8"))
            return
        if self.path == "/devices":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({
                "ok": True,
                "activeDevice": ACTIVE_DEVICE,
                "hasDirectML": "DmlExecutionProvider" in ort.get_available_providers(),
                "devices": enum_dml_devices(),
            }).encode("utf-8"))
            return
        self.send_response(404)
        self.end_headers()

    def do_POST(self):
        global kokoro, ACTIVE_DEVICE
        if self.path == "/device":
            try:
                length = int(self.headers.get("Content-Length", "0"))
                data = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
                used = load_kokoro_on_device(str(data.get("device", "cpu")))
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
            data = json.loads(raw.decode("utf-8"))
            text = str(data.get("text", "")).strip()
            if not text:
                self.send_response(400)
                self.end_headers()
                return

            voice = pick_voice(str(data.get("voice", "pf_dora")))
            lang = str(data.get("lang", "pt-br"))
            speed = float(data.get("speed", 1.0))

            with KOKORO_LOCK:
                try:
                    arr = synthesize_with_pauses(text, voice, speed, lang)
                except Exception as gpu_err:
                    if ACTIVE_DEVICE != "cpu":
                        print(f"[KokoroTTS] {ACTIVE_DEVICE} falhou ({gpu_err}); usando CPU fallback.", flush=True)
                        sess_cpu = ort.InferenceSession(MODEL_PATH, providers=["CPUExecutionProvider"])
                        kokoro = Kokoro.from_session(sess_cpu, VOICES_PATH)
                        ACTIVE_DEVICE = "cpu"
                        arr = synthesize_with_pauses(text, voice, speed, lang)
                    else:
                        raise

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
