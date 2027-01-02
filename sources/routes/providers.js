/**
 * routes/providers.js
 * Rotas de provedores LLM/GPU (LM Studio) e motores TTS (Kokoro-82M, Chatterbox Turbo, teste de voz).
 */

const fs = require("fs");
const path = require("path");
const { speakElenaReply, streamElenaReply } = require("../voice-engine");
const { writeTtsEvent } = require("../tts-stream");
const lmGpu = require("../lmstudio-gpu");
const {
  getAllTtsModels,
  getTtsModelInfo,
  getTtsModelsCatalog,
  getAllTtsLanguages,
  normalizeTtsLanguage
} = require("../tts-models");
const { listKokoroCudaDevices } = require("../kokoro-setup");
const { getAllLlmProviders, listLlmProviderModels } = require("../providers/llm/registry");
const { saveCustomZeroShotVoice, VoiceStoreError } = require("../tts-voices-store");
const { getConfig, saveConfig, addLog } = require("../config-store");
const {
  startKokoroServerIfInstalled,
  startChatterboxServerIfSelected,
  startChatterboxMultilingualIfSelected,
  startNeuTtsMiniServerIfSelected,
  startZonos3MiniServerIfSelected
} = require("../tts-servers");

module.exports = async function handleProviderRoutes(req, res, url) {
  const config = getConfig();
  // API: LM Studio GPUs & Modelos GGUF locais
  if (url.pathname === "/api/lmstudio/devices" && req.method === "GET") {
    const devRes = await lmGpu.listDevices();
    const models = lmGpu.listLocalGgufModels();
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({
      ...devRes,
      models,
      selectedGpu: config.lmstudioGpu || "app",
      selectedGgufPath: config.lmstudioGgufPath || "",
      managed: lmGpu.getManagedInfo()
    }));
    return true;
  }

  if (url.pathname === "/api/lmstudio/gpu" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", async () => {
      try {
        const data = JSON.parse(body || "{}");
        const deviceId = String(data.deviceId || "app").trim();
        const modelPath = String(data.modelPath || "").trim();

        if (deviceId === "app" || !deviceId) {
          lmGpu.stopGpuServer();
          saveConfig({
            lmstudioGpu: "app",
            lmstudioUrl: "http://127.0.0.1:1234"
          });
          addLog("CONFIG", "LM Studio configurado para usar o app padrão (http://127.0.0.1:1234).");
          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: true, lmstudioUrl: "http://127.0.0.1:1234", message: "Usando servidor do LM Studio App (porta 1234)." }));
          return true;
        }

        const started = await lmGpu.startOnGpu(deviceId, modelPath, 1235, addLog);
        saveConfig({
          lmstudioGpu: deviceId,
          lmstudioGgufPath: modelPath,
          lmstudioUrl: started.url,
          lmstudioModel: "auto"
        });
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({
          ok: true,
          lmstudioUrl: started.url,
          message: `Modelo carregado na GPU ${deviceId} (porta 1235)!`
        }));
      } catch (e) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    });
    return true;
  }

  // API: Registro de modelos TTS (idiomas, vozes, tags, descricao, GPU e auto-setup)
  if (url.pathname === "/api/tts/models" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({
      ok: true,
      active: config.ttsProvider || "kokoro",
      activeLanguage: normalizeTtsLanguage(config.ttsLanguage || "pt-br"),
      languages: getAllTtsLanguages(),
      models: getTtsModelsCatalog()
    }));
    return true;
  }

  // API: Catálogo de provedores LLM registrados (Strategy + Registry)
  if (url.pathname === "/api/llm/models" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, active: config.provider || "lmstudio", providers: getAllLlmProviders() }));
    return true;
  }

  // API: Lista modelos disponíveis para um provedor LLM (Groq / OpenAI)
  if (url.pathname === "/api/llm/provider-models" && (req.method === "GET" || req.method === "POST")) {
    if (req.method === "GET") {
      try {
        const provider = String(url.searchParams.get("provider") || "").trim().toLowerCase();
        const scope = String(url.searchParams.get("scope") || "conversation").trim().toLowerCase();
        const result = await listLlmProviderModels(config, { provider, scope });
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify(result));
      } catch (e) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
      return true;
    }

    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", async () => {
      try {
        const payload = JSON.parse(body || "{}");
        const provider = String(payload.provider || "").trim().toLowerCase();
        const scope = String(payload.scope || "conversation").trim().toLowerCase();
        const apiKey = typeof payload.apiKey === "string" ? payload.apiKey : "";
        const result = await listLlmProviderModels(config, { provider, scope, apiKey });
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify(result));
      } catch (e) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    });
    return true;
  }

  // API: Listar GPUs disponíveis para o Chatterbox Turbo (CUDA + CPU)
  if (url.pathname === "/api/chatterbox/devices" && req.method === "GET") {
    const baseUrl = String(config.chatterboxUrl || "http://127.0.0.1:8881").replace(/\/+$/, "");
    let devices = [
      { id: "auto", label: "Automático (CUDA se disponível, senão CPU)" },
      { id: "cuda:0", label: "CUDA 0 (GPU NVIDIA)" },
      { id: "cpu", label: "CPU (Processador — Lento)" }
    ];
    let activeDevice = config.chatterboxGpu || "auto";
    let online = false;
    try {
      const cbRes = await fetch(`${baseUrl}/devices`, { signal: AbortSignal.timeout(2500) });
      if (cbRes.ok) {
        const cbData = await cbRes.json();
        if (Array.isArray(cbData.devices) && cbData.devices.length > 0) devices = cbData.devices;
        if (cbData.activeDevice) activeDevice = cbData.activeDevice;
        online = true;
      }
    } catch (e) {}
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, online, activeDevice, selectedGpu: config.chatterboxGpu || "auto", devices }));
    return true;
  }

  // API: Aplicar e salvar GPU do Chatterbox Turbo
  if (url.pathname === "/api/chatterbox/gpu" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", async () => {
      try {
        const payload = JSON.parse(body || "{}");
        const device = String(payload.device || "auto").trim();
        saveConfig({ chatterboxGpu: device });
        const baseUrl = String(config.chatterboxUrl || "http://127.0.0.1:8881").replace(/\/+$/, "");
        let used = device;
        try {
          const cbRes = await fetch(`${baseUrl}/device`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ device }),
            signal: AbortSignal.timeout(30000)
          });
          const cbData = await cbRes.json();
          if (!cbRes.ok || !cbData.ok) throw new Error(cbData.error || `HTTP ${cbRes.status}`);
          used = cbData.device || device;
        } catch (cbErr) {
          addLog("AVISO", `GPU do Chatterbox Turbo salva (${device}), será usada ao iniciar o motor: ${cbErr.message}`);
        }
        addLog("VOZ", `Dispositivo do Chatterbox Turbo alterado para [${used}] e salvo nas configurações!`);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, device: used, message: `Chatterbox Turbo configurado para [${used}] e salvo!` }));
      } catch (e) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    });
    return true;
  }

  const multilingual = getTtsModelInfo("chatterbox-multilingual");
  if (url.pathname === "/api/chatterbox-multilingual/devices" && req.method === "GET") {
    const baseUrl = String(config[multilingual.configUrlKey] || multilingual.defaultUrl).replace(/\/+$/, "");
    const selectedGpu = config[multilingual.configGpuKey] || "auto";
    let activeDevice = null;
    let devices;
    try {
      const upstream = await fetch(`${baseUrl}/devices`, { signal: AbortSignal.timeout(2000) });
      if (upstream.ok) {
        const data = await upstream.json();
        if (Array.isArray(data.devices)) devices = data.devices;
        activeDevice = data.activeDevice || null;
      }
    } catch {}
    devices ??= [...await listKokoroCudaDevices(), { id: "cpu", label: "CPU (Processador)" }];
    devices.unshift({ id: "auto", label: "Automático (CUDA se disponível, senão CPU)" });
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, online: Boolean(activeDevice), activeDevice, selectedGpu, devices }));
    return true;
  }

  if (url.pathname === "/api/chatterbox-multilingual/gpu" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => { body += chunk; });
    req.on("end", async () => {
      let status = 400;
      try {
        const device = String(JSON.parse(body || "{}").device || "auto").trim().toLowerCase();
        if (!/^(auto|cpu|cuda:\d+)$/.test(device)) throw new Error("Dispositivo inválido.");
        const baseUrl = String(config[multilingual.configUrlKey] || multilingual.defaultUrl).replace(/\/+$/, "");
        const health = await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(2000) }).catch(() => null);
        let activeDevice = null;
        if (health?.ok) {
          status = 503;
          const upstream = await fetch(`${baseUrl}/device`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ device }), signal: AbortSignal.timeout(120000)
          });
          const data = await upstream.json();
          if (!upstream.ok || !data.ok) throw new Error(data.error || `HTTP ${upstream.status}`);
          activeDevice = data.device;
        }
        saveConfig({ [multilingual.configGpuKey]: device });
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, selectedGpu: device, activeDevice, applied: Boolean(activeDevice),
          message: activeDevice ? `Dispositivo ativo: ${activeDevice}.` : `Dispositivo ${device} salvo para a próxima inicialização do motor.` }));
      } catch (error) {
        addLog("ERRO", `${multilingual.shortLabel}: ${error.message}`);
        res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: error.message }));
      }
    });
    return true;
  }

  const zonos3Mini = getTtsModelInfo("zonos3-mini");
  if (url.pathname === "/api/zonos3-mini/devices" && req.method === "GET") {
    const baseUrl = String(config[zonos3Mini.configUrlKey] || zonos3Mini.defaultUrl).replace(/\/+$/, "");
    const selectedGpu = config[zonos3Mini.configGpuKey] || "auto";
    let activeDevice = null;
    let devices;
    try {
      const upstream = await fetch(`${baseUrl}/devices`, { signal: AbortSignal.timeout(2000) });
      if (upstream.ok) {
        const data = await upstream.json();
        if (Array.isArray(data.devices)) devices = data.devices;
        activeDevice = data.activeDevice || null;
      }
    } catch {}
    devices ??= [...await listKokoroCudaDevices(), { id: "cpu", label: "CPU (Processador)" }];
    devices.unshift({ id: "auto", label: "Automático (CUDA se disponível, senão CPU)" });
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, online: Boolean(activeDevice), activeDevice, selectedGpu, devices }));
    return true;
  }

  if (url.pathname === "/api/zonos3-mini/gpu" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => { body += chunk; });
    req.on("end", async () => {
      let status = 400;
      try {
        const device = String(JSON.parse(body || "{}").device || "auto").trim().toLowerCase();
        if (!/^(auto|cpu|cuda:\d+)$/.test(device)) throw new Error("Dispositivo inválido.");
        const baseUrl = String(config[zonos3Mini.configUrlKey] || zonos3Mini.defaultUrl).replace(/\/+$/, "");
        const health = await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(2000) }).catch(() => null);
        let activeDevice = null;
        if (health?.ok) {
          status = 503;
          const upstream = await fetch(`${baseUrl}/device`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ device }), signal: AbortSignal.timeout(120000)
          });
          const data = await upstream.json();
          if (!upstream.ok || !data.ok) throw new Error(data.error || `HTTP ${upstream.status}`);
          activeDevice = data.device;
        }
        saveConfig({ [zonos3Mini.configGpuKey]: device });
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, selectedGpu: device, activeDevice, applied: Boolean(activeDevice),
          message: activeDevice ? `Dispositivo ativo: ${activeDevice}.` : `Dispositivo ${device} salvo para a próxima inicialização do motor.` }));
      } catch (error) {
        addLog("ERRO", `${zonos3Mini.shortLabel}: ${error.message}`);
        res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: error.message }));
      }
    });
    return true;
  }

  // API: Listar os dispositivos do Kokoro e as GPUs CUDA disponíveis para instalação
  if (url.pathname === "/api/kokoro/devices" && req.method === "GET") {
    const baseUrl = String(config.kokoroUrl || "http://127.0.0.1:8880").replace(/\/+$/, "");
    let devices = [{ id: "cpu", label: "CPU (Processador — Padrão)" }];
    let activeDevice = null;
    let online = false;
    try {
      const kRes = await fetch(`${baseUrl}/devices`, { signal: AbortSignal.timeout(2500) });
      if (kRes.ok) {
        const kData = await kRes.json();
        if (Array.isArray(kData.devices) && kData.devices.length > 0) devices = kData.devices;
        if (kData.activeDevice) activeDevice = kData.activeDevice;
        online = true;
      }
    } catch (e) {}
    if (!online) {
      try {
        const lmInfo = await lmGpu.listDevices();
        (lmInfo.devices || []).forEach((d, idx) => {
          devices.push({ id: `dml:${idx}`, label: `GPU ${idx}: ${d.label}` });
        });
      } catch (e) {}
    }
    for (const device of await listKokoroCudaDevices()) {
      if (!devices.some(entry => entry.id === device.id)) devices.push(device);
    }
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, online, activeDevice, selectedGpu: config.kokoroGpu || "cpu", devices }));
    return true;
  }

  // API: Aplicar e salvar GPU para o Kokoro-TTS
  if (url.pathname === "/api/kokoro/gpu" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", async () => {
      try {
        const payload = JSON.parse(body || "{}");
        const device = String(payload.device || "cpu").trim();
        if (!/^(cpu|(?:cuda|dml):\d+)$/.test(device)) throw new Error("Dispositivo Kokoro inválido.");
        saveConfig({ kokoroGpu: device });
        const baseUrl = String(config.kokoroUrl || "http://127.0.0.1:8880").replace(/\/+$/, "");
        let used = device;
        try {
          const kRes = await fetch(`${baseUrl}/device`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ device }),
            signal: AbortSignal.timeout(20000)
          });
          const kData = await kRes.json();
          if (!kRes.ok || !kData.ok) {
            throw new Error(kData.error || `HTTP ${kRes.status}`);
          }
          used = kData.device || device;
        } catch (kErr) {
          const message = `Dispositivo [${device}] salvo. Reinicie o Bridge para aplicá-lo. ${kErr.message}`;
          addLog("AVISO", message);
          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: true, device, applied: false, message }));
          return;
        }
        addLog("VOZ", `Dispositivo do Kokoro-TTS alterado para [${used}] e salvo nas configurações!`);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, device: used, applied: true, message: `Kokoro-TTS configurado para [${used}] e salvo!` }));
      } catch (e) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    });
    return true;
  }

  // API: Listar vozes, idiomas e presets do motor TTS selecionado/ativo (seguindo contrato AGENTS.md §5.1)
  if (url.pathname === "/api/voices" && req.method === "GET") {
    const requestedProvider = String(url.searchParams.get("provider") || "").trim().toLowerCase();
    const activeProvider = requestedProvider || String(config.ttsProvider || "kokoro").toLowerCase();
    const modelInfo = getTtsModelInfo(activeProvider);

    let voices = modelInfo.getSupportedVoices();
    let engineOnline = false;
    const engineUrl = modelInfo.resolveUrl(config);

    if (engineUrl) {
      try {
        const vRes = await fetch(`${engineUrl}/voices`, { signal: AbortSignal.timeout(2500) });
        if (vRes.ok) {
          const vData = await vRes.json();
          if (Array.isArray(vData.voices) && vData.voices.length > 0) {
            const onlineVoices = vData.voices.map((v) => (typeof v === "string" ? v : v.id)).filter(Boolean);
            const merged = [...voices];
            const seen = new Set(merged);
            for (const voiceId of onlineVoices) {
              if (!seen.has(voiceId)) {
                seen.add(voiceId);
                merged.push(voiceId);
              }
            }
            voices = merged.length > 0 ? merged : onlineVoices;
            engineOnline = true;
          }
        }
      } catch (e) {}
    } else {
      engineOnline = true;
    }

    const modelLanguages = Array.isArray(modelInfo?.languages) && modelInfo.languages.length > 0
      ? modelInfo.languages
      : ["pt-br"];
    const preferredLang = normalizeTtsLanguage(config.ttsLanguage || "pt-br");
    const defaultLang = modelInfo.supportsLanguage(preferredLang)
      ? preferredLang
      : (modelLanguages.includes("pt-br") ? "pt-br" : modelLanguages[0]);
    const defaultVoice = modelInfo.getDefaultVoice({ language: defaultLang });
    const presets = [
      { id: "custom", label: "Personalizado (Livre)", voice: defaultVoice || voices[0] || "default", pitch: 1.00, lang: defaultLang }
    ];

    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({
      ok: true,
      activeProvider: modelInfo.id,
      activeLanguage: preferredLang,
      engineOnline,
      kokoroOnline: modelInfo.id === "kokoro" ? engineOnline : false,
      supportsZeroShotCloning: Boolean(modelInfo.supportsZeroShotCloning),
      languages: modelLanguages,
      voices,
      presets
    }));
    return true;
  }

  // API: Salvar nova voz zero-shot permanente (.wav em resources/voices/)
  if (url.pathname === "/api/voices/clone" && req.method === "POST") {
    const MAX_JSON_BODY_BYTES = 22 * 1024 * 1024;
    let body = "";
    let bodyBytes = 0;
    let tooLarge = false;
    req.on("data", (chunk) => {
      if (tooLarge) return;
      bodyBytes += chunk.length;
      if (bodyBytes > MAX_JSON_BODY_BYTES) {
        tooLarge = true;
        return;
      }
      body += chunk.toString("utf8");
    });
    req.on("end", () => {
      if (tooLarge) {
        res.writeHead(413, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: "Arquivo de áudio muito grande (limite: 15 MB)." }));
        return;
      }
      try {
        const payload = body.trim() ? JSON.parse(body) : {};
        const requestedProvider = payload.provider ? String(payload.provider).trim().toLowerCase() : "";
        if (requestedProvider) {
          const targetModel = getTtsModelInfo(requestedProvider);
          if (!targetModel?.supportsZeroShotCloning) {
            res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({
              ok: false,
              error: `O motor TTS "${targetModel?.shortLabel || requestedProvider}" não suporta clonagem de voz zero-shot.`
            }));
            return;
          }
        }
        const rawBase64 = String(payload.audioBase64 || "").replace(/^data:audio\/[^;]+;base64,/i, "").trim();
        if (!rawBase64) {
          throw new VoiceStoreError("Envie o áudio de referência da voz.", 400);
        }
        const wavBuffer = Buffer.from(rawBase64, "base64");
        const builtinVoices = getAllTtsModels().flatMap((m) => (Array.isArray(m.voices) ? m.voices : []));
        const saved = saveCustomZeroShotVoice({
          name: payload.name,
          wavBuffer,
          builtinVoices
        });
        addLog("VOZ", `Nova voz zero-shot salva permanentemente: [${saved.id}] (${saved.file}, ${(saved.sizeBytes / 1024).toFixed(1)} KB)`);
        res.writeHead(201, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({
          ok: true,
          voice: { id: saved.id, file: saved.file, sizeBytes: saved.sizeBytes },
          message: `Voz "${saved.id}" salva permanentemente no Bridge!`
        }));
      } catch (err) {
        const statusCode = err?.statusCode || 400;
        res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return true;
  }

  // API: Teste de Voz (Clarice padrão ou Voz/Frase Customizada)
  if (url.pathname === "/api/test-voice" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", async () => {
      try {
        const payload = body.trim() ? JSON.parse(body) : {};
        const sampleLine = (payload.text && String(payload.text).trim())
          ? String(payload.text).trim()
          : "Alô? Tem alguém me ouvindo na 102.2 MHz? Meu nome é Clarice, eu tenho doze anos e fiquei sozinha na minha casa em Irvington, perto da minha casa na árvore! Tem monstros lá fora, vem me resgatar por favor!";
        const commMode = payload.mode === "FACE_TO_FACE" ? "FACE_TO_FACE" : "RADIO";
        const activeTts = String(config.ttsProvider || "kokoro").toLowerCase();
        const activeModel = getTtsModelInfo(activeTts);
        const langCode = normalizeTtsLanguage(payload.lang || config.ttsLanguage || "pt-br");
        const selectedLang = langCode.startsWith("en") ? "EN" : (langCode.startsWith("es") ? "ES" : "PT");
        const sampleCtx = {
          communicationMode: commMode,
          selectedLanguage: selectedLang,
          stage: "STAGE_1_HOUSE_JOURNEY",
          urgencyLevel: "MODERADA",
          radioBatteryPercent: 78
        };

        const presetMap = {
          clementine: { id: "survivor_clementine_01", fullname: "Clarice", age: 12, gender: "female" },
          kenny: { id: "survivor_kenny_01", fullname: "Kenny", age: 50, gender: "male" },
          rick: { id: "survivor_rick_01", fullname: "Rick", age: 45, gender: "male" },
          glenn: { id: "survivor_glenn_01", fullname: "Glenn", age: 28, gender: "male" },
          maggie: { id: "survivor_maggie_01", fullname: "Maggie", age: 27, gender: "female" }
        };
        const selectedVoice = payload.voice ? String(payload.voice).trim() : "";
        const maleNamedVoices = new Set([
          "rafael", "oscar", "diego", "louis", "jonas", "felix", "marco", "kenji", "junho", "wei", "hao",
          "thiago", "wyatt", "cillian", "jett", "rupert", "thaddeus", "rodrigo", "gaspard", "wolfgang",
          "lorenzo", "minjun", "haoran", "arjun", "chaitanya"
        ]);
        const isMaleVoice = /^[a-z]m_/i.test(selectedVoice) || maleNamedVoices.has(selectedVoice.toLowerCase());
        const resolvedVoice = activeModel.resolveVoice({
          voice: selectedVoice,
          language: langCode,
          gender: isMaleVoice ? "male" : "female"
        });
        const survivor = payload.preset && presetMap[payload.preset]
          ? presetMap[payload.preset]
          : {
              id: "custom_voice_test",
              fullname: resolvedVoice || "NPC",
              age: 30,
              gender: isMaleVoice ? "male" : "female",
              voice: resolvedVoice
            };
        const aiMeta = { language: langCode };
        if (selectedVoice) aiMeta.voice = resolvedVoice;
        if (payload.pitch !== undefined && payload.pitch !== null && payload.pitch !== "") {
          aiMeta.pitchFactor = Number(payload.pitch);
        }
        if (payload.speed !== undefined && payload.speed !== null && payload.speed !== "") {
          aiMeta.speed = Number(payload.speed);
        }

        if (activeTts === "neutts-mini") {
          await startNeuTtsMiniServerIfSelected(false);
        } else if (activeTts === "chatterbox-turbo") {
          await startChatterboxServerIfSelected();
        } else if (activeTts === multilingual.id) {
          await startChatterboxMultilingualIfSelected();
        } else if (activeTts === zonos3Mini.id) {
          await startZonos3MiniServerIfSelected();
        } else if (activeTts === "kokoro") {
          await startKokoroServerIfInstalled();
        }

        const voiceDesc = aiMeta.voice || resolvedVoice || (survivor ? survivor.fullname : "NPC");
        addLog("VOZ", `Testando voz [${voiceDesc}] (${commMode}, ${langCode}, pitch=${aiMeta.pitchFactor ?? "auto"}): "${sampleLine.slice(0, 70)}${sampleLine.length > 70 ? "..." : ""}"`);
        if (payload.stream === true) {
          if (res.destroyed) return;
          const abort = new AbortController();
          const onClose = () => abort.abort();
          res.once("close", onClose);
          try {
            for await (const event of streamElenaReply(config, sampleLine, sampleCtx, addLog, aiMeta, survivor, abort.signal)) {
              if (!res.headersSent) {
                res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" });
              }
              const data = event.type === "audio" ? { ...event, pcm: event.pcm.toString("base64") } : event;
              await writeTtsEvent(res, data, abort.signal);
            }
            res.end();
          } catch (error) {
            if (abort.signal.aborted) return;
            addLog("ERRO", `Falha no streaming TTS: ${error.message}`);
            if (res.headersSent) {
              res.end(JSON.stringify({ type: "error", error: error.message }) + "\n");
            } else {
              res.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
              res.end(JSON.stringify({ success: false, error: error.message }));
            }
          } finally {
            res.off("close", onClose);
          }
          return;
        }
        const vRes = await speakElenaReply(config, sampleLine, sampleCtx, addLog, aiMeta, survivor, {
          browserPlayback: payload.browserPlayback === true
        });
        if (!vRes || !vRes.ok) {
          res.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ success: false, error: vRes?.error || `Falha no TTS (${vRes?.reason || "desconhecido"}).`, voice: vRes }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(JSON.stringify({ success: true, voice: vRes, text: sampleLine }));
      } catch (err) {
        addLog("ERRO", `Erro no teste de voz: ${err.message}`);
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
    });
    return true;
  }
  return false;
};
