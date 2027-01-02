/**
 * Living Survivors AI - stt-server.js
 * Inicialização automática e gerenciamento do servidor STT local (faster-whisper).
 */

const fs = require("fs");
const { spawn } = require("child_process");
const { getConfig, addLog } = require("./config-store");
const { ensureWhisperInstalled, WHISPER_DIR, PY_EXE, SERVER_SCRIPT } = require("./whisper-setup");
const { ensureCohereSttInstalled, COHERE_DIR, PY_EXE: COHERE_PY_EXE, SERVER_SCRIPT: COHERE_SERVER_SCRIPT } = require("./cohere-stt-setup");
const { waitForHealth, isEndpointHealthy, isChildAlive } = require("./tts-servers");

let whisperChild = null;
let startPromise = null;
let cleanupRegistered = false;
let cohereChild = null;
let cohereStartPromise = null;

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
  process.on("exit", () => { stopWhisperServer(); stopCohereSttServer(); });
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

function stopCohereSttServer() {
  if (cohereChild && !cohereChild.killed) {
    try { cohereChild.kill(); } catch (e) {}
  }
  cohereChild = null;
}

async function startCohereSttServerIfSelected(forceRestart = false) {
  if (cohereStartPromise) {
    if (!forceRestart) return cohereStartPromise;
    await cohereStartPromise.catch(() => false);
  }
  cohereStartPromise = (async () => {
    if (String(getConfig().sttProvider || "local").toLowerCase() !== "cohere") return false;
    const url = new URL("http://127.0.0.1:8001");
    if (cohereChild) {
      if (!forceRestart && isChildAlive(cohereChild)) return waitForHealth(url.toString(), "Cohere Transcribe 2 Nano local", 15000, () => isChildAlive(cohereChild));
      const previousChild = cohereChild;
      stopCohereSttServer();
      if (previousChild && previousChild.exitCode === null && previousChild.signalCode === null) {
        await new Promise((resolve) => {
          let finished = false;
          const finish = () => {
            if (finished) return;
            finished = true;
            clearTimeout(timeout);
            resolve();
          };
          const timeout = setTimeout(finish, 5000);
          previousChild.once("exit", finish);
          previousChild.once("error", finish);
        });
      }
    } else if (!forceRestart && await isEndpointHealthy(url.toString())) {
      return waitForHealth(url.toString(), "Cohere Transcribe 2 Nano local", 15000);
    }
    const requestedDevice = String(getConfig().cohereSttGpu || "auto");
    try {
      await ensureCohereSttInstalled((message) => addLog("VOZ", `[CohereSTTSetup] ${message}`), requestedDevice);
    } catch (error) {
      addLog("ERRO", `Não foi possível preparar o Cohere Transcribe 2 Nano local: ${error.message}`);
      return false;
    }
    const child = spawn(COHERE_PY_EXE, [COHERE_SERVER_SCRIPT], {
      cwd: COHERE_DIR,
      env: { ...process.env, COHERE_STT_PORT: "8001", COHERE_STT_DEVICE: requestedDevice, PYTHONUNBUFFERED: "1" },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    });
    cohereChild = child;
    registerExitCleanup();
    child.on("error", (error) => addLog("ERRO", `[CohereSTT] Falha ao iniciar o processo local: ${error.message}`));
    child.stdout.on("data", (data) => {
      for (const line of String(data || "").split(/\r?\n/).map((item) => item.trim()).filter(Boolean)) addLog("VOZ", line);
    });
    child.stderr.on("data", (data) => {
      for (const line of String(data || "").split(/\r?\n/).map((item) => item.trim()).filter(Boolean)) {
        if (!line.includes("UserWarning") && !line.includes("FutureWarning")) addLog("VOZ", `[CohereSTT] ${line.slice(0, 500)}`);
      }
    });
    child.on("exit", (code, signal) => {
      addLog(code === 0 ? "VOZ" : "ERRO", `[CohereSTT] Processo encerrado (code=${code}, signal=${signal || "none"}).`);
      if (cohereChild === child) cohereChild = null;
    });
    return waitForHealth(url.toString(), "Cohere Transcribe 2 Nano local", 600000, () => isChildAlive(child));
  })().finally(() => { cohereStartPromise = null; });
  return cohereStartPromise;
}

module.exports = {
  parseLocalWhisperTarget,
  startWhisperServerIfSelected,
  stopWhisperServer,
  startCohereSttServerIfSelected,
  stopCohereSttServer
};
