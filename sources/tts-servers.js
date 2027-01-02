/**
 * Living Survivors AI - tts-servers.js
 * Inicialização automática e gerenciamento dos micro-serviços TTS locais (Kokoro-82M e Chatterbox Turbo).
 */

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const lmGpu = require("./lmstudio-gpu");
const { ensureKokoroInstalled, CUDA_DIR: KOKORO_CUDA_DIR } = require("./kokoro-setup");
const { ensureChatterboxInstalled } = require("./chatterbox-setup");
const multilingualSetup = require("./chatterbox-multilingual-setup");
const { getTtsModelInfo } = require("./tts-models");
const { ensureNeuTtsMiniInstalled, ensureNeuTtsMiniAssets } = require("./neutts-mini-setup");
const zonos3MiniSetup = require("./zonos3-mini-setup");
const ROOT_DIR = path.join(__dirname, "..");
const { getConfig, addLog } = require("./config-store");

let kokoroChild = null;
let kokoroStartup;

async function startKokoroServerIfInstalled() {
  if (!kokoroStartup) {
    kokoroStartup = startKokoro().finally(() => { kokoroStartup = null; });
  }
  return kokoroStartup;
}

async function startKokoro() {
  const ttsMode = String(getConfig().ttsProvider || "kokoro").toLowerCase();
  if (ttsMode !== "kokoro" && ttsMode !== "auto") return false;
  const kokoroUrl = getConfig().kokoroUrl || "http://127.0.0.1:8880";
  const device = String(getConfig().kokoroGpu || "cpu");
  const useCuda = /^cuda:\d+$/.test(device);
  if (kokoroChild || await isEndpointHealthy(kokoroUrl)) {
    return waitForHealth(kokoroUrl, "Kokoro-82M", kokoroChild && useCuda ? 120000 : 15000);
  }

  try {
    const ready = await ensureKokoroInstalled(addLog, device);
    if (!ready) return;
  } catch (setupErr) {
    addLog("ERRO", `Instalação do Kokoro-82M falhou: ${setupErr.message}`);
    return false;
  }

  const pyExe = path.join(ROOT_DIR, "kokoro-tts", ".venv", "Scripts", "python.exe");
  const script = path.join(ROOT_DIR, "kokoro-tts", "kokoro_server.py");
  const model = path.join(ROOT_DIR, "kokoro-tts", "models", "kokoro-v1.0.onnx");
  if (!fs.existsSync(pyExe) || !fs.existsSync(script) || !fs.existsSync(model)) return;

  try {
    const env = { ...process.env, KOKORO_DEVICE: device, PYTHONUTF8: "1" };
    if (useCuda) {
      env.PYTHONPATH = [KOKORO_CUDA_DIR, env.PYTHONPATH].filter(Boolean).join(path.delimiter);
    }
    kokoroChild = spawn(pyExe, [script], {
      cwd: path.join(ROOT_DIR, "kokoro-tts"),
      env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    });
    kokoroChild.stdout.on("data", (d) => {
      const line = String(d || "").trim();
      if (line) addLog("VOZ", line);
    });
    kokoroChild.stderr.on("data", (d) => {
      const decoded = d[1] === 0 && d[3] === 0 ? d.toString("utf16le") : d.toString("utf8");
      const lines = decoded.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      for (const line of lines) {
        if (!line.includes("UserWarning") && !line.includes("FutureWarning")) {
          addLog("VOZ", `[Kokoro] ${line.slice(0, 400)}`);
        }
      }
    });
    kokoroChild.on("exit", (code, signal) => {
      addLog(code === 0 ? "VOZ" : "ERRO", `[Kokoro] Processo encerrado (code=${code}, signal=${signal || "none"}).`);
      kokoroChild = null;
    });
    const cleanup = () => {
      if (kokoroChild && !kokoroChild.killed) {
        try { kokoroChild.kill(); } catch (e) {}
      }
    };
    process.on("exit", () => { cleanup(); lmGpu.stopGpuServer(); });
    process.on("SIGINT", () => { cleanup(); lmGpu.stopGpuServer(); process.exit(0); });
    return await waitForHealth(kokoroUrl, "Kokoro-82M", useCuda ? 120000 : 60000, () => isChildAlive(kokoroChild));
  } catch (e) {
    addLog("AVISO", `Não foi possível iniciar Kokoro-82M automaticamente: ${e.message}`);
    return false;
  }
}

let chatterboxChild = null;
let chatterboxStartup;

function isChildAlive(child) {
  return Boolean(child && child.exitCode === null && !child.killed);
}

async function isEndpointHealthy(baseUrl) {
  const url = `${String(baseUrl || "").replace(/\/+$/, "")}/health`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(1200) });
    return res.ok;
  } catch (e) {
    return false;
  }
}

async function waitForHealth(baseUrl, label, timeoutMs = 120000, checkAlive = null) {
  const url = `${String(baseUrl || "").replace(/\/+$/, "")}/health`;
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        addLog("VOZ", `${label} PRONTO em ${baseUrl} [${data.device || "ok"}] (${((Date.now() - startedAt) / 1000).toFixed(1)}s).`);
        return true;
      }
    } catch (e) {}
    if (typeof checkAlive === "function" && !checkAlive()) {
      addLog("ERRO", `${label} encerrou antes de ficar pronto em ${url} (abortando espera).`);
      return false;
    }
    await new Promise(r => setTimeout(r, 1000));
  }
  addLog("ERRO", `${label} não respondeu em ${url} dentro de ${Math.round(timeoutMs / 1000)}s.`);
  return false;
}

async function startChatterboxServerIfSelected() {
  if (!chatterboxStartup) {
    chatterboxStartup = startChatterbox().finally(() => { chatterboxStartup = null; });
  }
  return chatterboxStartup;
}

async function startChatterbox() {
  const ttsMode = String(getConfig().ttsProvider || "kokoro").toLowerCase();
  if (ttsMode !== "chatterbox-turbo") return false;
  const cbUrl = getConfig().chatterboxUrl || "http://127.0.0.1:8881";
  if (chatterboxChild || await isEndpointHealthy(cbUrl)) {
    return waitForHealth(cbUrl, "Chatterbox Turbo", 15000);
  }
  try {
    const ready = await ensureChatterboxInstalled(addLog);
    if (!ready) return false;
  } catch (setupErr) {
    addLog("AVISO", `Auto-instalação do Chatterbox Turbo falhou: ${setupErr.message}`);
    return false;
  }
  const pyExe = path.join(ROOT_DIR, "chatterbox-tts", ".venv", "Scripts", "python.exe");
  const script = path.join(ROOT_DIR, "chatterbox-tts", "chatterbox_server.py");
  if (!fs.existsSync(pyExe) || !fs.existsSync(script)) return false;
  try {
    addLog("VOZ", "Iniciando Chatterbox Turbo e aguardando carregamento do modelo...");
    chatterboxChild = spawn(pyExe, [script], {
      cwd: path.join(ROOT_DIR, "chatterbox-tts"),
      env: { ...process.env, CHATTERBOX_DEVICE: String(getConfig().chatterboxGpu || "auto") },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    });
    chatterboxChild.stdout.on("data", (d) => {
      const line = String(d || "").trim();
      if (line) addLog("VOZ", line);
    });
    chatterboxChild.stderr.on("data", (d) => {
      const lines = String(d || "").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      for (const line of lines) {
        if (!line.includes("UserWarning") && !line.includes("FutureWarning")) {
          addLog("VOZ", `[Chatterbox] ${line.slice(0, 400)}`);
        }
      }
    });
    chatterboxChild.on("exit", (code, signal) => {
      addLog(code === 0 ? "VOZ" : "ERRO", `[Chatterbox] Processo encerrado (code=${code}, signal=${signal || "none"}).`);
      chatterboxChild = null;
    });
    process.on("exit", () => { if (chatterboxChild && !chatterboxChild.killed) try { chatterboxChild.kill(); } catch (e) {} });
    return await waitForHealth(cbUrl, "Chatterbox Turbo", 120000, () => isChildAlive(chatterboxChild));
  } catch (e) {
    addLog("AVISO", `Não foi possível iniciar Chatterbox Turbo: ${e.message}`);
    return false;
  }
}

let multilingualChild = null;
let multilingualStartup;

function startChatterboxMultilingualIfSelected() {
  if (String(getConfig().ttsProvider).toLowerCase() !== "chatterbox-multilingual") return Promise.resolve(false);
  if (!multilingualStartup) {
    multilingualStartup = startChatterboxMultilingual().finally(() => { multilingualStartup = null; });
  }
  return multilingualStartup;
}

async function startChatterboxMultilingual() {
  const model = getTtsModelInfo("chatterbox-multilingual");
  const url = getConfig()[model.configUrlKey] || model.defaultUrl;
  try {
    if (await isEndpointHealthy(url)) return waitForHealth(url, model.shortLabel, 5000);
    if (!isChildAlive(multilingualChild)) {
      if (!await multilingualSetup.ensureChatterboxMultilingualInstalled(addLog)) {
        throw new Error("Servidor Python não encontrado.");
      }
      const config = getConfig();
      if (config.ttsProvider !== model.id) return false;
      const child = spawn(multilingualSetup.PY_EXE, [multilingualSetup.SERVER_SCRIPT], {
        cwd: multilingualSetup.ENGINE_DIR,
        env: {
          ...process.env, PYTHONUTF8: "1",
          CHATTERBOX_MULTILINGUAL_DEVICE: config[model.configGpuKey] || "auto",
          CHATTERBOX_MULTILINGUAL_PORT: new URL(url).port || "8884"
        },
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"]
      });
      multilingualChild = child;
      const cleanup = () => { if (isChildAlive(child)) child.kill(); };
      process.once("exit", cleanup);
      child.stdout.on("data", (chunk) => addLog("VOZ", chunk.toString().trim()));
      child.stderr.on("data", (chunk) => addLog("VOZ", `[ChatterboxMultilingual] ${chunk.toString().trim()}`));
      child.on("error", (error) => addLog("ERRO", `Falha ao executar ${model.shortLabel}: ${error.message}`));
      child.once("close", (code, signal) => {
        addLog(code === 0 ? "VOZ" : "ERRO", `[${model.shortLabel}] Processo encerrado (code=${code}, signal=${signal || "none"}).`);
        if (multilingualChild === child) multilingualChild = null;
        process.off("exit", cleanup);
      });
    }
    return await waitForHealth(url, model.shortLabel, 300000, () => isChildAlive(multilingualChild));
  } catch (error) {
    addLog("ERRO", `Não foi possível iniciar ${model.shortLabel}: ${error.message}`);
    return false;
  }
}

let neuttsMiniChild = null;

async function startNeuTtsMiniServerIfSelected(forceRestart = false) {
  const cfg = getConfig();
  const ttsMode = String(cfg.ttsProvider || "kokoro").toLowerCase();
  if (ttsMode !== "neutts-mini") return false;
  const nmUrl = cfg.neuttsMiniUrl || "http://127.0.0.1:8883";
  if (neuttsMiniChild) {
    if (!forceRestart) {
      return waitForHealth(nmUrl, "NeuTTS Mini 1", 15000);
    }
    try { neuttsMiniChild.kill(); } catch (e) {}
    neuttsMiniChild = null;
  } else if (!forceRestart && await isEndpointHealthy(nmUrl)) {
    return waitForHealth(nmUrl, "NeuTTS Mini 1", 15000);
  }
  try {
    const ready = await ensureNeuTtsMiniInstalled(addLog);
    if (!ready) return false;
  } catch (setupErr) {
    addLog("ERRO", `Auto-instalação do NeuTTS Mini 1 falhou: ${setupErr.message}`);
    return false;
  }
  const pyExe = path.join(ROOT_DIR, "neutts-mini-tts", ".venv", "Scripts", "python.exe");
  const script = path.join(ROOT_DIR, "neutts-mini-tts", "neutts_mini_server.py");
  if (!fs.existsSync(pyExe) || !fs.existsSync(script)) return false;

  const env = {
    ...process.env,
    NEUTTS_TELEMETRY: "0",
    PYTHONUNBUFFERED: "1"
  };
  const cfgToken = String(cfg.hfToken || "").trim();
  if (cfgToken) {
    env.HF_TOKEN = cfgToken;
    env.HUGGINGFACE_HUB_TOKEN = cfgToken;
  }
  await ensureNeuTtsMiniAssets(cfgToken, addLog);
  try {
    const parsedPort = new URL(nmUrl).port;
    if (parsedPort) env.NEUTTS_MINI_PORT = parsedPort;
  } catch (e) {}

  try {
    addLog("VOZ", "Iniciando NeuTTS Mini 1 e aguardando carregamento do modelo...");
    neuttsMiniChild = spawn(pyExe, [script], {
      cwd: path.join(ROOT_DIR, "neutts-mini-tts"),
      env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    });
    neuttsMiniChild.stdout.on("data", (d) => {
      const lines = String(d || "").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      for (const line of lines) addLog("VOZ", line);
    });
    neuttsMiniChild.stderr.on("data", (d) => {
      const lines = String(d || "").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      for (const line of lines) {
        if (!line.includes("UserWarning") && !line.includes("FutureWarning")) {
          addLog("VOZ", `[NeuTTSMini] ${line.slice(0, 500)}`);
        }
      }
    });
    neuttsMiniChild.on("exit", (code, signal) => {
      addLog(code === 0 ? "VOZ" : "ERRO", `[NeuTTSMini] Processo encerrado (code=${code}, signal=${signal || "none"}).`);
      neuttsMiniChild = null;
    });
    process.on("exit", () => { if (neuttsMiniChild && !neuttsMiniChild.killed) try { neuttsMiniChild.kill(); } catch (e) {} });
    return await waitForHealth(nmUrl, "NeuTTS Mini 1", 180000, () => isChildAlive(neuttsMiniChild));
  } catch (e) {
    addLog("ERRO", `Não foi possível iniciar NeuTTS Mini 1: ${e.message}`);
    return false;
  }
}

let zonos3MiniChild = null;
let zonos3MiniStartup;

function startZonos3MiniServerIfSelected() {
  if (String(getConfig().ttsProvider || "kokoro").toLowerCase() !== "zonos3-mini") return Promise.resolve(false);
  if (!zonos3MiniStartup) {
    zonos3MiniStartup = startZonos3Mini().finally(() => { zonos3MiniStartup = null; });
  }
  return zonos3MiniStartup;
}

async function startZonos3Mini() {
  const model = getTtsModelInfo("zonos3-mini");
  const config = getConfig();
  const url = config[model.configUrlKey] || model.defaultUrl;
  try {
    if (await isEndpointHealthy(url)) return waitForHealth(url, model.shortLabel, 15000);
    if (!isChildAlive(zonos3MiniChild)) {
      if (!await zonos3MiniSetup.ensureZonos3MiniInstalled(addLog)) {
        throw new Error("Servidor Python não encontrado.");
      }
      const latest = getConfig();
      if (String(latest.ttsProvider || "").toLowerCase() !== model.id) return false;
      const env = {
        ...process.env,
        PYTHONUTF8: "1",
        PYTHONUNBUFFERED: "1",
        ZONOS3_MINI_DEVICE: String(latest[model.configGpuKey] || "auto"),
        ZONOS3_MINI_PORT: new URL(url).port || "8885"
      };
      const cfgToken = String(latest.hfToken || "").trim();
      if (cfgToken) {
        env.HF_TOKEN = cfgToken;
        env.HUGGINGFACE_HUB_TOKEN = cfgToken;
      }
      addLog("VOZ", `Iniciando ${model.shortLabel} e aguardando carregamento do modelo...`);
      const child = spawn(zonos3MiniSetup.PY_EXE, [zonos3MiniSetup.SERVER_SCRIPT], {
        cwd: zonos3MiniSetup.ENGINE_DIR,
        env,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"]
      });
      zonos3MiniChild = child;
      const cleanup = () => { if (isChildAlive(child)) child.kill(); };
      process.once("exit", cleanup);
      child.stdout.on("data", (chunk) => {
        const lines = chunk.toString().split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        for (const line of lines) addLog("VOZ", line);
      });
      child.stderr.on("data", (chunk) => {
        const lines = chunk.toString().split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        for (const line of lines) {
          if (!line.includes("UserWarning") && !line.includes("FutureWarning")) {
            addLog("VOZ", `[ZONOS3Mini] ${line.slice(0, 500)}`);
          }
        }
      });
      child.on("error", (error) => addLog("ERRO", `Falha ao executar ${model.shortLabel}: ${error.message}`));
      child.once("close", (code, signal) => {
        addLog(code === 0 ? "VOZ" : "ERRO", `[${model.shortLabel}] Processo encerrado (code=${code}, signal=${signal || "none"}).`);
        if (zonos3MiniChild === child) zonos3MiniChild = null;
        process.off("exit", cleanup);
      });
    }
    return await waitForHealth(url, model.shortLabel, 900000, () => isChildAlive(zonos3MiniChild));
  } catch (error) {
    addLog("ERRO", `Não foi possível iniciar ${model.shortLabel}: ${error.message}`);
    return false;
  }
}

module.exports = {
  waitForHealth,
  isEndpointHealthy,
  isChildAlive,
  startKokoroServerIfInstalled,
  startChatterboxServerIfSelected,
  startChatterboxMultilingualIfSelected,
  startNeuTtsMiniServerIfSelected,
  startZonos3MiniServerIfSelected
};
