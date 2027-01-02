/**
 * routes/system.js
 * Rotas de status, configuração, teste rápido de geração de texto e logs.
 */

const fs = require("fs");
const path = require("path");
const { generateDialogue, generateRandomPhraseForNpc } = require("../ai-providers");
const lmGpu = require("../lmstudio-gpu");
const { getConfig, saveConfig, recentLogs, addLog } = require("../config-store");
const { getIpcStatus } = require("../ipc-bridge");
const { transcribeWavBuffer } = require("../stt-engine");
const { normalizeIsolationMode } = require("../voice-isolation");
const { processSttAudioPreview } = require("../stt-audio-preview");
const {
  startKokoroServerIfInstalled,
  startChatterboxServerIfSelected,
  startChatterboxMultilingualIfSelected,
  startNeuTtsMiniServerIfSelected,
  startZonos3MiniServerIfSelected
} = require("../tts-servers");
const { startWhisperServerIfSelected, startCohereSttServerIfSelected } = require("../stt-server");
const { CHARACTER_FIELD_MAP, initializeCharacterLlmConfig } = require("../providers/llm/character-config");
const {
  getAllTtsModels,
  getTtsModelInfo,
  normalizeTtsLanguage,
  isLanguageSupportedByModel
} = require("../tts-models");

const SECRET_FIELDS = ["geminiKey", "groqKey", "openaiKey", "characterGeminiKey", "characterGroqKey", "characterOpenaiKey", "hfToken"];
const ALLOWED_GEMINI_MODELS = [
  "gemini-2.5-flash-lite", "gemini-2.5-flash", "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite", "gemini-flash-lite-latest", "gemini-3.5-flash",
  "gemini-3.6-flash", "gemini-flash-latest"
];

function maskSecret(value) {
  const str = String(value || "").trim();
  if (!str) return "";
  if (str.length <= 10) return "...";
  return str.substring(0, 6) + "..." + str.slice(-4);
}

function sanitizeConfigUpdates(rawUpdates, currentConfig = {}) {
  const updates = { ...(rawUpdates || {}) };
  for (const field of SECRET_FIELDS) {
    const clearFlag = `clear_${field}`;
    if (updates[clearFlag] === true) {
      updates[field] = "";
      delete updates[clearFlag];
      continue;
    }
    delete updates[clearFlag];
    const val = updates[field];
    if (typeof val !== "string" || !val.trim() || val.includes("...")) {
      delete updates[field];
    } else {
      updates[field] = val.trim();
    }
  }

  if (updates.geminiModel !== undefined && !ALLOWED_GEMINI_MODELS.includes(String(updates.geminiModel))) {
    updates.geminiModel = "gemini-2.5-flash-lite";
  }
  if (updates.characterGeminiModel !== undefined && !ALLOWED_GEMINI_MODELS.includes(String(updates.characterGeminiModel))) {
    updates.characterGeminiModel = "gemini-2.5-flash-lite";
  }
  for (const field of ["llmMaxTokens", "characterLlmMaxTokens"]) {
    if (updates[field] !== undefined) {
      const maxTokens = Number(updates[field]);
      updates[field] = Number.isFinite(maxTokens) ? Math.max(128, Math.min(32768, Math.round(maxTokens))) : 1800;
    }
  }
  for (const field of ["llmTemperature", "characterLlmTemperature"]) {
    if (updates[field] !== undefined) {
      const temperature = Number(updates[field]);
      updates[field] = Number.isFinite(temperature) ? Math.round(Math.max(0, Math.min(2, temperature)) * 100) / 100 : 0.8;
    }
  }
  for (const field of ["llmTimeoutSec", "characterLlmTimeoutSec"]) {
    if (updates[field] !== undefined) {
      const timeoutSec = Number(updates[field]);
      updates[field] = Number.isFinite(timeoutSec) ? Math.max(5, Math.min(600, Math.round(timeoutSec))) : 60;
    }
  }
  for (const field of ["groqModel", "openaiModel", "characterGroqModel", "characterOpenaiModel", "characterOllamaUrl", "characterOllamaModel", "characterLmstudioUrl", "characterLmstudioModel"]) {
    if (updates[field] !== undefined) updates[field] = String(updates[field] || "").trim();
  }
  if (updates.characterProvider !== undefined && !["same", "gemini", "groq", "openai", "ollama", "lmstudio"].includes(String(updates.characterProvider))) {
    updates.characterProvider = "same";
  }
  if (updates.sttProvider !== undefined && !["local", "gemini", "groq", "cohere"].includes(String(updates.sttProvider))) {
    updates.sttProvider = "local";
  }
  if (updates.sttLocalUrl !== undefined) {
    updates.sttLocalUrl = String(updates.sttLocalUrl || "http://127.0.0.1:8000/v1/audio/transcriptions").trim();
  }
  if (updates.chatterboxMultilingualGpu !== undefined) {
    const device = String(updates.chatterboxMultilingualGpu || "auto").trim().toLowerCase();
    if (!/^(auto|cpu|cuda:\d+)$/.test(device)) throw new Error("Dispositivo inválido para Chatterbox Multilingual.");
    updates.chatterboxMultilingualGpu = device;
  }
  if (updates.zonos3MiniGpu !== undefined) {
    const device = String(updates.zonos3MiniGpu || "auto").trim().toLowerCase();
    if (!/^(auto|cpu|cuda:\d+)$/.test(device)) throw new Error("Dispositivo inválido para ZONOS3-Mini.");
    updates.zonos3MiniGpu = device;
  }
  if (updates.cohereSttGpu !== undefined) {
    const requestedDevice = String(updates.cohereSttGpu || "auto").trim().toLowerCase();
    updates.cohereSttGpu = /^(auto|cpu|cuda(?::\d+)?)$/.test(requestedDevice)
      ? (requestedDevice === "cuda" ? "cuda:0" : requestedDevice)
      : "auto";
  }
  if (updates.sttVoiceIsolation !== undefined) {
    updates.sttVoiceIsolation = normalizeIsolationMode(updates.sttVoiceIsolation);
  }
  if (updates.ttsLanguage !== undefined) {
    updates.ttsLanguage = normalizeTtsLanguage(updates.ttsLanguage);
  }
  if (updates.ttsProvider !== undefined) {
    const requestedTts = String(updates.ttsProvider || "").trim().toLowerCase();
    const known = getAllTtsModels().some((model) => model.id === requestedTts);
    if (!known && requestedTts !== "auto") {
      throw new Error(`Motor TTS inválido: ${updates.ttsProvider}`);
    }
    updates.ttsProvider = requestedTts === "auto" ? "kokoro" : requestedTts;
  }
  const effectiveLang = normalizeTtsLanguage(updates.ttsLanguage ?? currentConfig.ttsLanguage ?? "pt-br");
  const effectiveTts = String(updates.ttsProvider ?? currentConfig.ttsProvider ?? "kokoro").toLowerCase();
  const effectiveModel = getTtsModelInfo(effectiveTts);
  if (!isLanguageSupportedByModel(effectiveModel, effectiveLang)) {
    if (updates.ttsProvider !== undefined) {
      throw new Error(`O motor TTS "${effectiveModel.shortLabel}" não suporta o idioma "${effectiveLang}".`);
    }
    const fallbackModel = getAllTtsModels().find((model) => isLanguageSupportedByModel(model, effectiveLang));
    if (fallbackModel) updates.ttsProvider = fallbackModel.id;
  }
  if (updates.llmActionSwitches !== undefined) {
    const knownActions = new Set(["CUT_TREES", "GATHER", "LOOT_HOUSE", "FISH", "EAT", "DRINK", "IDLE", "TREAT_INJURIES"]);
    const incoming = updates.llmActionSwitches && typeof updates.llmActionSwitches === "object" && !Array.isArray(updates.llmActionSwitches)
      ? updates.llmActionSwitches
      : {};
    const switches = { ...(currentConfig.llmActionSwitches || {}) };
    for (const [id, enabled] of Object.entries(incoming)) {
      if (knownActions.has(id) && typeof enabled === "boolean") switches[id] = enabled;
    }
    updates.llmActionSwitches = switches;
  }

  const hfTokenChanged = typeof updates.hfToken === "string" && updates.hfToken !== (currentConfig.hfToken || "");
  const sttUrlChanged = updates.sttLocalUrl !== undefined && updates.sttLocalUrl !== currentConfig.sttLocalUrl;
  const cohereSttDeviceChanged = updates.cohereSttGpu !== undefined && updates.cohereSttGpu !== (currentConfig.cohereSttGpu || "auto");
  return { updates, hfTokenChanged, sttUrlChanged, cohereSttDeviceChanged };
}

async function syncTtsDeviceIfRunning(modelInfo, nextCfg) {
  if (!modelInfo?.supportsGpu || !modelInfo?.configGpuKey) return;
  const baseUrl = modelInfo.resolveUrl(nextCfg);
  if (!baseUrl) return;
  const device = String(nextCfg[modelInfo.configGpuKey] || "auto").trim();
  try {
    const health = await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(1500) }).catch(() => null);
    if (!health?.ok) return;
    const res = await fetch(`${baseUrl}/device`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ device }),
      signal: AbortSignal.timeout(120000)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
    addLog("VOZ", `Dispositivo do ${modelInfo.shortLabel} atualizado para [${data.device || device}].`);
  } catch (err) {
    addLog("AVISO", `GPU [${device}] do ${modelInfo.shortLabel} salva para o próximo início: ${err.message}`);
  }
}

async function handleSystemRoutes(req, res, url) {
  const config = getConfig();
  // API: Status
  if (url.pathname === "/api/status" && req.method === "GET") {
    const ipc = getIpcStatus();
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({
      status: "online",
      zomboidDetected: ipc.zomboidDetected,
      zomboidProcAlive: ipc.zomboidProcAlive,
      zomboidLuaDir: ipc.activeIpcDir,
      activeIpcDir: ipc.activeIpcDir,
      watchedIpcDirs: ipc.watchedIpcDirs,
      isProcessing: ipc.isProcessing,
      uptimeSec: Math.round(process.uptime()),
      provider: config.provider,
      hasGeminiKey: !!config.geminiKey,
      hasGroqKey: !!config.groqKey,
      hasOpenaiKey: !!config.openaiKey
    }));
    return true;
  }

  // API: Config
  if (url.pathname === "/api/config") {
    if (req.method === "GET") {
      // Mascara as chaves para seguranca na exibicao
      const safeConfig = {
        ...config,
        geminiKey: maskSecret(config.geminiKey),
        groqKey: maskSecret(config.groqKey),
        openaiKey: maskSecret(config.openaiKey),
        hfToken: maskSecret(config.hfToken),
        hasGeminiKey: Boolean(String(config.geminiKey || "").trim()),
        hasGroqKey: Boolean(String(config.groqKey || "").trim()),
        hasOpenaiKey: Boolean(String(config.openaiKey || "").trim()),
        hasHfToken: Boolean(String(config.hfToken || "").trim())
      };
      const characterConfigSource = config.characterLlmConfigInitialized ? config : Object.fromEntries(
        Object.entries(CHARACTER_FIELD_MAP).map(([sharedField, characterField]) => [characterField, config[sharedField]])
      );
      safeConfig.characterGeminiKey = maskSecret(characterConfigSource.characterGeminiKey);
      safeConfig.characterGroqKey = maskSecret(characterConfigSource.characterGroqKey);
      safeConfig.characterOpenaiKey = maskSecret(characterConfigSource.characterOpenaiKey);
      safeConfig.hasCharacterGeminiKey = Boolean(String(characterConfigSource.characterGeminiKey || "").trim());
      safeConfig.hasCharacterGroqKey = Boolean(String(characterConfigSource.characterGroqKey || "").trim());
      safeConfig.hasCharacterOpenaiKey = Boolean(String(characterConfigSource.characterOpenaiKey || "").trim());
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(safeConfig));
      return true;
    }

    if (req.method === "POST") {
      let body = "";
      req.on("data", chunk => body += chunk);
      req.on("end", () => {
        try {
          const parsed = JSON.parse(body);
          let { updates, hfTokenChanged, sttUrlChanged, cohereSttDeviceChanged } = sanitizeConfigUpdates(parsed, config);
          updates = initializeCharacterLlmConfig(updates, config);

          const prevCfg = { ...config };
          saveConfig(updates);
          const nextCfg = getConfig();
          const nextTts = String(nextCfg.ttsProvider || "kokoro").toLowerCase();
          const nextTtsModel = getTtsModelInfo(nextTts);
          if (nextTts === "chatterbox-turbo") {
            startChatterboxServerIfSelected();
          } else if (nextTts === "chatterbox-multilingual") {
            startChatterboxMultilingualIfSelected();
          } else if (nextTts === "neutts-mini") {
            startNeuTtsMiniServerIfSelected(hfTokenChanged);
          } else if (nextTts === "zonos3-mini") {
            startZonos3MiniServerIfSelected();
          } else if (nextTts === "kokoro") {
            startKokoroServerIfInstalled();
          }
          if (nextTtsModel?.supportsGpu && nextTtsModel?.configGpuKey && nextCfg[nextTtsModel.configGpuKey] !== prevCfg[nextTtsModel.configGpuKey]) {
            void syncTtsDeviceIfRunning(nextTtsModel, nextCfg);
          }
          if (String(nextCfg.sttProvider || "local").toLowerCase() === "local") {
            startWhisperServerIfSelected(sttUrlChanged);
          } else if (String(nextCfg.sttProvider || "").toLowerCase() === "cohere") {
            startCohereSttServerIfSelected(cohereSttDeviceChanged).catch((error) => addLog("ERRO", `Cohere STT local falhou ao iniciar: ${error.message}`));
          }
          addLog("CONFIG", `Configuração atualizada! Provedor: [${nextCfg.provider.toUpperCase()}] | TTS: [${nextTts.toUpperCase()}] | MaxTokens=${nextCfg.llmMaxTokens} | Temp=${nextCfg.llmTemperature} | Timeout=${nextCfg.llmTimeoutSec}s`);
          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ success: true, message: "Configuração salva com sucesso!" }));
        } catch (e) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: e.message }));
        }
      });
      return true;
    }
  }

  // API: Teste de Geração de Texto Aleatório com o Provedor Ativo
  if (url.pathname === "/api/test" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", async () => {
      try {
        addLog("TESTE", `Gerando frase aleatória de teste via [${config.provider.toUpperCase()}]...`);
        const phrase = await generateRandomPhraseForNpc(config, {
          name: "Sobrevivente",
          description: "Sobrevivente aleatório explorando Knox County no apocalipse zumbi de 1993.",
          lang: "pt-br",
          mode: "FACE_TO_FACE"
        });
        addLog("TESTE", `Sucesso! Frase gerada: "${phrase}"`);

        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ success: true, result: { reply: phrase } }));
      } catch (err) {
        addLog("ERRO", `Erro no teste de texto: ${err.message}`);
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
    });
    return true;
  }

  // Prévia de áudio do microfone do painel (WAV PCM 16-bit, sem persistência).
  if (url.pathname === "/api/stt-audio-preview" && req.method === "POST") {
    const chunks = [];
    const maxBytes = 8 * 1024 * 1024;
    let totalBytes = 0;
    let tooLarge = false;
    req.on("data", chunk => {
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        tooLarge = true;
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (tooLarge) {
        res.writeHead(413, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: "A gravação excedeu o limite de 8 MB." }));
        return;
      }
      try {
        const wavBuffer = Buffer.concat(chunks, totalBytes);
        const result = processSttAudioPreview(wavBuffer, url.searchParams.get("mode"));
        addLog("TESTE", `Prévia de áudio processada com supressão [${result.mode}]${result.mode === "off" ? "" : `, redução medida ${result.noiseReductionDb} dB`}.`);
        res.writeHead(200, {
          "Content-Type": "audio/wav",
          "Content-Length": String(result.wavBuffer.length),
          "Cache-Control": "no-store",
          "X-Stt-Preview-Mode": result.mode,
          "X-Stt-Preview-Noise-Reduction-Db": String(result.noiseReductionDb)
        });
        res.end(result.wavBuffer);
      } catch (err) {
        addLog("ERRO", `Falha na prévia de áudio STT: ${err.message}`);
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return true;
  }

  // Transcrição de áudio do microfone do painel (WAV 16 kHz mono).
  if (url.pathname === "/api/transcribe" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => {
      body += chunk;
      if (body.length > 8 * 1024 * 1024) req.destroy();
    });
    req.on("end", async () => {
      try {
        const payload = body ? JSON.parse(body) : {};
        const wavBuffer = Buffer.from(String(payload.audioBase64 || ""), "base64");
        if (wavBuffer.length < 1600) {
          res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "O segmento de áudio está vazio ou muito curto." }));
          return;
        }
        const result = await transcribeWavBuffer(getConfig(), wavBuffer);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({
          ok: true,
          transcript: result.transcript || "",
          provider: result.provider,
          voiceIsolation: result.voiceIsolation || null
        }));
      } catch (err) {
        addLog("ERRO", `Falha na transcrição do microfone do painel: ${err.message}`);
        res.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return true;
  }

  // API: Logs recentes
  if (url.pathname === "/api/logs" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(recentLogs));
    return true;
  }

  // API: Reiniciar servidor (compatível com node --watch no iniciar_servidor.bat)
  if (url.pathname === "/api/restart" && req.method === "POST") {
    addLog("CONFIG", "Reinicialização solicitada pelo painel web...");
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, message: "Reiniciando servidor..." }));
    setTimeout(() => {
      try {
        const entryFile = path.join(__dirname, "..", "server.js");
        const now = new Date();
        fs.utimesSync(entryFile, now, now);
      } catch (e) {
        process.exit(0);
      }
    }, 150);
    return true;
  }
  return false;
}

handleSystemRoutes.maskSecret = maskSecret;
handleSystemRoutes.sanitizeConfigUpdates = sanitizeConfigUpdates;

module.exports = handleSystemRoutes;
