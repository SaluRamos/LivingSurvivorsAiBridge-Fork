/**
 * Living Survivors AI - tts-servers.js
 * Inicialização automática e gerenciamento dos micro-serviços TTS locais (Kokoro-82M e Chatterbox Turbo).
 */

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const lmGpu = require("./lmstudio-gpu");
const { ensureKokoroInstalled } = require("./kokoro-setup");
const { ensureChatterboxInstalled } = require("./chatterbox-setup");
const { ensureQwen3Installed } = require("./qwen3-setup");
const ROOT_DIR = path.join(__dirname, "..");
const { getConfig, addLog } = require("./config-store");

let kokoroChild = null;

async function startKokoroServerIfInstalled() {
  const ttsMode = String(getConfig().ttsProvider || "kokoro").toLowerCase();
  if (ttsMode !== "kokoro" && ttsMode !== "auto") return;

  try {
    const ready = await ensureKokoroInstalled(addLog);
    if (!ready) return;
  } catch (setupErr) {
    addLog("AVISO", `Auto-download do Kokoro-82M falhou: ${setupErr.message}`);
    return;
  }

  const pyExe = path.join(ROOT_DIR, "kokoro-tts", ".venv", "Scripts", "python.exe");
  const script = path.join(ROOT_DIR, "kokoro-tts", "kokoro_server.py");
  const model = path.join(ROOT_DIR, "kokoro-tts", "models", "kokoro-v1.0.onnx");
  if (!fs.existsSync(pyExe) || !fs.existsSync(script) || !fs.existsSync(model)) return;

  try {
    kokoroChild = spawn(pyExe, [script], {
      cwd: path.join(ROOT_DIR, "kokoro-tts"),
      env: { ...process.env, KOKORO_DEVICE: String(getConfig().kokoroGpu || "cpu") },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    });
    kokoroChild.stdout.on("data", (d) => {
      const line = String(d || "").trim();
      if (line) addLog("VOZ", line);
    });
    kokoroChild.stderr.on("data", (d) => {
      const lines = String(d || "").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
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
    const kokoroUrl = getConfig().kokoroUrl || "http://127.0.0.1:8880";
    return await waitForHealth(kokoroUrl, "Kokoro-82M", 60000);
  } catch (e) {
    addLog("AVISO", `Não foi possível iniciar Kokoro-82M automaticamente: ${e.message}`);
    return false;
  }
}

let chatterboxChild = null;

async function waitForHealth(baseUrl, label, timeoutMs = 120000) {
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
    await new Promise(r => setTimeout(r, 1000));
  }
  addLog("ERRO", `${label} não respondeu em ${url} dentro de ${Math.round(timeoutMs / 1000)}s.`);
  return false;
}

async function startChatterboxServerIfSelected() {
  const ttsMode = String(getConfig().ttsProvider || "kokoro").toLowerCase();
  if (ttsMode !== "chatterbox-turbo") return false;
  if (chatterboxChild) {
    return waitForHealth(getConfig().chatterboxUrl || "http://127.0.0.1:8881", "Chatterbox Turbo", 15000);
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
  const cbUrl = getConfig().chatterboxUrl || "http://127.0.0.1:8881";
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
    return await waitForHealth(cbUrl, "Chatterbox Turbo", 120000);
  } catch (e) {
    addLog("AVISO", `Não foi possível iniciar Chatterbox Turbo: ${e.message}`);
    return false;
  }
}

let qwen3Child = null;

function isQwen3StartupNoise(line) {
  return (
    line === "********" ||
    /Warning:\s*flash-attn is not installed/i.test(line) ||
    /SoX could not be found/i.test(line) ||
    /If you do not have SoX/i.test(line) ||
    /sox\.sourceforge\.net/i.test(line) ||
    /If you do \(or think that you should\) have SoX/i.test(line) ||
    /^path variables\.$/i.test(line) ||
    /'sox'/i.test(line) ||
    /ou externo, um programa oper/i.test(line) ||
    /UserWarning|FutureWarning/i.test(line) ||
    /To support symlinks on Windows/i.test(line) ||
    /warnings\.warn\(message\)/i.test(line) ||
    /Xet Storage is enabled/i.test(line)
  );
}

async function startQwen3ServerIfSelected() {
  const ttsMode = String(getConfig().ttsProvider || "kokoro").toLowerCase();
  if (ttsMode !== "qwen3-tts") return false;
  if (qwen3Child) {
    return waitForHealth(getConfig().qwen3Url || "http://127.0.0.1:8882", "Qwen3-TTS 0.6B", 15000);
  }
  try {
    const ready = await ensureQwen3Installed(addLog);
    if (!ready) return false;
  } catch (setupErr) {
    addLog("ERRO", `Auto-instalação do Qwen3-TTS 0.6B falhou: ${setupErr.message}`);
    return false;
  }
  const pyExe = path.join(ROOT_DIR, "qwen3-tts", ".venv", "Scripts", "python.exe");
  const script = path.join(ROOT_DIR, "qwen3-tts", "qwen3_server.py");
  if (!fs.existsSync(pyExe) || !fs.existsSync(script)) return false;
  const q3Url = getConfig().qwen3Url || "http://127.0.0.1:8882";
  try {
    addLog("VOZ", "Iniciando Qwen3-TTS 0.6B e aguardando carregamento do modelo...");
    qwen3Child = spawn(pyExe, [script], {
      cwd: path.join(ROOT_DIR, "qwen3-tts"),
      env: { ...process.env, QWEN3_DEVICE: String(getConfig().qwen3Gpu || "auto") },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    });
    qwen3Child.stdout.on("data", (d) => {
      const lines = String(d || "").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      for (const line of lines) {
        if (!isQwen3StartupNoise(line)) addLog("VOZ", line);
      }
    });
    qwen3Child.stderr.on("data", (d) => {
      const lines = String(d || "").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      for (const line of lines) {
        if (!isQwen3StartupNoise(line)) {
          addLog("VOZ", `[Qwen3TTS] ${line.slice(0, 400)}`);
        }
      }
    });
    qwen3Child.on("exit", (code, signal) => {
      addLog(code === 0 ? "VOZ" : "ERRO", `[Qwen3TTS] Processo encerrado (code=${code}, signal=${signal || "none"}).`);
      qwen3Child = null;
    });
    process.on("exit", () => { if (qwen3Child && !qwen3Child.killed) try { qwen3Child.kill(); } catch (e) {} });
    return await waitForHealth(q3Url, "Qwen3-TTS 0.6B", 180000);
  } catch (e) {
    addLog("ERRO", `Não foi possível iniciar Qwen3-TTS 0.6B: ${e.message}`);
    return false;
  }
}

module.exports = {
  startKokoroServerIfInstalled,
  startChatterboxServerIfSelected,
  startQwen3ServerIfSelected
};
