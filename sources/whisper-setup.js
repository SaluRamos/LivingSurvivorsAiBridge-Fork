/**
 * Living Survivors AI - whisper-setup.js
 * Verifica e instala automaticamente o ambiente Python isolado + faster-whisper (STT local)
 * em whisper-stt/.venv, incluindo DLLs CUDA (cuBLAS/cuDNN) quando detectar GPU NVIDIA.
 */

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const ROOT_DIR = path.join(__dirname, "..");
const WHISPER_DIR = path.join(ROOT_DIR, "whisper-stt");
const VENV_DIR = path.join(WHISPER_DIR, ".venv");
const PY_EXE = path.join(VENV_DIR, "Scripts", "python.exe");
const SERVER_SCRIPT = path.join(WHISPER_DIR, "whisper_server.py");
const LOCK_FILE = path.join(WHISPER_DIR, ".setup.lock");

function isPidAlive(pid) {
  if (!Number.isFinite(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e && e.code === "EPERM";
  }
}

async function acquireSetupLock(timeoutMs = 180000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      fs.writeFileSync(LOCK_FILE, JSON.stringify({ pid: process.pid, startedAt: Date.now() }), { flag: "wx" });
      return true;
    } catch (err) {
      if (!err || err.code !== "EEXIST") throw err;
      let stale = false;
      try {
        const info = JSON.parse(fs.readFileSync(LOCK_FILE, "utf8"));
        const ageMs = Date.now() - Number(info?.startedAt || 0);
        if (!isPidAlive(Number(info?.pid)) || ageMs > 10 * 60 * 1000) stale = true;
      } catch (e) {
        stale = true;
      }
      if (stale) {
        try { fs.unlinkSync(LOCK_FILE); } catch (e) {}
        continue;
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  throw new Error("Timeout aguardando outro processo concluir a instalação do Whisper STT.");
}

function releaseSetupLock() {
  try {
    if (fs.existsSync(LOCK_FILE)) fs.unlinkSync(LOCK_FILE);
  } catch (e) {}
}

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
    child.stdout.on("data", (d) => handleChunk(d, false));
    child.stderr.on("data", (d) => handleChunk(d, true));
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${bin} ${args.join(" ")} falhou (code ${code}): ${errOut.slice(0, 420)}`));
    });
  });
}

async function hasNvidiaGpu() {
  try {
    await runCmd("nvidia-smi", ["--query-gpu=name", "--format=csv,noheader"], WHISPER_DIR);
    return true;
  } catch (e) {
    return false;
  }
}

async function hasNvidiaCudaLibs() {
  try {
    const checkCode = [
      "import os, site, sys",
      "roots = [sys.prefix] + site.getsitepackages()",
      "has_cublas = any(os.path.isdir(os.path.join(r, 'nvidia', 'cublas', 'bin')) or os.path.isdir(os.path.join(r, 'Lib', 'site-packages', 'nvidia', 'cublas', 'bin')) for r in roots if r)",
      "has_cudnn = any(os.path.isdir(os.path.join(r, 'nvidia', 'cudnn', 'bin')) or os.path.isdir(os.path.join(r, 'Lib', 'site-packages', 'nvidia', 'cudnn', 'bin')) for r in roots if r)",
      "sys.exit(0 if (has_cublas and has_cudnn) else 1)"
    ].join("; ");
    await runCmd(PY_EXE, ["-c", checkCode], WHISPER_DIR);
    return true;
  } catch (e) {
    return false;
  }
}

async function findSystemPython() {
  for (const cand of [
    ["py", ["-3.12", "--version"]],
    ["py", ["-3.13", "--version"]],
    ["py", ["-3", "--version"]],
    ["python", ["--version"]],
    ["python3", ["--version"]]
  ]) {
    try {
      await runCmd(cand[0], cand[1], WHISPER_DIR);
      return cand[0] === "py" ? ["py", [cand[1][0]]] : [cand[0], []];
    } catch (e) {}
  }
  return null;
}

async function ensureWhisperInstalled(onLog = null) {
  const log = (msg) => {
    if (typeof onLog === "function") onLog("VOZ", msg);
    else console.log(msg);
  };

  if (!fs.existsSync(WHISPER_DIR)) fs.mkdirSync(WHISPER_DIR, { recursive: true });
  if (!fs.existsSync(SERVER_SCRIPT)) {
    log("[WhisperSetup] whisper_server.py não encontrado.");
    return false;
  }

  await acquireSetupLock();
  try {
    if (!fs.existsSync(PY_EXE)) {
      const sysPy = await findSystemPython();
      if (!sysPy) {
        log("[WhisperSetup] Python 3 não encontrado no sistema.");
        return false;
      }
      log("[WhisperSetup] Criando ambiente Python isolado (.venv) para o Whisper STT local...");
      await runCmd(sysPy[0], [...sysPy[1], "-m", "venv", VENV_DIR], WHISPER_DIR);
      log("[WhisperSetup] Atualizando pip...");
      await runCmd(PY_EXE, ["-m", "pip", "install", "--upgrade", "pip"], WHISPER_DIR);
    }

    try {
      await runCmd(PY_EXE, ["-c", "import ctranslate2, faster_whisper"], WHISPER_DIR);
    } catch (e) {
      log("[WhisperSetup] Instalando faster-whisper (primeira vez)...");
      await runCmd(PY_EXE, ["-m", "pip", "install", "-U", "faster-whisper"], WHISPER_DIR, (l) => {
        if (/^(Collecting|Downloading|Installing|Successfully|Attempting)/i.test(l)) {
          log(`[WhisperSetup] ${l.slice(0, 180)}`);
        }
      });
    }

    const nvidiaAvailable = await hasNvidiaGpu();
    if (nvidiaAvailable && !(await hasNvidiaCudaLibs())) {
      log("[WhisperSetup] GPU NVIDIA detectada! Instalando bibliotecas CUDA (cuBLAS/cuDNN) para o Whisper STT...");
      try {
        await runCmd(
          PY_EXE,
          ["-m", "pip", "install", "-U", "nvidia-cublas-cu12", "nvidia-cudnn-cu12"],
          WHISPER_DIR,
          (l) => {
            if (/^(Collecting|Downloading|Installing|Successfully|Attempting)/i.test(l)) {
              log(`[WhisperSetup] ${l.slice(0, 180)}`);
            }
          }
        );
        log("[WhisperSetup] Bibliotecas CUDA instaladas com sucesso!");
      } catch (cudaErr) {
        log(`[WhisperSetup] Aviso: não foi possível instalar bibliotecas CUDA (${cudaErr.message.slice(0, 240)}); o Whisper usará CPU.`);
      }
    }

    return fs.existsSync(PY_EXE) && fs.existsSync(SERVER_SCRIPT);
  } finally {
    releaseSetupLock();
  }
}

module.exports = {
  ensureWhisperInstalled,
  WHISPER_DIR,
  PY_EXE,
  SERVER_SCRIPT
};
