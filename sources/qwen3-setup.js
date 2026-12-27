/**
 * Living Survivors AI - qwen3-setup.js
 * Verifica e instala automaticamente o ambiente Python + qwen-tts (Qwen3-TTS-12Hz-0.6B-Base)
 * e instala automaticamente o wheel PyTorch CUDA (cu128) se detectar GPU NVIDIA sem CUDA.
 */

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const ROOT_DIR = path.join(__dirname, "..");
const Q3_DIR = path.join(ROOT_DIR, "qwen3-tts");
const VENV_DIR = path.join(Q3_DIR, ".venv");
const PY_EXE = path.join(VENV_DIR, "Scripts", "python.exe");
const PIP_EXE = path.join(VENV_DIR, "Scripts", "pip.exe");
const SERVER_SCRIPT = path.join(Q3_DIR, "qwen3_server.py");
const TORCH_CUDA_INDEX = "https://download.pytorch.org/whl/cu128";
const FLASH_ATTN_GH_API = "https://api.github.com/repos/mjun0812/flash-attention-prebuild-wheels/releases?per_page=10";
const FLASH_ATTN_HF_API = "https://huggingface.co/api/models/lldacing/flash-attention-windows-wheel/tree/main";
const FLASH_ATTN_HF_RESOLVE = "https://huggingface.co/lldacing/flash-attention-windows-wheel/resolve/main";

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
    await runCmd("nvidia-smi", ["--query-gpu=name", "--format=csv,noheader"], Q3_DIR);
    return true;
  } catch (e) {
    return false;
  }
}

async function hasTorchCuda() {
  try {
    await runCmd(PY_EXE, ["-c", "import sys, torch; sys.exit(0 if torch.cuda.is_available() else 1)"], Q3_DIR);
    return true;
  } catch (e) {
    return false;
  }
}

async function hasFlashAttn() {
  try {
    await runCmd(PY_EXE, ["-c", "import flash_attn"], Q3_DIR);
    return true;
  } catch (e) {
    return false;
  }
}

function getPythonTorchEnv() {
  return new Promise((resolve) => {
    const code = "import json, sys, platform, torch; print(json.dumps({'py': f'cp{sys.version_info.major}{sys.version_info.minor}', 'torch': '.'.join(torch.__version__.split('+')[0].split('.')[:2]), 'cuda': (torch.version.cuda or '').replace('.', ''), 'arch': platform.machine().lower()}))";
    const child = spawn(PY_EXE, ["-c", code], { cwd: Q3_DIR, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    child.stdout.on("data", d => { out += String(d || ""); });
    child.on("error", () => resolve(null));
    child.on("exit", (c) => {
      if (c !== 0) return resolve(null);
      try { resolve(JSON.parse(out.trim())); } catch { resolve(null); }
    });
  });
}

function wheelMatchesEnv(filename, env) {
  if (!filename || !filename.endsWith(".whl")) return false;
  const lower = filename.toLowerCase();
  if (!lower.includes("flash_attn-")) return false;
  if (!lower.includes("win_amd64")) return false;
  const pyTag = `${env.py}-${env.py}`;
  if (!lower.includes(pyTag)) return false;
  const cuTag = `cu${env.cuda}`;
  const torchTag = `torch${env.torch}`;
  return lower.includes(cuTag) && lower.includes(torchTag);
}

async function findPrebuiltFlashAttnWheel(env) {
  if (!env || !env.py || !env.torch || !env.cuda) return null;

  // 1. GitHub Releases: mjun0812/flash-attention-prebuild-wheels
  try {
    const res = await fetch(FLASH_ATTN_GH_API, {
      headers: { "User-Agent": "LivingSurvivorsAI-Bridge", "Accept": "application/vnd.github+json" },
      signal: AbortSignal.timeout(10000)
    });
    if (res.ok) {
      const releases = await res.json();
      if (Array.isArray(releases)) {
        for (const rel of releases) {
          for (const asset of (rel.assets || [])) {
            if (wheelMatchesEnv(asset.name, env) && asset.browser_download_url) {
              return { name: asset.name, url: asset.browser_download_url, source: "github" };
            }
          }
        }
      }
    }
  } catch (e) {}

  // 2. Hugging Face: lldacing/flash-attention-windows-wheel
  try {
    const res = await fetch(FLASH_ATTN_HF_API, {
      headers: { "User-Agent": "LivingSurvivorsAI-Bridge" },
      signal: AbortSignal.timeout(10000)
    });
    if (res.ok) {
      const files = await res.json();
      if (Array.isArray(files)) {
        const matches = files
          .map(f => String(f.path || ""))
          .filter(p => wheelMatchesEnv(path.basename(p), env))
          .sort()
          .reverse();
        if (matches.length > 0) {
          const fname = matches[0];
          return {
            name: path.basename(fname),
            url: `${FLASH_ATTN_HF_RESOLVE}/${fname.split("/").map(encodeURIComponent).join("/")}`,
            source: "huggingface"
          };
        }
      }
    }
  } catch (e) {}

  return null;
}

async function ensureFlashAttnInstalled(log) {
  const cudaReady = await hasTorchCuda();
  if (!cudaReady) return false;
  if (await hasFlashAttn()) return true;

  const isWin = process.platform === "win32";
  if (isWin) {
    const env = await getPythonTorchEnv();
    if (!env) {
      log("[Qwen3Setup] Nao foi possivel detectar versao de Python/PyTorch/CUDA para buscar flash-attn.");
      return false;
    }
    log(`[Qwen3Setup] Buscando wheel pre-compilado do flash-attn (${env.py}, torch ${env.torch}, cu${env.cuda}, win_amd64)...`);
    const wheel = await findPrebuiltFlashAttnWheel(env);
    if (!wheel) {
      log(`[Qwen3Setup] Nenhum wheel pre-compilado do flash-attn encontrado para (${env.py} + torch ${env.torch} + cu${env.cuda} + win_amd64). O Qwen3-TTS continuara usando PyTorch SDPA nativo na GPU.`);
      return false;
    }
    log(`[Qwen3Setup] Baixando e instalando flash-attn (${wheel.name})...`);
    try {
      await runCmd(
        PY_EXE,
        ["-m", "pip", "install", "--no-deps", "--no-build-isolation", wheel.url],
        Q3_DIR,
        (l) => {
          if (/^(Collecting|Downloading|Installing|Successfully|Attempting)/i.test(l)) {
            log(`[Qwen3Setup] ${l.slice(0, 180)}`);
          }
        }
      );
      if (await hasFlashAttn()) {
        log("[Qwen3Setup] flash-attn instalado e ativado com sucesso!");
        return true;
      }
      log("[Qwen3Setup] Aviso: flash-attn foi baixado, mas falhou ao importar; usando PyTorch SDPA.");
      return false;
    } catch (err) {
      log(`[Qwen3Setup] Aviso: falha ao instalar flash-attn (${err.message.slice(0, 220)}); usando PyTorch SDPA.`);
      return false;
    }
  }

  // Linux: tenta apenas wheel binario para nao travar compilando do zero
  log("[Qwen3Setup] Tentando instalar flash-attn pre-compilado...");
  try {
    await runCmd(
      PY_EXE,
      ["-m", "pip", "install", "--only-binary=:all:", "--no-build-isolation", "flash-attn"],
      Q3_DIR,
      (l) => {
        if (/^(Collecting|Downloading|Installing|Successfully)/i.test(l)) {
          log(`[Qwen3Setup] ${l.slice(0, 180)}`);
        }
      }
    );
    return await hasFlashAttn();
  } catch (err) {
    log(`[Qwen3Setup] Aviso: flash-attn binario indisponivel (${err.message.slice(0, 180)}); usando PyTorch SDPA.`);
    return false;
  }
}

async function findSystemPython() {
  for (const cand of [["py", ["-3.12", "--version"]], ["py", ["-3.11", "--version"]], ["py", ["-3", "--version"]], ["python", ["--version"]], ["python3", ["--version"]]]) {
    try {
      await runCmd(cand[0], cand[1], Q3_DIR);
      return cand[0] === "py" ? ["py", [cand[1][0]]] : [cand[0], []];
    } catch (e) {}
  }
  return null;
}

async function ensureQwen3Installed(onLog = null) {
  const log = (msg) => {
    if (typeof onLog === "function") onLog("VOZ", msg);
    else console.log(msg);
  };

  if (!fs.existsSync(Q3_DIR)) fs.mkdirSync(Q3_DIR, { recursive: true });
  if (!fs.existsSync(SERVER_SCRIPT)) {
    log("[Qwen3Setup] qwen3_server.py nao encontrado.");
    return false;
  }

  if (!fs.existsSync(PY_EXE)) {
    const sysPy = await findSystemPython();
    if (!sysPy) {
      log("[Qwen3Setup] Python 3 nao encontrado no sistema.");
      return false;
    }
    log("[Qwen3Setup] Criando ambiente Python (.venv) para o Qwen3-TTS 0.6B...");
    await runCmd(sysPy[0], [...sysPy[1], "-m", "venv", VENV_DIR], Q3_DIR);
    log("[Qwen3Setup] Atualizando pip...");
    await runCmd(PY_EXE, ["-m", "pip", "install", "--upgrade", "pip"], Q3_DIR);
  }

  // Se houver GPU NVIDIA e o PyTorch ainda nao tiver CUDA, instala o wheel CUDA (cu128) antes
  const nvidiaAvailable = await hasNvidiaGpu();
  if (nvidiaAvailable) {
    const cudaReady = await hasTorchCuda();
    if (!cudaReady) {
      log("[Qwen3Setup] GPU NVIDIA detectada! Instalando PyTorch CUDA (cu128) para o Qwen3-TTS 0.6B...");
      await runCmd(
        PY_EXE,
        ["-m", "pip", "install", "--force-reinstall", "torch", "torchaudio", "--index-url", TORCH_CUDA_INDEX],
        Q3_DIR,
        (l) => {
          if (/^(Collecting|Downloading|Installing|Successfully|Attempting)/i.test(l)) {
            log(`[Qwen3Setup] ${l.slice(0, 180)}`);
          }
        }
      );
      const cudaAfter = await hasTorchCuda();
      log(cudaAfter
        ? "[Qwen3Setup] PyTorch CUDA (cu128) instalado e ativado com sucesso!"
        : "[Qwen3Setup] Aviso: CUDA nao disponivel apos instalacao; o Qwen3-TTS usara CPU.");
    }
  }

  // Verifica se qwen-tts ja esta instalado no .venv
  try {
    await runCmd(PY_EXE, ["-c", "import torch, soundfile; from qwen_tts import Qwen3TTSModel"], Q3_DIR);
  } catch (e) {
    log("[Qwen3Setup] Instalando qwen-tts e dependencias (primeira vez)...");
    await runCmd(PY_EXE, ["-m", "pip", "install", "-U", "qwen-tts", "soundfile", "numpy"], Q3_DIR, (l) => {
      if (/^(Collecting|Downloading|Installing|Successfully)/i.test(l)) {
        log(`[Qwen3Setup] ${l.slice(0, 180)}`);
      }
    });
    log("[Qwen3Setup] Instalacao concluida! Os pesos Qwen3-TTS-12Hz-0.6B-Base serao baixados automaticamente ao iniciar.");
  }

  // Tenta instalar flash-attn automaticamente (apenas wheel pre-compilado) quando CUDA estiver ativo
  await ensureFlashAttnInstalled(log);

  return fs.existsSync(PY_EXE) && fs.existsSync(SERVER_SCRIPT);
}

module.exports = {
  ensureQwen3Installed,
  PY_EXE,
  SERVER_SCRIPT
};
