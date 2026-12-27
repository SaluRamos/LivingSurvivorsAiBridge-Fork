/**
 * Living Survivors AI - chatterbox-setup.js
 * Verifica e instala automaticamente o ambiente Python + chatterbox-tts
 * (ChatterboxTurboTTS) caso ainda nao esteja disponivel localmente.
 */

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const ROOT_DIR = path.join(__dirname, "..");
const CB_DIR = path.join(ROOT_DIR, "chatterbox-tts");
const VENV_DIR = path.join(CB_DIR, ".venv");
const PY_EXE = path.join(VENV_DIR, "Scripts", "python.exe");
const PIP_EXE = path.join(VENV_DIR, "Scripts", "pip.exe");
const SERVER_SCRIPT = path.join(CB_DIR, "chatterbox_server.py");

const TORCH_CUDA_INDEX = "https://download.pytorch.org/whl/cu128";

function runCmd(bin, args, cwd, onLine = null) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let errOut = "";
    const handleChunk = (d, isErr) => {
      const txt = String(d || "");
      if (isErr) errOut += txt;
      if (typeof onLine === "function") {
        for (const line of txt.split(/\r?\n/)) {
          const t = line.trim();
          if (t) onLine(t);
        }
      }
    };
    child.stdout.on("data", d => handleChunk(d, false));
    child.stderr.on("data", d => handleChunk(d, true));
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${bin} ${args.join(" ")} falhou (code ${code}): ${errOut.slice(0, 320)}`));
    });
  });
}

async function hasNvidiaGpu() {
  try {
    await runCmd("nvidia-smi", ["--query-gpu=name", "--format=csv,noheader"], CB_DIR);
    return true;
  } catch (e) {
    return false;
  }
}

async function hasTorchCuda() {
  try {
    await runCmd(PY_EXE, ["-c", "import sys, torch; sys.exit(0 if torch.cuda.is_available() else 1)"], CB_DIR);
    return true;
  } catch (e) {
    return false;
  }
}

async function findSystemPython() {
  for (const cand of [["py", ["-3.11", "--version"]], ["py", ["-3", "--version"]], ["python", ["--version"]], ["python3", ["--version"]]]) {
    try {
      await runCmd(cand[0], cand[1], CB_DIR);
      return cand[0] === "py" ? ["py", [cand[1][0]]] : [cand[0], []];
    } catch (e) {}
  }
  return null;
}

async function ensureChatterboxInstalled(onLog = null) {
  const log = (msg) => {
    if (typeof onLog === "function") onLog("VOZ", msg);
    else console.log(msg);
  };

  if (!fs.existsSync(CB_DIR)) fs.mkdirSync(CB_DIR, { recursive: true });
  if (!fs.existsSync(SERVER_SCRIPT)) {
    log("[ChatterboxSetup] chatterbox_server.py nao encontrado.");
    return false;
  }

  if (!fs.existsSync(PY_EXE)) {
    const sysPy = await findSystemPython();
    if (!sysPy) {
      log("[ChatterboxSetup] Python 3 nao encontrado no sistema.");
      return false;
    }
    log("[ChatterboxSetup] Criando ambiente Python (.venv) para o Chatterbox Turbo...");
    await runCmd(sysPy[0], [...sysPy[1], "-m", "venv", VENV_DIR], CB_DIR);
    log("[ChatterboxSetup] Atualizando pip...");
    await runCmd(PY_EXE, ["-m", "pip", "install", "--upgrade", "pip"], CB_DIR);
  }

  // Verifica se chatterbox ja esta instalado no .venv
  try {
    await runCmd(PY_EXE, ["-c", "import torch, torchaudio; from chatterbox.tts_turbo import ChatterboxTurboTTS"], CB_DIR);
  } catch (e) {
    log("[ChatterboxSetup] Instalando chatterbox-tts (pode levar alguns minutos na primeira vez)...");
    await runCmd(PY_EXE, ["-m", "pip", "install", "chatterbox-tts", "numpy"], CB_DIR, (l) => {
      if (/^(Collecting|Downloading|Installing|Successfully)/i.test(l)) log(`[ChatterboxSetup] ${l.slice(0, 180)}`);
    });
    log("[ChatterboxSetup] Instalacao concluida! Os pesos serao baixados automaticamente pelo HuggingFace ao iniciar.");
  }

  // Se houver GPU NVIDIA e o PyTorch estiver apenas em CPU, instala automaticamente o wheel CUDA (cu128)
  const nvidiaAvailable = await hasNvidiaGpu();
  if (nvidiaAvailable) {
    const cudaReady = await hasTorchCuda();
    if (!cudaReady) {
      log("[ChatterboxSetup] GPU NVIDIA detectada, mas PyTorch está em modo CPU! Instalando automaticamente wheel CUDA (cu128)...");
      await runCmd(
        PY_EXE,
        ["-m", "pip", "install", "--force-reinstall", "--no-deps", "torch", "torchaudio", "--index-url", TORCH_CUDA_INDEX],
        CB_DIR,
        (l) => {
          if (/^(Collecting|Downloading|Installing|Successfully|Attempting)/i.test(l)) {
            log(`[ChatterboxSetup] ${l.slice(0, 180)}`);
          }
        }
      );
      const cudaAfter = await hasTorchCuda();
      if (cudaAfter) {
        log("[ChatterboxSetup] PyTorch CUDA (cu128) instalado e ativado com sucesso!");
      } else {
        log("[ChatterboxSetup] Aviso: CUDA ainda não disponível após instalação; o Chatterbox usará CPU.");
      }
    }
  }

  return fs.existsSync(PY_EXE) && fs.existsSync(SERVER_SCRIPT);
}

module.exports = {
  ensureChatterboxInstalled,
  PY_EXE,
  SERVER_SCRIPT
};
