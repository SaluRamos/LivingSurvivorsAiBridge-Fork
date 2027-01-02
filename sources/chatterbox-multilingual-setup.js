const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const ENGINE_DIR = path.join(__dirname, "..", "chatterbox-multilingual-tts");
const VENV_DIR = path.join(ENGINE_DIR, ".venv");
const PY_EXE = path.join(VENV_DIR, "Scripts", "python.exe");
const SERVER_SCRIPT = path.join(ENGINE_DIR, "chatterbox_multilingual_server.py");
const REVISION = "cc812d31d4a9b05452a1b906b086f5417a4cbd4a";
const TORCH_CUDA_INDEX = "https://download.pytorch.org/whl/cu128";

function run(bin, args, logProgress) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd: ENGINE_DIR, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    child.stdout.on("data", chunk => {
      if (logProgress) {
        for (const line of chunk.toString().split(/\r?\n/)) {
          if (/^(Collecting|Downloading|Installing|Successfully)/.test(line)) logProgress(line);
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

async function ensureChatterboxMultilingualInstalled(onLog = (_, message) => console.log(message)) {
  const log = message => onLog("VOZ", `[ChatterboxMultilingualSetup] ${message}`);
  if (!fs.existsSync(PY_EXE)) {
    const python = await succeeds("py", ["-3.14", "--version"]) ? ["py", "-3.14"] : ["python"];
    log("Criando o ambiente Python isolado.");
    await run(python[0], [...python.slice(1), "-m", "venv", VENV_DIR]);
  }
  const marker = path.join(VENV_DIR, ".source-revision");
  const current = fs.existsSync(marker) && fs.readFileSync(marker, "utf8") === REVISION;
  const nvidia = await succeeds("nvidia-smi", ["--query-gpu=name", "--format=csv,noheader"]);
  const cuda = nvidia && await succeeds(PY_EXE, ["-c", "import sys, torch; sys.exit(not torch.cuda.is_available())"]);

  if (nvidia && !cuda) {
    log("NVIDIA detectada. Instalando PyTorch e TorchAudio CUDA 12.8.");
    await run(PY_EXE, ["-m", "pip", "install", "torch==2.11.0", "torchaudio==2.11.0",
      "--index-url", TORCH_CUDA_INDEX, "--upgrade"], log);
    if (!await succeeds(PY_EXE, ["-c", "import sys, torch; sys.exit(not torch.cuda.is_available())"])) {
      throw new Error("PyTorch CUDA 12.8 foi instalado, mas a GPU não está acessível.");
    }
  }
  if (!current) {
    log("Instalando as dependências e a revisão oficial do Multilingual V3.");
    // The published Perth watermarker still imports pkg_resources.
    await run(PY_EXE, ["-m", "pip", "install", "chatterbox-tts==0.1.7", "setuptools<81"], log);
    // PyPI supplies the dependencies. The upstream revision adds the V3 checkpoint selector.
    await run(PY_EXE, ["-m", "pip", "install", "--no-deps", "--force-reinstall",
      `https://codeload.github.com/resemble-ai/chatterbox/zip/${REVISION}`], log);
    await run(PY_EXE, ["-c", "import inspect, perth; from chatterbox.mtl_tts import ChatterboxMultilingualTTS as T; assert 't3_model' in inspect.signature(T.from_pretrained).parameters; assert perth.PerthImplicitWatermarker is not None"]);
    if (nvidia && !await succeeds(PY_EXE, ["-c", "import sys, torch; sys.exit(not torch.cuda.is_available())"])) {
      throw new Error("As dependências deixaram CUDA indisponível. Use Python 3.14 para provisionar o ambiente CUDA 12.8.");
    }
    fs.writeFileSync(marker, REVISION);
  }
  return fs.existsSync(SERVER_SCRIPT);
}

module.exports = { ensureChatterboxMultilingualInstalled, ENGINE_DIR, PY_EXE, SERVER_SCRIPT };
