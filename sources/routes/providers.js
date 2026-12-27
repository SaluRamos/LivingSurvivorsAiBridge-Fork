/**
 * routes/providers.js
 * Rotas de provedores LLM/GPU (LM Studio) e motores TTS (Kokoro-82M, Chatterbox Turbo, teste de voz).
 */

const fs = require("fs");
const path = require("path");
const { speakElenaReply } = require("../voice-engine");
const lmGpu = require("../lmstudio-gpu");
const { getAllTtsModels } = require("../tts-models");
const { getAllLlmProviders } = require("../providers/llm/registry");
const { getConfig, saveConfig, addLog } = require("../config-store");
const {
  startKokoroServerIfInstalled,
  startChatterboxServerIfSelected,
  startQwen3ServerIfSelected,
  startNeuTtsMiniServerIfSelected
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

  // API: Registro de modelos TTS (tags, descricao, GPU e auto-setup)
  if (url.pathname === "/api/tts/models" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, active: config.ttsProvider || "kokoro", models: getAllTtsModels() }));
    return true;
  }

  // API: Catálogo de provedores LLM registrados (Strategy + Registry)
  if (url.pathname === "/api/llm/models" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, active: config.provider || "lmstudio", providers: getAllLlmProviders() }));
    return true;
  }

  // API: Listar GPUs disponíveis para o Qwen3-TTS 0.6B (CUDA + CPU)
  if (url.pathname === "/api/qwen3/devices" && req.method === "GET") {
    const baseUrl = String(config.qwen3Url || "http://127.0.0.1:8882").replace(/\/+$/, "");
    let devices = [
      { id: "auto", label: "Automático (CUDA se disponível, senão CPU)" },
      { id: "cuda:0", label: "CUDA 0 (GPU NVIDIA)" },
      { id: "cpu", label: "CPU (Processador — Lento)" }
    ];
    let activeDevice = config.qwen3Gpu || "auto";
    let online = false;
    try {
      const q3Res = await fetch(`${baseUrl}/devices`, { signal: AbortSignal.timeout(2500) });
      if (q3Res.ok) {
        const q3Data = await q3Res.json();
        if (Array.isArray(q3Data.devices) && q3Data.devices.length > 0) devices = q3Data.devices;
        if (q3Data.activeDevice) activeDevice = q3Data.activeDevice;
        online = true;
      }
    } catch (e) {}
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, online, activeDevice, selectedGpu: config.qwen3Gpu || "auto", devices }));
    return true;
  }

  // API: Aplicar e salvar GPU do Qwen3-TTS 0.6B
  if (url.pathname === "/api/qwen3/gpu" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", async () => {
      try {
        const payload = JSON.parse(body || "{}");
        const device = String(payload.device || "auto").trim();
        saveConfig({ qwen3Gpu: device });
        const baseUrl = String(config.qwen3Url || "http://127.0.0.1:8882").replace(/\/+$/, "");
        let used = device;
        try {
          const q3Res = await fetch(`${baseUrl}/device`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ device }),
            signal: AbortSignal.timeout(30000)
          });
          const q3Data = await q3Res.json();
          if (!q3Res.ok || !q3Data.ok) throw new Error(q3Data.error || `HTTP ${q3Res.status}`);
          used = q3Data.device || device;
        } catch (q3Err) {
          addLog("AVISO", `GPU do Qwen3-TTS salva (${device}), será usada ao iniciar o motor: ${q3Err.message}`);
        }
        addLog("VOZ", `Dispositivo do Qwen3-TTS alterado para [${used}] e salvo nas configurações!`);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, device: used, message: `Qwen3-TTS configurado para [${used}] e salvo!` }));
      } catch (err) {
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err.message }));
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

  // API: Listar GPUs disponíveis para o Kokoro-TTS (DirectML + CPU)
  if (url.pathname === "/api/kokoro/devices" && req.method === "GET") {
    const baseUrl = String(config.kokoroUrl || "http://127.0.0.1:8880").replace(/\/+$/, "");
    let devices = [{ id: "cpu", label: "CPU (Processador — Padrão)" }];
    let activeDevice = config.kokoroGpu || "cpu";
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
          addLog("AVISO", `GPU do Kokoro salva (${device}), será usada ao iniciar o Kokoro: ${kErr.message}`);
        }
        addLog("VOZ", `Dispositivo do Kokoro-TTS alterado para [${used}] e salvo nas configurações!`);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, device: used, message: `Kokoro-TTS configurado para [${used}] e salvo!` }));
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
    const modelInfo = getAllTtsModels().find(m => m.id === activeProvider) || getAllTtsModels()[0];
    const fallbackVoices = [
      "af_alloy", "af_aoede", "af_bella", "af_heart", "af_jessica", "af_kore", "af_nicole",
      "af_nova", "af_river", "af_sarah", "af_sky", "am_adam", "am_echo", "am_eric",
      "am_fenrir", "am_liam", "am_michael", "am_onyx", "am_puck", "am_santa",
      "bf_alice", "bf_emma", "bf_isabella", "bf_lily", "bm_daniel", "bm_fable", "bm_george", "bm_lewis",
      "ef_dora", "em_alex", "em_santa", "ff_siwis", "hf_alpha", "hf_beta", "hm_omega", "hm_psi",
      "if_sara", "im_nicola", "jf_alpha", "jf_gongitsune", "jf_nezumi", "jf_tebukuro", "jm_kumo",
      "pf_dora", "pm_alex", "pm_santa",
      "zf_xiaobei", "zf_xiaoni", "zf_xiaoxiao", "zf_xiaoyi", "zm_yunjian", "zm_yunxi", "zm_yunxia", "zm_yunyang"
    ];

    const neuttsMiniVoices = [
      "beatriz", "rafael",
      "amelia", "oscar",
      "carmen", "diego", "lucia",
      "camille", "chloe", "louis",
      "felix", "jonas", "lena",
      "giulia", "marco",
      "haruka", "kenji",
      "junho", "minji",
      "hao", "mei", "wei"
    ];

    let voices = Array.isArray(modelInfo?.voices) && modelInfo.voices.length > 0
      ? modelInfo.voices
      : (activeProvider === "neutts-mini" ? neuttsMiniVoices : fallbackVoices);
    let engineOnline = false;
    let engineUrl = "";
    if (activeProvider === "kokoro") engineUrl = config.kokoroUrl || "http://127.0.0.1:8880";
    else if (activeProvider === "chatterbox-turbo") engineUrl = config.chatterboxUrl || "http://127.0.0.1:8881";
    else if (activeProvider === "qwen3-tts") engineUrl = config.qwen3Url || "http://127.0.0.1:8882";
    else if (activeProvider === "neutts-mini") engineUrl = config.neuttsMiniUrl || "http://127.0.0.1:8883";

    if (engineUrl) {
      try {
        const baseUrl = String(engineUrl).replace(/\/+$/, "");
        const vRes = await fetch(`${baseUrl}/voices`, { signal: AbortSignal.timeout(2500) });
        if (vRes.ok) {
          const vData = await vRes.json();
          if (Array.isArray(vData.voices) && vData.voices.length > 0) {
            voices = vData.voices.map(v => (typeof v === "string" ? v : v.id)).filter(Boolean);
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
    const defaultLang = modelLanguages.includes("pt-br") ? "pt-br" : modelLanguages[0];
    const presets = [
      { id: "custom", label: "Personalizado (Livre)", voice: voices[0] || "pf_dora", pitch: 1.00, lang: defaultLang }
    ];

    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({
      ok: true,
      activeProvider,
      engineOnline,
      kokoroOnline: activeProvider === "kokoro" ? engineOnline : false,
      languages: modelLanguages,
      voices,
      presets
    }));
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
        const langCode = String(payload.lang || "pt-br").toLowerCase();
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
        const maleNamedVoices = new Set(["rafael", "oscar", "diego", "louis", "jonas", "felix", "marco", "kenji", "junho", "wei", "hao"]);
        const isMaleVoice = /^[a-z]m_/i.test(selectedVoice) || maleNamedVoices.has(selectedVoice.toLowerCase());
        const survivor = payload.preset && presetMap[payload.preset]
          ? presetMap[payload.preset]
          : {
              id: "custom_voice_test",
              fullname: selectedVoice || "NPC",
              age: 30,
              gender: isMaleVoice ? "male" : "female",
              kokoroVoice: selectedVoice || "pf_dora"
            };
        const aiMeta = {};
        if (selectedVoice) aiMeta.kokoroVoice = selectedVoice;
        if (payload.lang) aiMeta.kokoroLang = langCode;
        if (payload.pitch !== undefined && payload.pitch !== null && payload.pitch !== "") {
          aiMeta.pitchFactor = Number(payload.pitch);
        }
        if (payload.speed !== undefined && payload.speed !== null && payload.speed !== "") {
          aiMeta.kokoroSpeed = Number(payload.speed);
        }

        const activeTts = String(config.ttsProvider || "kokoro").toLowerCase();
        if (activeTts === "neutts-mini") {
          await startNeuTtsMiniServerIfSelected(false);
        } else if (activeTts === "qwen3-tts") {
          await startQwen3ServerIfSelected();
        } else if (activeTts === "chatterbox-turbo") {
          await startChatterboxServerIfSelected();
        } else if (activeTts === "kokoro") {
          await startKokoroServerIfInstalled();
        }

        const voiceDesc = aiMeta.kokoroVoice || (survivor ? survivor.fullname : "NPC");
        addLog("VOZ", `Testando voz [${voiceDesc}] (${commMode}, ${langCode}, pitch=${aiMeta.pitchFactor ?? "auto"}): "${sampleLine.slice(0, 70)}${sampleLine.length > 70 ? "..." : ""}"`);
        const vRes = await speakElenaReply(config, sampleLine, sampleCtx, addLog, aiMeta, survivor);
        if (!vRes || !vRes.ok) {
          res.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ success: false, error: vRes?.error || `Falha no TTS (${vRes?.reason || "desconhecido"}).`, voice: vRes }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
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
