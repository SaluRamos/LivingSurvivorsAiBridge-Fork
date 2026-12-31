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
const {
  startKokoroServerIfInstalled,
  startChatterboxServerIfSelected,
  startQwen3ServerIfSelected,
  startNeuTtsMiniServerIfSelected
} = require("../tts-servers");

module.exports = async function handleSystemRoutes(req, res, url) {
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
        geminiKey: config.geminiKey ? config.geminiKey.substring(0, 6) + "..." + config.geminiKey.slice(-4) : "",
        groqKey: config.groqKey ? config.groqKey.substring(0, 6) + "..." + config.groqKey.slice(-4) : "",
        openaiKey: config.openaiKey ? config.openaiKey.substring(0, 6) + "..." + config.openaiKey.slice(-4) : "",
        hfToken: config.hfToken ? config.hfToken.substring(0, 6) + "..." + config.hfToken.slice(-4) : ""
      };
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(safeConfig));
      return true;
    }

    if (req.method === "POST") {
      let body = "";
      req.on("data", chunk => body += chunk);
      req.on("end", () => {
        try {
          const updates = JSON.parse(body);
          // Se a chave vier mascarada ou vazia, mantem a anterior
          if (updates.geminiKey && updates.geminiKey.includes("...")) delete updates.geminiKey;
          if (updates.groqKey && updates.groqKey.includes("...")) delete updates.groqKey;
          if (updates.openaiKey && updates.openaiKey.includes("...")) delete updates.openaiKey;
          const hfTokenChanged = typeof updates.hfToken === "string" && !updates.hfToken.includes("...") && updates.hfToken !== config.hfToken;
          if (updates.hfToken && updates.hfToken.includes("...")) delete updates.hfToken;

          if (updates.llmMaxTokens !== undefined) {
            const mt = Number(updates.llmMaxTokens);
            updates.llmMaxTokens = Number.isFinite(mt) ? Math.max(128, Math.min(32768, Math.round(mt))) : 1800;
          }
          if (updates.llmTemperature !== undefined) {
            const temp = Number(updates.llmTemperature);
            updates.llmTemperature = Number.isFinite(temp) ? Math.round(Math.max(0, Math.min(2, temp)) * 100) / 100 : 0.8;
          }
          if (updates.llmTimeoutSec !== undefined) {
            const tSec = Number(updates.llmTimeoutSec);
            updates.llmTimeoutSec = Number.isFinite(tSec) ? Math.max(5, Math.min(600, Math.round(tSec))) : 60;
          }
          const allowedGeminiModels = [
            "gemini-2.5-flash-lite", "gemini-2.5-flash", "gemini-3.5-flash-lite",
            "gemini-3.1-flash-lite", "gemini-flash-lite-latest", "gemini-3.5-flash",
            "gemini-3.6-flash", "gemini-flash-latest"
          ];
          if (updates.geminiModel !== undefined && !allowedGeminiModels.includes(String(updates.geminiModel))) {
            updates.geminiModel = "gemini-2.5-flash-lite";
          }
          if (updates.sttProvider !== undefined && !["local", "gemini", "groq", "openai"].includes(String(updates.sttProvider))) {
            updates.sttProvider = "local";
          }
          if (updates.sttLocalUrl !== undefined) {
            updates.sttLocalUrl = String(updates.sttLocalUrl || "http://127.0.0.1:8000/v1/audio/transcriptions").trim();
          }

          saveConfig(updates);
          const nextCfg = getConfig();
          const nextTts = String(nextCfg.ttsProvider || "kokoro").toLowerCase();
          if (nextTts === "chatterbox-turbo") {
            startChatterboxServerIfSelected();
          } else if (nextTts === "qwen3-tts") {
            startQwen3ServerIfSelected();
          } else if (nextTts === "neutts-mini") {
            startNeuTtsMiniServerIfSelected(hfTokenChanged);
          } else if (nextTts === "kokoro") {
            startKokoroServerIfInstalled();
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
        res.end(JSON.stringify({ ok: true, transcript: result.transcript || "", provider: result.provider }));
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
};
