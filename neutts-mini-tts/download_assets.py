"""Baixa os arquivos do NeuTTS Mini 1 (repositorio protegido neuphonic/neutts-mini-1) para models/.

- Modelos .gguf (backbone + decoder + voice encoder), se ausentes.
- Dicionario japones (pasta japanese/, ~107 MB), necessario para o idioma "ja" e as vozes haruka/kenji.

Usa o token Hugging Face do ambiente (HF_TOKEN / HUGGINGFACE_HUB_TOKEN) ou do login `hf auth login`.
Codigos de saida: 0 = ok, 2 = token ausente/sem acesso ao repositorio, 1 = outro erro.
"""

import os
import sys
import traceback

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODELS_DIR = os.path.join(BASE_DIR, "models")
REPO = "neuphonic/neutts-mini-1"

GGUF_FILES = (
    "neutts-backbone-q8_0.gguf",
    "neutts-decoder-q8_0.gguf",
    "neutts-voice-encoder-q8_0.gguf",
)


def main() -> int:
    from huggingface_hub import get_token, snapshot_download
    from huggingface_hub.errors import HfHubHTTPError

    try:
        from neutts._hub import pinned
        revision = pinned(REPO)
    except Exception:
        revision = None

    os.makedirs(MODELS_DIR, exist_ok=True)
    patterns = [f for f in GGUF_FILES if not os.path.isfile(os.path.join(MODELS_DIR, f))]
    if not os.path.isfile(os.path.join(MODELS_DIR, "japanese", "sys.dic")):
        patterns.append("japanese/*")

    if not patterns:
        print("[NeuTTSMiniSetup] Todos os arquivos (gguf + dicionario japones) ja estao presentes.", flush=True)
        return 0

    token = os.environ.get("HF_TOKEN") or os.environ.get("HUGGINGFACE_HUB_TOKEN") or get_token()
    if not token:
        print(
            f"[NeuTTSMiniSetup] Faltam arquivos ({', '.join(patterns)}) e nenhum Token Hugging Face foi configurado. "
            f"Aceite os termos em https://huggingface.co/{REPO} e salve seu token (hf_...) no painel.",
            flush=True,
        )
        return 2

    print(f"[NeuTTSMiniSetup] Baixando de {REPO} ({revision or 'main'}): {', '.join(patterns)} ...", flush=True)
    try:
        snapshot_download(
            REPO,
            allow_patterns=patterns,
            revision=revision,
            local_dir=MODELS_DIR,
            token=token,
        )
    except HfHubHTTPError as error:
        status = getattr(getattr(error, "response", None), "status_code", None)
        if status in (401, 403):
            print(
                f"[NeuTTSMiniSetup] Acesso negado (HTTP {status}) a {REPO}. Confira se o token e valido e se voce "
                f"aceitou os termos em https://huggingface.co/{REPO} com a mesma conta.",
                flush=True,
            )
            return 2
        raise

    ok = os.path.isfile(os.path.join(MODELS_DIR, "japanese", "sys.dic"))
    print(f"[NeuTTSMiniSetup] Download concluido. Dicionario japones: {'OK' if ok else 'AUSENTE'}.", flush=True)
    return 0 if ok else 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:
        print(f"[NeuTTSMiniSetup] ERRO no download: {type(exc).__name__}: {exc}", flush=True)
        traceback.print_exc()
        sys.exit(1)
