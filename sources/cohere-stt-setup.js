const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const ROOT_DIR = path.join(__dirname, "..");
const COHERE_DIR = path.join(ROOT_DIR, "cohere-stt");
const VENV_DIR = path.join(COHERE_DIR, ".venv");
const PY_EXE = path.join(VENV_DIR, "Scripts", "python.exe");
const SERVER_SCRIPT = path.join(COHERE_DIR, "cohere_stt_server.py");
const TORCH_CUDA_INDEX = "https://download.pytorch.org/whl/cu128";

function runCmd(bin, args, cwd, onLine = null) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let errOut = "";
    const onData = (data, isError) => {
      const output = String(data || "");
      if (isError) errOut += output;
      if (typeof onLine === "function") {
        for (const line of output.split(/\r?\n/).map((item) => item.trim()).filter(Boolean)) onLine(line);
      }
    };
    child.stdout.on("data", (data) => onData(data, false));
    child.stderr.on("data", (data) => onData(data, true));
    child.on("error", reject);
    child.on("exit", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${bin} ${args.join(" ")} falhou (code=${code}, signal=${signal || "none"}): ${errOut.slice(0, 500)}`));
    });
  });
}

async function findSystemPython() {
  for (const [bin, args] of [["py", ["-3.12", "--version"]], ["py", ["-3.13", "--version"]], ["py", ["-3", "--version"]], ["python", ["--version"]]]) {
    try {
      await runCmd(bin, args, COHERE_DIR);
      return bin === "py" ? [bin, [args[0]]] : [bin, []];
    } catch (e) {}
  }
  return null;
}

async function hasNvidiaGpu() {
  try {
    await runCmd("nvidia-smi", ["--query-gpu=name", "--format=csv,noheader"], COHERE_DIR);
    return true;
  } catch (e) {
    return false;
  }
}

async function isTorchCudaAvailable() {
  try {
    await runCmd(PY_EXE, ["-c", "import torch, sys; sys.exit(0 if torch.cuda.is_available() else 1)"], COHERE_DIR);
    return true;
  } catch (e) {
    return false;
  }
}

async function installCudaTorch(log) {
  log("PyTorch instalado sem CUDA. Atualizando PyTorch e Torchaudio com suporte CUDA cu128...");
  await runCmd(PY_EXE, [
    "-m", "pip", "install", "--upgrade", "--force-reinstall",
    "--index-url", TORCH_CUDA_INDEX, "torch", "torchaudio"
  ], COHERE_DIR, log);
}

async function ensureCohereSttInstalled(log = () => {}, requestedDevice = "auto") {
  fs.mkdirSync(COHERE_DIR, { recursive: true });
  if (!fs.existsSync(SERVER_SCRIPT)) throw new Error("cohere_stt_server.py não encontrado.");
  if (!fs.existsSync(PY_EXE)) {
    const systemPython = await findSystemPython();
    if (!systemPython) throw new Error("Python 3.12+ não encontrado. Instale Python 3.12 para o Cohere STT local.");
    log("Criando ambiente Python isolado para Cohere Transcribe 2 Nano local...");
    await runCmd(systemPython[0], [...systemPython[1], "-m", "venv", VENV_DIR], COHERE_DIR, log);
  }
  try {
    await runCmd(PY_EXE, ["-c", "import torch, soundfile; from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor"], COHERE_DIR);
  } catch (e) {
    log("Instalando Transformers, PyTorch e dependências de áudio do Cohere STT local...");
    await runCmd(PY_EXE, ["-m", "pip", "install", "--upgrade", "pip"], COHERE_DIR, log);
    const torchArgs = ["-m", "pip", "install"];
    const nvidiaGpuAvailable = await hasNvidiaGpu();
    if (nvidiaGpuAvailable) torchArgs.push("--index-url", TORCH_CUDA_INDEX);
    torchArgs.push("torch", "torchaudio");
    await runCmd(PY_EXE, torchArgs, COHERE_DIR, log);
    await runCmd(PY_EXE, ["-m", "pip", "install", "transformers[audio]>=5.27.0", "soundfile"], COHERE_DIR, log);
  }

  const deviceChoice = String(requestedDevice || "auto").trim().toLowerCase();
  const gpuRequested = deviceChoice.startsWith("cuda") || (deviceChoice === "auto" && await hasNvidiaGpu());
  if (gpuRequested) {
    if (!await hasNvidiaGpu()) {
      throw new Error(`Cohere STT foi configurado para ${deviceChoice}, mas nvidia-smi não encontrou uma GPU NVIDIA.`);
    }
    if (!await isTorchCudaAvailable()) {
      await installCudaTorch(log);
    }
    if (!await isTorchCudaAvailable()) {
      throw new Error("PyTorch continua sem CUDA disponível após instalar os wheels cu128. Verifique o driver NVIDIA e a instalação do PyTorch.");
    }
  }
  return fs.existsSync(PY_EXE);
}

module.exports = { ensureCohereSttInstalled, COHERE_DIR, PY_EXE, SERVER_SCRIPT };
