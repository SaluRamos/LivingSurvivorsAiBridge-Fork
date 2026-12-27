/**
 * Living Survivors AI - neutts-mini-setup.js
 * Verifica e instala automaticamente o ambiente Python + neutts (neuphonic/neutts-mini-1)
 * em pasta isolada (neutts-mini-tts/.venv).
 */

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const ROOT_DIR = path.join(__dirname, "..");
const NM_DIR = path.join(ROOT_DIR, "neutts-mini-tts");
const VENV_DIR = path.join(NM_DIR, ".venv");
const PY_EXE = path.join(VENV_DIR, "Scripts", "python.exe");
const SERVER_SCRIPT = path.join(NM_DIR, "neutts_mini_server.py");
const DOWNLOAD_SCRIPT = path.join(NM_DIR, "download_assets.py");
const MODELS_DIR = path.join(NM_DIR, "models");
const REQUIRED_ASSETS = [
  "neutts-backbone-q8_0.gguf",
  "neutts-decoder-q8_0.gguf",
  "neutts-voice-encoder-q8_0.gguf",
  path.join("japanese", "sys.dic")
];

function missingNeuTtsMiniAssets() {
  return REQUIRED_ASSETS.filter((rel) => !fs.existsSync(path.join(MODELS_DIR, rel)));
}

function runCmd(bin, args, cwd, onLine = null, extraEnv = null) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      cwd,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: extraEnv ? { ...process.env, ...extraEnv } : process.env
    });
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
      else reject(new Error(`${bin} ${args.join(" ")} falhou (code ${code}): ${errOut.slice(0, 420)}`));
    });
  });
}

async function findSystemPython() {
  for (const cand of [["py", ["-3", "--version"]], ["python", ["--version"]], ["python3", ["--version"]]]) {
    try {
      await runCmd(cand[0], cand[1], NM_DIR);
      return cand[0] === "py" ? ["py", [cand[1][0]]] : [cand[0], []];
    } catch (e) {}
  }
  return null;
}

async function ensureNeuTtsMiniInstalled(onLog = null) {
  const log = (msg) => {
    if (typeof onLog === "function") onLog("VOZ", msg);
    else console.log(msg);
  };

  if (!fs.existsSync(NM_DIR)) fs.mkdirSync(NM_DIR, { recursive: true });
  if (!fs.existsSync(SERVER_SCRIPT)) {
    log("[NeuTTSMiniSetup] neutts_mini_server.py nao encontrado.");
    return false;
  }

  if (!fs.existsSync(PY_EXE)) {
    const sysPy = await findSystemPython();
    if (!sysPy) {
      log("[NeuTTSMiniSetup] Python 3 nao encontrado no sistema.");
      return false;
    }
    log("[NeuTTSMiniSetup] Criando ambiente Python (.venv) para o NeuTTS Mini 1...");
    await runCmd(sysPy[0], [...sysPy[1], "-m", "venv", VENV_DIR], NM_DIR);
    log("[NeuTTSMiniSetup] Atualizando pip...");
    await runCmd(PY_EXE, ["-m", "pip", "install", "--upgrade", "pip"], NM_DIR);
  }

  try {
    await runCmd(PY_EXE, ["-c", "import numpy, soundfile; from neutts import NeuTTSMini"], NM_DIR);
  } catch (e) {
    log("[NeuTTSMiniSetup] Instalando neutts, soundfile e numpy (primeira vez)...");
    await runCmd(PY_EXE, ["-m", "pip", "install", "-U", "neutts", "soundfile", "numpy"], NM_DIR, (l) => {
      if (/^(Collecting|Downloading|Installing|Successfully)/i.test(l)) {
        log(`[NeuTTSMiniSetup] ${l.slice(0, 180)}`);
      }
    });
    log("[NeuTTSMiniSetup] Instalacao concluida! Os pesos neuphonic/neutts-mini-1 (~80 MB) serao baixados automaticamente ao iniciar (requer aceite dos termos + token Hugging Face).");
  }

  return fs.existsSync(PY_EXE) && fs.existsSync(SERVER_SCRIPT);
}

/**
 * Baixa os arquivos ausentes do NeuTTS Mini 1 (gguf + dicionario japones) para neutts-mini-tts/models/.
 * Falhas sao logadas explicitamente; os idiomas que ja tem arquivos continuam funcionando.
 */
async function ensureNeuTtsMiniAssets(hfToken = "", onLog = null) {
  const log = (type, msg) => {
    if (typeof onLog === "function") onLog(type, msg);
    else console.log(msg);
  };
  const missing = missingNeuTtsMiniAssets();
  if (missing.length === 0) return true;
  if (!fs.existsSync(PY_EXE) || !fs.existsSync(DOWNLOAD_SCRIPT)) return false;

  const env = {};
  const token = String(hfToken || "").trim();
  if (token) {
    env.HF_TOKEN = token;
    env.HUGGINGFACE_HUB_TOKEN = token;
  }
  log("VOZ", `[NeuTTSMiniSetup] Arquivos ausentes: ${missing.join(", ")}. Iniciando download...`);
  try {
    await runCmd(PY_EXE, [DOWNLOAD_SCRIPT], NM_DIR, (l) => {
      if (l.startsWith("[NeuTTSMiniSetup]")) log("VOZ", l.slice(0, 400));
    }, env);
  } catch (e) {
    log("ERRO", `[NeuTTSMiniSetup] Download dos arquivos do NeuTTS Mini 1 falhou: ${e.message.slice(0, 400)}`);
    return false;
  }
  const still = missingNeuTtsMiniAssets();
  if (still.length > 0) {
    log("ERRO", `[NeuTTSMiniSetup] Ainda faltam: ${still.join(", ")}.`);
    return false;
  }
  return true;
}

module.exports = {
  ensureNeuTtsMiniInstalled,
  ensureNeuTtsMiniAssets,
  missingNeuTtsMiniAssets,
  PY_EXE,
  SERVER_SCRIPT
};
