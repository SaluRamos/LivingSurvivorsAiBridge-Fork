/**
 * Living Survivors AI - chatterbox-setup.js
 * Verifica e instala automaticamente o ambiente Python + chatterbox-tts
 * (ChatterboxTurboTTS) caso ainda nao esteja disponivel localmente.
 */

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const CB_DIR = path.join(__dirname, "chatterbox-tts");
const VENV_DIR = path.join(CB_DIR, ".venv");
const PY_EXE = path.join(VENV_DIR, "Scripts", "python.exe");
const PIP_EXE = path.join(VENV_DIR, "Scripts", "pip.exe");
const SERVER_SCRIPT = path.join(CB_DIR, "chatterbox_server.py");

function runCmd(bin, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let errOut = "";
    child.stderr.on("data", d => { errOut += String(d || ""); });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${bin} ${args.join(" ")} falhou (code ${code}): ${errOut.slice(0, 260)}`));
    });
  });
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
    await runCmd(PIP_EXE, ["install", "--upgrade", "pip"], CB_DIR);
  }

  // Verifica se chatterbox ja esta instalado no .venv
  try {
    await runCmd(PY_EXE, ["-c", "import torch, torchaudio; from chatterbox.tts_turbo import ChatterboxTurboTTS"], CB_DIR);
  } catch (e) {
    log("[ChatterboxSetup] Instalando chatterbox-tts (pode levar alguns minutos na primeira vez)...");
    await runCmd(PIP_EXE, ["install", "chatterbox-tts", "numpy"], CB_DIR);
    log("[ChatterboxSetup] Instalacao concluida! Os pesos serao baixados automaticamente pelo HuggingFace ao iniciar.");
  }

  return fs.existsSync(PY_EXE) && fs.existsSync(SERVER_SCRIPT);
}

module.exports = {
  ensureChatterboxInstalled,
  PY_EXE,
  SERVER_SCRIPT
};
