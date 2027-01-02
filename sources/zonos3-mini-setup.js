const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const ENGINE_DIR = path.join(__dirname, "..", "zonos3-mini-tts");
const VENV_DIR = path.join(ENGINE_DIR, ".venv");
const PY_EXE = path.join(VENV_DIR, "Scripts", "python.exe");
const SERVER_SCRIPT = path.join(ENGINE_DIR, "zonos3_mini_server.py");
const SETUP_REVISION = "zonos3-mini-v1";
const TORCH_CUDA_INDEX = "https://download.pytorch.org/whl/cu128";

function run(bin, args, logProgress) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd: ENGINE_DIR, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    child.stdout.on("data", chunk => {
      if (logProgress) {
        for (const line of chunk.toString().split(/\r?\n/)) {
          if (/^(Collecting|Downloading|Installing|Successfully|Cloning)/.test(line)) logProgress(line);
        }
      }
    });
    child.stderr.on("data", chunk => { stderr = (stderr + chunk).slice(-6000); });
    child.on("error", reject);
    child.on("close", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${bin} encerrou com code=${code}, signal=${signal || "none"}: ${stderr.trim()}`));
    });
  });
}

async function succeeds(bin, args) {
  try { await run(bin, args); return true; } catch { return false; }
}

async function ensureZonos3MiniInstalled(onLog = (_, message) => console.log(message)) {
  const log = message => onLog("VOZ", `[ZONOS3MiniSetup] ${message}`);
  if (!fs.existsSync(PY_EXE)) {
    const python = await succeeds("py", ["-3.14", "--version"]) ? ["py", "-3.14"] : ["python"];
    log("Criando o ambiente Python isolado.");
    await run(python[0], [...python.slice(1), "-m", "venv", VENV_DIR]);
  }
  const marker = path.join(VENV_DIR, ".source-revision");
  const current = fs.existsSync(marker) && fs.readFileSync(marker, "utf8").trim() === SETUP_REVISION;
  const nvidia = await succeeds("nvidia-smi", ["--query-gpu=name", "--format=csv,noheader"]);
  const cuda = nvidia && await succeeds(PY_EXE, ["-c", "import sys, torch; sys.exit(not torch.cuda.is_available())"]);

  if (nvidia && !cuda) {
    log("NVIDIA detectada. Instalando PyTorch e TorchAudio CUDA 12.8.");
    await run(PY_EXE, ["-m", "pip", "install", "torch==2.11.0", "torchaudio==2.11.0",
      "--index-url", TORCH_CUDA_INDEX, "--upgrade"], log);
    if (!await succeeds(PY_EXE, ["-c", "import sys, torch; sys.exit(not torch.cuda.is_available())"])) {
      throw new Error("PyTorch CUDA 12.8 foi instalado, mas a GPU não está acessível.");
    }
  } else if (!nvidia && !await succeeds(PY_EXE, ["-c", "import torch, torchaudio"])) {
    log("Instalando PyTorch e TorchAudio (CPU).");
    await run(PY_EXE, ["-m", "pip", "install", "torch==2.11.0", "torchaudio==2.11.0", "--upgrade"], log);
  }

  if (!current) {
    log("Instalando dependências do Zyphra ZONOS3-Mini (transformers, zyphra-textnorm, accelerate, safetensors, soundfile).");
    await run(PY_EXE, [
      "-m", "pip", "install", "--upgrade",
      "git+https://github.com/huggingface/transformers",
      "accelerate",
      "safetensors",
      "huggingface_hub",
      "zyphra-textnorm",
      "soundfile",
      "numpy"
    ], log);
    await run(PY_EXE, [
      "-c",
      "from transformers import AutoProcessor, Zonos3MiniForConditionalGeneration; import zyphra_textnorm, safetensors, soundfile"
    ]);
    if (nvidia && !await succeeds(PY_EXE, ["-c", "import sys, torch; sys.exit(not torch.cuda.is_available())"])) {
      throw new Error("As dependências deixaram CUDA indisponível. Use Python 3.14 para provisionar o ambiente CUDA 12.8.");
    }
    fs.writeFileSync(marker, SETUP_REVISION, "utf8");
  }
  return fs.existsSync(SERVER_SCRIPT);
}

module.exports = { ensureZonos3MiniInstalled, ENGINE_DIR, PY_EXE, SERVER_SCRIPT };
