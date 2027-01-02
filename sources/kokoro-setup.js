/**
 * Living Survivors AI - kokoro-setup.js
 * Verifica e baixa automaticamente o ambiente Python + modelos do Kokoro-82M
 * caso nao estejam presentes localmente.
 */

const fs = require("fs");
const path = require("path");
const { execFile, spawn } = require("child_process");
const { promisify } = require("node:util");

const ROOT_DIR = path.join(__dirname, "..");
const KOKORO_DIR = path.join(ROOT_DIR, "kokoro-tts");
const MODELS_DIR = path.join(KOKORO_DIR, "models");
const VENV_DIR = path.join(KOKORO_DIR, ".venv");
const PY_EXE = path.join(VENV_DIR, "Scripts", "python.exe");
const PIP_EXE = path.join(VENV_DIR, "Scripts", "pip.exe");
const CUDA_DIR = path.join(VENV_DIR, "onnx-cuda");
const CUDA_PACKAGE = "onnxruntime-gpu[cuda,cudnn]==1.26.0";
const execFileAsync = promisify(execFile);
let cudaSetup;

async function listKokoroCudaDevices() {
  try {
    const { stdout } = await execFileAsync("nvidia-smi", ["--query-gpu=name", "--format=csv,noheader"], {
      timeout: 3000, windowsHide: true
    });
    return stdout.trim().split(/\r?\n/).filter(Boolean).map((name, index) => ({
      id: `cuda:${index}`, label: `CUDA ${index}: ${name.trim()}`
    }));
  } catch {
    return [];
  }
}

async function ensureCudaRuntime(log) {
  const marker = path.join(CUDA_DIR, ".installed");
  if (fs.existsSync(marker) && fs.readFileSync(marker, "utf8") === CUDA_PACKAGE) return;
  if (!cudaSetup) {
    cudaSetup = (async () => {
      log("[KokoroSetup] Instalando ONNX Runtime CUDA 12 e cuDNN no ambiente do Kokoro...");
      await runCmd(PY_EXE, ["-m", "pip", "install", "--target", CUDA_DIR, "--upgrade", CUDA_PACKAGE], KOKORO_DIR);
      fs.writeFileSync(marker, CUDA_PACKAGE);
    })().finally(() => { cudaSetup = null; });
  }
  return cudaSetup;
}

const MODEL_FILES = [
  {
    name: "kokoro-v1.0.onnx",
    url: "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx",
    minBytes: 100 * 1024 * 1024
  },
  {
    name: "voices-v1.0.bin",
    url: "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin",
    minBytes: 10 * 1024 * 1024
  }
];

function runCmd(bin, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let errOut = "";
    child.stderr.on("data", d => { errOut += String(d || ""); });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${bin} ${args.join(" ")} falhou (code ${code}): ${errOut.trim()}`));
    });
  });
}

async function findSystemPython() {
  for (const cand of [["py", ["-3", "--version"]], ["python", ["--version"]], ["python3", ["--version"]]]) {
    try {
      await runCmd(cand[0], cand[1], KOKORO_DIR);
      return cand[0] === "py" ? ["py", ["-3"]] : [cand[0], []];
    } catch (e) {}
  }
  return null;
}

async function downloadFile(url, destPath, log) {
  const tmpPath = destPath + ".part";
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok || !res.body) {
    throw new Error(`HTTP ${res.status} ao baixar ${path.basename(destPath)}`);
  }
  const totalBytes = Number(res.headers.get("content-length") || 0);
  const writer = fs.createWriteStream(tmpPath);
  const reader = res.body.getReader();
  let downloaded = 0;
  let lastLoggedPct = -10;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      writer.write(Buffer.from(value));
      downloaded += value.byteLength;
      if (totalBytes > 0) {
        const pct = Math.floor((downloaded / totalBytes) * 100);
        if (pct >= lastLoggedPct + 20) {
          lastLoggedPct = pct;
          log(`[KokoroSetup] Baixando ${path.basename(destPath)}: ${pct}% (${Math.round(downloaded / 1048576)}/${Math.round(totalBytes / 1048576)} MB)`);
        }
      }
    }
    await new Promise((resolve, reject) => {
      writer.end(() => resolve());
      writer.on("error", reject);
    });
    if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
    fs.renameSync(tmpPath, destPath);
  } catch (err) {
    try { writer.destroy(); } catch (e) {}
    try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch (e) {}
    throw err;
  }
}

async function ensureKokoroInstalled(onLog = null, device = "cpu") {
  const log = (msg) => {
    if (typeof onLog === "function") onLog("VOZ", msg);
    else console.log(msg);
  };

  if (!fs.existsSync(KOKORO_DIR)) fs.mkdirSync(KOKORO_DIR, { recursive: true });
  if (!fs.existsSync(MODELS_DIR)) fs.mkdirSync(MODELS_DIR, { recursive: true });

  // 1. Verifica/cria ambiente virtual Python + kokoro-onnx
  if (!fs.existsSync(PY_EXE)) {
    const sysPy = await findSystemPython();
    if (!sysPy) {
      log("[KokoroSetup] Python 3 não encontrado no sistema; usando fallback SAPI.");
      return false;
    }
    log("[KokoroSetup] Criando ambiente Python (.venv) para o Kokoro-82M...");
    await runCmd(sysPy[0], [...sysPy[1], "-m", "venv", VENV_DIR], KOKORO_DIR);
    log("[KokoroSetup] Instalando kokoro-onnx, onnxruntime-directml, soundfile e numpy (apenas na primeira vez)...");
    await runCmd(PIP_EXE, ["install", "--upgrade", "pip"], KOKORO_DIR);
    await runCmd(PIP_EXE, ["install", "kokoro-onnx", "onnxruntime-directml", "soundfile", "numpy"], KOKORO_DIR);
  }

  // 2. Verifica/baixa os arquivos de modelo ONNX e vozes
  for (const mf of MODEL_FILES) {
    const dest = path.join(MODELS_DIR, mf.name);
    const existsOk = fs.existsSync(dest) && fs.statSync(dest).size >= mf.minBytes;
    if (!existsOk) {
      log(`[KokoroSetup] Modelo ${mf.name} não encontrado. Iniciando download automático...`);
      await downloadFile(mf.url, dest, log);
      log(`[KokoroSetup] Download de ${mf.name} concluído!`);
    }
  }

  if (/^cuda:\d+$/.test(device)) await ensureCudaRuntime(log);
  return fs.existsSync(PY_EXE) && fs.existsSync(path.join(KOKORO_DIR, "kokoro_server.py"));
}

module.exports = {
  ensureKokoroInstalled,
  listKokoroCudaDevices,
  CUDA_DIR,
  PY_EXE
};
