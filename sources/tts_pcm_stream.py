"""Framing for the local TTS servers' optional streaming response."""

import base64
import json


def send_pcm_stream(handler, chunks, headers):
    def send(event):
        handler.wfile.write(json.dumps(event).encode("utf-8") + b"\n")
        handler.wfile.flush()

    with chunks as audio:
        first = next(audio, None)
        if not first:
            raise ValueError("O motor não gerou áudio.")
        handler.send_response(200)
        handler.send_header("Content-Type", "application/x-ndjson")
        handler.send_header("Connection", "close")
        for name, value in headers.items():
            handler.send_header(name, value)
        handler.end_headers()
        handler.close_connection = True
        try:
            send({"type": "audio", "pcm": base64.b64encode(first).decode("ascii")})
            for pcm in audio:
                if pcm:
                    send({"type": "audio", "pcm": base64.b64encode(pcm).decode("ascii")})
            send({"type": "done"})
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            return
        except Exception as error:
            print(f"[TTS] Falha durante o stream: {error}", flush=True)
            try:
                send({"type": "error", "error": str(error)})
            except OSError:
                pass
