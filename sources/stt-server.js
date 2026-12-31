/**
 * Living Survivors AI - stt-server.js
 * Inicialização automática e gerenciamento do servidor STT local (faster-whisper).
 */

const fs = require("fs");
const { spawn } = require("child_process");
const { getConfig, addLog } = require("./config-store");
const { ensureWhisperInstalled, WHISPER_DIR, PY_EXE, SERVER_SCRIPT } = require("./whisper-setup");
const { waitForHealth, isEndpointHealthy, isChildAlive } = require("./tts-servers");

let whisperChild = null;
let startPromise = null;
let cleanupRegistered = false;

function parseLocalWhisperTarget(rawUrl) {
  const fallbackUrl = "http://127.0.0.1:8000/v1/audio/transcriptions";
  let parsed;
  try {
    parsed = new URL(String(rawUrl || fallbackUrl).trim() || fallbackUrl);
  } catch (e) {
    parsed = new URL(fallbackUrl);
  }
  const hostLower = String(parsed.hostname || "").toLowerCase();
  const isLoopback = hostLower === "127.0.0.1" || hostLower === "localhost" || hostLower === "::1";
  const port = Number(parsed.port) || (parsed.protocol === "https:" ? 443 : 8000);
  const baseUrl = `${parsed.protocol}//${parsed.hostname}:${port}`;
  return { isLoopback, port, baseUrl };
}

function stopWhisperServer() {
  if (whisperChild && !whisperChild.killed) {
    try {
      whisperChild.kill();
    } catch (e) {}
  }
  whisperChild = null;
}

function registerExitCleanup() {
  if (cleanupRegistered) return;
  cleanupRegistered = true;
  process.on("exit", stopWhisperServer);
}

async function startWhisperServerIfSelected(forceRestart = false) {
  if (startPromise && !forceRestart) {
    return startPromise;
  }

  const runStart = async () => {
    const cfg = getConfig();
    const sttMode = String(cfg.sttProvider || "local").toLowerCase();
    if (sttMode !== "local" && sttMode !== "auto") return false;

    const target = parseLocalWhisperTarget(cfg.sttLocalUrl);
    if (!target.isLoopback) {
      return false;
    }

    if (whisperChild) {
      if (!forceRestart && isChildAlive(whisperChild)) {
        return waitForHealth(target.baseUrl, "Whisper STT", 15000, () => isChildAlive(whisperChild));
      }
      stopWhisperServer();
    } else if (!forceRestart && await isEndpointHealthy(target.baseUrl)) {
      return waitForHealth(target.baseUrl, "Whisper STT", 15000);
    }

    try {
      const ready = await ensureWhisperInstalled(addLog);
      if (!ready) return false;
    } catch (setupErr) {
      addLog("ERRO", `Auto-instalação do Whisper STT local falhou: ${setupErr.message}`);
      return false;
    }

    if (!fs.existsSync(PY_EXE) || !fs.existsSync(SERVER_SCRIPT)) return false;

    const env = {
      ...process.env,
      WHISPER_PORT: String(target.port),
      WHISPER_MODEL: String(cfg.sttLocalModel || "small"),
      WHISPER_DEVICE: String(cfg.sttGpu || "auto"),
      PYTHONUNBUFFERED: "1"
    };

    try {
      addLog("VOZ", `Iniciando Whisper STT local (${env.WHISPER_MODEL}) em ${target.baseUrl}...`);
      const child = spawn(PY_EXE, [SERVER_SCRIPT], {
        cwd: WHISPER_DIR,
        env,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true
      });
      whisperChild = child;
      registerExitCleanup();

      child.stdout.on("data", (d) => {
        const lines = String(d || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        for (const line of lines) addLog("VOZ", line);
      });
      child.stderr.on("data", (d) => {
        const lines = String(d || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        for (const line of lines) {
          if (!line.includes("UserWarning") && !line.includes("FutureWarning")) {
            addLog("VOZ", `[WhisperSTT] ${line.slice(0, 500)}`);
          }
        }
      });
      child.on("exit", (code, signal) => {
        addLog(code === 0 ? "VOZ" : "ERRO", `[WhisperSTT] Processo encerrado (code=${code}, signal=${signal || "none"}).`);
        if (whisperChild === child) whisperChild = null;
      });

      return await waitForHealth(target.baseUrl, "Whisper STT", 180000, () => isChildAlive(child));
    } catch (e) {
      addLog("ERRO", `Não foi possível iniciar Whisper STT local: ${e.message}`);
      return false;
    }
  };

  startPromise = runStart().finally(() => {
    startPromise = null;
  });
  return startPromise;
}

module.exports = {
  parseLocalWhisperTarget,
  startWhisperServerIfSelected,
  stopWhisperServer
};
