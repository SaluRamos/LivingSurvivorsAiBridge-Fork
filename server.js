
































/**
 * Living Survivors AI - Servidor Intermediario em Node.js (Etapa 2)
 * Ponte entre o Project Zomboid (Build 42) e Provedores de IA Generativa.
 */

const http = require("http");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { generateDialogue, generateVoiceDialogue, generateSocialDialogue, buildRandomCharacterPrompt, generateRandomCharacter, generateRandomPhraseForNpc } = require("./ai-providers");
const { audioIO, enhanceCapturedMicWav } = require("./audio-io");
const { speakElenaReply } = require("./voice-engine");
const { startBackgroundVisionRefresh } = require("./screen-vision");
const lmGpu = require("./lmstudio-gpu");
const { getMapIndex, getVectorMapData, getZLevelsData, getFloorRooms, describeCoord } = require("./map-data");
const { ensureKokoroInstalled } = require("./kokoro-setup");
const { ensureChatterboxInstalled } = require("./chatterbox-setup");
const { getAllTtsModels } = require("./tts-models");

const CONFIG_FILE = path.join(__dirname, "config.json");
const GENERATED_CHARS_FILE = path.join(__dirname, "generated-survivors.json");

function loadGeneratedCharacters() {
  try {
    if (fs.existsSync(GENERATED_CHARS_FILE)) {
      const data = JSON.parse(fs.readFileSync(GENERATED_CHARS_FILE, "utf8"));
      if (Array.isArray(data)) return data;
    }
  } catch (e) {}
  return [];
}

function saveGeneratedCharacters(list) {
  try {
    fs.writeFileSync(GENERATED_CHARS_FILE, JSON.stringify(list, null, 2), "utf8");
  } catch (e) {}
}
let config = {
  provider: "gemini",
  characterProvider: "same",
  geminiKey: "",
  groqKey: "",
  openaiKey: "",
  ollamaUrl: "http://127.0.0.1:11434",
  ollamaModel: "llama3:latest",
  lmstudioUrl: "http://127.0.0.1:1234",
  lmstudioModel: "auto",
  lmstudioGpu: "app",
  lmstudioGgufPath: "",
  kokoroGpu: "cpu",
  chatterboxGpu: "auto",
  ttsProvider: "kokoro",
  kokoroUrl: "http://127.0.0.1:8880",
  chatterboxUrl: "http://127.0.0.1:8881",
  voiceVolume: 1.5,
  port: 3000
};

// Carrega configuracao persistida
function loadConfig() {
  if (fs.existsSync(CONFIG_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf-8"));
      config = { ...config, ...data };
    } catch (e) {
      console.error("[Erro] Falha ao ler config.json:", e.message);
    }
  }
}

function saveConfig(newConfig) {
  config = { ...config, ...newConfig };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), "utf-8");
}

loadConfig();

// Localiza todos os diretorios IPC possiveis do Project Zomboid Build 42:
// - B42 atual: Zomboid/mod_storage/livingsurvivorsai (Publico) e livingsurvivorsai_dev (ADM/DEV)
// - B42 legado: Zomboid/Lua
const IPC_REQ_NAME = "living_ai_request.json";
const IPC_RES_NAME = "living_ai_response.json";
const IPC_VOICE_NAME = "living_voice_cmd.json";
const IPC_HB_NAME = "living_heartbeat.json";

function getZomboidRootDir() {
  const userProfile = process.env.USERPROFILE || process.env.HOME || "";
  return path.join(userProfile, "Zomboid");
}

function getZomboidLuaDir() {
  const luaDir = path.join(getZomboidRootDir(), "Lua");
  if (!fs.existsSync(luaDir)) {
    try { fs.mkdirSync(luaDir, { recursive: true }); } catch (e) { }
  }
  return luaDir;
}

const zomboidRootDir = getZomboidRootDir();
const zomboidLuaDir = getZomboidLuaDir();
const zomboidModStorageDir = path.join(zomboidRootDir, "mod_storage");

let activeIpcDir = zomboidLuaDir;
let lastCandidateScanMs = 0;
let cachedCandidateDirs = [zomboidLuaDir];

function getCandidateIpcDirs(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && now - lastCandidateScanMs < 2000 && cachedCandidateDirs.length > 0) {
    return cachedCandidateDirs;
  }
  lastCandidateScanMs = now;

  const seen = new Set();
  const dirs = [];
  const addDir = (d) => {
    if (!d) return;
    const norm = path.normalize(d);
    const key = norm.toLowerCase();
    if (!seen.has(key) && fs.existsSync(norm)) {
      seen.add(key);
      dirs.push(norm);
    }
  };

  // Prioridade 1: Pastas oficiais do mod_storage (Project Zomboid Build 42 atual!)
  addDir(path.join(zomboidModStorageDir, "livingsurvivorsai"));
  addDir(path.join(zomboidModStorageDir, "livingsurvivorsai_dev"));

  // Prioridade 2: Qualquer outra subpasta de mod_storage que contenha arquivos living_*
  try {
    if (fs.existsSync(zomboidModStorageDir)) {
      const entries = fs.readdirSync(zomboidModStorageDir, { withFileTypes: true });
      for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        const full = path.join(zomboidModStorageDir, ent.name);
        if (
          ent.name.toLowerCase().includes("living") ||
          fs.existsSync(path.join(full, IPC_HB_NAME)) ||
          fs.existsSync(path.join(full, IPC_REQ_NAME))
        ) {
          addDir(full);
        }
      }
    }
  } catch (e) { }

  // Prioridade 3: Pasta legada Zomboid/Lua (compatibilidade com versoes anteriores da B42)
  addDir(zomboidLuaDir);

  if (dirs.length === 0) dirs.push(zomboidLuaDir);
  cachedCandidateDirs = dirs;
  return dirs;
}

// Leitura e escrita seguras contra travamento simultaneo (EBUSY / EPERM) no Windows
function safeStatSync(filePath) {
  try {
    return fs.statSync(filePath);
  } catch (e) {
    return null;
  }
}

function safeReadFileSync(filePath, retries = 3) {
  for (let i = 0; i < retries; i++) {
    try {
      return fs.readFileSync(filePath, "utf-8");
    } catch (e) {
      if (e && (e.code === "ENOENT")) return "";
      if (i === retries - 1) return "";
    }
  }
  return "";
}

function safeWriteFileSync(filePath, content, retries = 4) {
  for (let i = 0; i < retries; i++) {
    try {
      fs.writeFileSync(filePath, content, "utf-8");
      return true;
    } catch (e) {
      if (i === retries - 1) {
        addLog("ERRO", `Falha ao gravar arquivo IPC (${path.basename(filePath)}): ${e.message}`);
        return false;
      }
    }
  }
  return false;
}

function setActiveIpcDir(dir) {
  if (!dir) return;
  const norm = path.normalize(dir);
  if (norm.toLowerCase() !== String(activeIpcDir || "").toLowerCase()) {
    activeIpcDir = norm;
    addLog("IPC", `Canal IPC ativo conectado automaticamente: ${activeIpcDir}`);
  }
}

function clearFileInAllCandidates(fileName) {
  for (const dir of getCandidateIpcDirs()) {
    const fp = path.join(dir, fileName);
    if (fs.existsSync(fp)) {
      safeWriteFileSync(fp, "");
    }
  }
}

// Buffer de logs recentes para a interface web
const recentLogs = [];
function addLog(type, message) {
  const timestamp = new Date().toLocaleTimeString("pt-BR");
  const entry = { timestamp, type, message };
  recentLogs.unshift(entry);
  if (recentLogs.length > 80) recentLogs.pop();
  console.log(`[${timestamp}] [${type}] ${message}`);
}

// Protecao global anti-crash: garante que o servidor NUNCA feche por erro transitorio de rede/disco/audio
process.on("uncaughtException", (err) => {
  addLog("ERRO", `[RECUPERADO] Exceção não tratada capturada (servidor mantido online): ${err?.message || err}`);
});
process.on("unhandledRejection", (reason) => {
  addLog("ERRO", `[RECUPERADO] Promise rejeitada capturada (servidor mantido online): ${reason?.message || reason}`);
});

// -------------------------------------------------------------
// DETECÇÃO DE ATIVIDADE DO PROJECT ZOMBOID (CORTE AUTOMÁTICO DE ÁUDIO)
// -------------------------------------------------------------
let lastKnownHeartbeat = 0;
let lastHeartbeatInGame = false;
let isZomboidProcAlive = false;
let isCheckingProc = false;
let lastProcessCheckTime = 0;
const { exec } = require("child_process");

function checkZomboidProcessAsync() {
  const now = Date.now();
  if (isCheckingProc || now - lastProcessCheckTime < 10000) return;
  lastProcessCheckTime = now;
  isCheckingProc = true;
  try {
    const cp = exec('tasklist /FI "IMAGENAME eq ProjectZomboid64.exe" /NH', { timeout: 4000 }, (err, stdout) => {
      isCheckingProc = false;
      if (!err && stdout) {
        isZomboidProcAlive = stdout.toLowerCase().includes("projectzomboid64");
      } else {
        isZomboidProcAlive = false;
      }
    });
    if (cp) {
      cp.on("error", () => { isCheckingProc = false; });
    }
  } catch (e) {
    isCheckingProc = false;
  }
}

function readZomboidHeartbeat() {
  const dirs = getCandidateIpcDirs();
  const now = Date.now();
  let bestDir = null;
  let bestMtime = 0;
  let bestInGame = false;

  for (const dir of dirs) {
    const hbFile = path.join(dir, IPC_HB_NAME);
    const stats = safeStatSync(hbFile);
    if (!stats || stats.mtimeMs <= bestMtime) continue;

    // Janela tolerante de 12s (evita falso-desconectado durante travadinhas ou autosave do PZ!)
    if (now - stats.mtimeMs < 12000) {
      const raw = safeReadFileSync(hbFile).trim();
      if (raw) {
        try {
          const hb = JSON.parse(raw);
          bestMtime = stats.mtimeMs;
          bestDir = dir;
          bestInGame = (hb && hb.inGame !== false);
        } catch (e) { }
      }
    }
  }

  if (bestDir && bestInGame) {
    setActiveIpcDir(bestDir);
    lastKnownHeartbeat = bestMtime;
    lastHeartbeatInGame = true;
    return true;
  }

  lastHeartbeatInGame = false;
  return false;
}

function isGameActive() {
  checkZomboidProcessAsync();
  const hasFreshHeartbeat = readZomboidHeartbeat();
  if (hasFreshHeartbeat) {
    return true;
  }
  return false;
}

// Watchdog de 1s: corte de audio se jogador sair do PZ + destravamento automatico de isProcessing
let gamePreviouslyActive = false;
let isProcessing = false;
let processingStartedAt = 0;

setInterval(async () => {
  const active = isGameActive();

  // Watchdog anti-travamento: se alguma requisicao ficar presa > 40s, destrava a fila automaticamente!
  if (isProcessing && processingStartedAt > 0 && Date.now() - processingStartedAt > 40000) {
    addLog("AVISO", "⚠️ Watchdog detectou requisição travada (>40s). Destravando fila IPC automaticamente!");
    isProcessing = false;
    processingStartedAt = 0;
  }

  if (gamePreviouslyActive && !active) {
    addLog("SISTEMA", "🔌 Project Zomboid fechado/no menu. Áudio e pedidos interrompidos imediatamente.");
    try { await audioIO.stopPlayback(); } catch (e) { }
    try { await audioIO.cancelRecording(); } catch (e) { }
    isProcessing = false;
    processingStartedAt = 0;
    clearFileInAllCandidates(IPC_REQ_NAME);
    clearFileInAllCandidates(IPC_RES_NAME);
  }
  gamePreviouslyActive = active;
}, 1000);

// -------------------------------------------------------------
// MOTOR DE COMUNICACAO IPC (Project Zomboid <-> Node.js)
// -------------------------------------------------------------

// Converte objeto em JSON 100% ASCII (\uXXXX para acentos), garantindo leitura perfeita no getFileReader do PZ Windows
function toAsciiJson(obj) {
  const jsonStr = JSON.stringify(
    obj,
    (_key, val) => (typeof val === "string" ? val.normalize("NFC").replace(/\uFFFD+/g, "") : val),
    2
  );
  return jsonStr.replace(/[\u0080-\uFFFF]/g, (ch) => {
    return "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0");
  });
}

// Limpa eventuais caracteres de substituicao (\uFFFD) vindos de historicos antigos
function sanitizeInputString(str) {
  if (typeof str !== "string") return "";
  return str.replace(/\uFFFD+/g, "").trim();
}

function findPendingIpcFile(fileName) {
  const dirs = getCandidateIpcDirs();
  let best = null;
  for (const dir of dirs) {
    const filePath = path.join(dir, fileName);
    const stats = safeStatSync(filePath);
    if (!stats || stats.size === 0) continue;
    if (!best || stats.mtimeMs > best.mtimeMs) {
      best = { dir, filePath, mtimeMs: stats.mtimeMs, size: stats.size };
    }
  }
  return best;
}

// Processa comandos instantaneos de controle de microfone/audio vindos do PZ (tecla V / botao Falar)
let isHandlingVoiceCmd = false;
async function checkVoiceControlCommands() {
  if (isHandlingVoiceCmd) return;
  const pending = findPendingIpcFile(IPC_VOICE_NAME);
  if (!pending) return;

  try {
    const raw = safeReadFileSync(pending.filePath).trim();
    if (!raw) return;

    // Ignora comandos muito antigos de sessoes anteriores (> 15s quando o jogo esta fechado)
    if (!isGameActive() && Date.now() - pending.mtimeMs > 15000) {
      safeWriteFileSync(pending.filePath, "");
      return;
    }

    setActiveIpcDir(pending.dir);
    isHandlingVoiceCmd = true;
    safeWriteFileSync(pending.filePath, "");

    let cmdData = null;
    try {
      cmdData = JSON.parse(raw);
    } catch (e) {
      return;
    }

    const cmd = String(cmdData?.cmd || "").toUpperCase();
    if (cmd === "START_RECORD") {
      const recRes = await audioIO.startRecording();
      if (recRes.ok) {
        addLog("VOZ", "🎙️ Microfone aberto! Ouvindo transmissão do jogador...");
      } else {
        addLog("ERRO", `Falha ao abrir microfone: ${recRes.error || "desconhecido"}`);
      }
    } else if (cmd === "CANCEL_RECORD") {
      await audioIO.cancelRecording();
      addLog("VOZ", "Gravação de microfone cancelada.");
    } else if (cmd === "STOP_AUDIO") {
      await audioIO.stopPlayback();
    }
  } catch (err) {
    addLog("ERRO", `Erro no comando de voz: ${err.message}`);
  } finally {
    isHandlingVoiceCmd = false;
  }
}

async function checkZomboidRequests() {
  if (isProcessing) return;

  const pending = findPendingIpcFile(IPC_REQ_NAME);
  if (!pending) return;

  const reqFile = pending.filePath;
  const resFile = path.join(pending.dir, IPC_RES_NAME);

  try {
    let raw = safeReadFileSync(reqFile).trim();
    if (!raw || raw.length === 0) return;

    const reqAgeMs = Date.now() - pending.mtimeMs;
    const gameActiveNow = isGameActive();

    // Se o jogo estiver realmente fechado e a requisicao for velha (> 20s), descarta lixo antigo.
    // Mas se a requisicao acabou de ser gravada (< 20s), PROCESSA mesmo que o heartbeat tenha dado lag!
    if (!gameActiveNow && reqAgeMs > 20000) {
      safeWriteFileSync(reqFile, "");
      return;
    }

    setActiveIpcDir(pending.dir);
    isProcessing = true;
    processingStartedAt = Date.now();

    let requestData = null;
    try {
      requestData = JSON.parse(raw);
    } catch (e) {
      // PZ pode estar terminando de gravar o arquivo no exato milissegundo: aguarda 60ms e tenta ler novamente!
      await new Promise((r) => setTimeout(r, 60));
      raw = safeReadFileSync(reqFile).trim();
      try {
        requestData = JSON.parse(raw);
      } catch (e2) {
        if (reqAgeMs > 5000) {
          safeWriteFileSync(reqFile, "");
          addLog("AVISO", "Requisição IPC corrompida/incompleta limpa automaticamente.");
        }
        return;
      }
    }

    // Limpa a requisicao para nao processar em duplicidade
    safeWriteFileSync(reqFile, "");

    const survivor = requestData.survivor || { fullname: "Clarice" };
    const questContext = requestData.questContext || null;
    const isVoiceInput = requestData.isVoiceInput === true;
    const voiceReplyEnabled = requestData.voiceReplyEnabled !== false;

    // -----------------------------------------------------------------
    // CHAMADA PROATIVA DA CLARICE NO WALKIE-TALKIE (SEM ESPERA DE LLM)
    // -----------------------------------------------------------------
    if (requestData.isProactiveCall === true) {
      const proactiveText = sanitizeInputString(requestData.proactiveText || "");
      const sName = survivor.fullname || "Clarice";
      addLog("PZ", `[RÁDIO | CHAMADA PROATIVA] ${sName} chamando: "${proactiveText}"`);

      const responsePayload = {
        id: requestData.id,
        isProactiveCall: true,
        reply: proactiveText,
        learnedPlayerName: null,
        trustDelta: 0,
        offTopic: false,
        mood: requestData.mood || "SCARED",
        parentsDeathAcknowledged: false,
        action: "NONE",
        voicePlayed: voiceReplyEnabled,
        timestamp: Date.now()
      };

      safeWriteFileSync(resFile, toAsciiJson(responsePayload));

      if (voiceReplyEnabled && proactiveText) {
        (async () => {
          try {
            const vRes = await speakElenaReply(config, proactiveText, questContext, addLog, {
              mood: requestData.mood || "SCARED"
            }, survivor);
            if (!isGameActive() && !isZomboidProcAlive) {
              await audioIO.stopPlayback();
              return;
            }
            if (vRes.ok) {
              addLog("VOZ", `🔊 Tocando chamada proativa de ${sName} (${vRes.durationSec}s | Walkie-Talkie + Bip | ${vRes.ttsSource})`);
            }
          } catch (vErr) {
            addLog("ERRO", `Falha ao reproduzir voz proativa: ${vErr.message}`);
          }
        })();
      }
      return;
    }

    // -----------------------------------------------------------------
    // CONVERSA SOCIAL ESPONTANEA ENTRE DOIS NPCS (ETAPA 3 - SEM AUDIO ANTECIPADO)
    // -----------------------------------------------------------------
    if (requestData.isSocialConversation === true) {
      const nameA = requestData.participantA?.name || "NPC A";
      const nameB = requestData.participantB?.name || "NPC B";
      addLog("SOCIAL", `[CONVERSA ENTRE NPCS] Gerando diálogo espontâneo: ${nameA} <-> ${nameB} (${requestData.event?.type || "CALM"})...`);

      const socialRes = await generateSocialDialogue(config, requestData, addLog);
      const responsePayload = {
        id: requestData.id,
        isSocialConversation: true,
        ok: socialRes.ok === true,
        topic: socialRes.topic || "",
        turns: Array.isArray(socialRes.turns) ? socialRes.turns : [],
        affinityDelta: Number(socialRes.affinityDelta || 0),
        tensionDelta: Number(socialRes.tensionDelta || 0),
        memorySummary: socialRes.memorySummary || "",
        timestamp: Date.now()
      };

      safeWriteFileSync(resFile, toAsciiJson(responsePayload));
      return;
    }

    const cleanHistory = Array.isArray(requestData.history)
      ? requestData.history.map((h) => ({
        ...h,
        text: sanitizeInputString(h?.text || "")
      }))
      : [];
    const modeTag = questContext?.communicationMode === "RADIO" ? `RÁDIO ${questContext?.frequency || "102.2 MHz"} | ${questContext.stage}` : "PRESENCIAL";

    let aiResult = null;
    let playerTranscript = "";

    if (isVoiceInput) {
      const stopRes = await audioIO.stopRecording();
      if (!stopRes.ok || !stopRes.filePath || !fs.existsSync(stopRes.filePath)) {
        playerTranscript = "[Falha no microfone]";
        aiResult = {
          reply: "*KZZZT*... Não consegui captar seu microfone! Verifique se o microfone está liberado nas permissões do Windows.",
          trustDelta: 0,
          action: "NONE"
        };
      } else if (stopRes.durationSec < 0.25 || stopRes.peak < 25) {
        addLog("VOZ", `Áudio sem sinal detectado (${stopRes.durationSec}s, pico=${stopRes.peak}).`);
        playerTranscript = "[Transmissão sem voz audível]";
        aiResult = {
          reply: questContext?.communicationMode === "RADIO"
            ? "*KZZZT*... Só ouvi chiado na 102.2 MHz! Aperte [V], fale com a Clarice e aperte [V] novamente para enviar o câmbio!"
            : "Não consegui ouvir sua voz... Verifique se o microfone não está no mudo (mute) físico!",
          trustDelta: 0,
          action: "NONE"
        };
      } else {
        const rawWavBuf = fs.readFileSync(stopRes.filePath);
        const normalized = enhanceCapturedMicWav(rawWavBuf);
        try {
          fs.writeFileSync(stopRes.filePath, normalized.wavBuffer);
        } catch (e) { }
        addLog(
          "VOZ",
          `Áudio capturado (${stopRes.durationSec}s | pico=${normalized.rawPeak}${normalized.appliedGain > 1 ? ` -> normalizado=${normalized.boostedPeak} (${normalized.appliedGain}x)` : ""}). Enviando para audição da IA...`
        );
        aiResult = await generateVoiceDialogue(config, survivor, normalized.wavBuffer, cleanHistory, questContext, addLog);
        playerTranscript = aiResult.playerTranscript || "[Mensagem de voz]";
        addLog("PZ", `[${modeTag} | VOZ] Jogador disse: "${playerTranscript}"`);
      }
    } else {
      const playerMsg = sanitizeInputString(requestData.playerMessage || "");
      addLog("PZ", `[${modeTag}] Para "${survivor.fullname}": "${playerMsg}"`);
      addLog("IA", `Processando via [${config.provider.toUpperCase()}]...`);
      aiResult = await generateDialogue(
        config,
        survivor,
        playerMsg,
        cleanHistory,
        questContext
      );
    }

    // Prepara texto limpo para o Lua do PZ ler
    let cleanReply = (aiResult.reply || "...")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u2014\u2013]/g, "-")
      .replace(/\u2026/g, "...")
      .replace(/\uFFFD+/g, "");

    // Remove emojis ou simbolos que causam glitches de fonte bitmap no PZ
    cleanReply = cleanReply.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|\uD83C[\uDF00-\uDFFF]|\uD83D[\uDC00-\uDE4F]/g, "").trim();

    // Extrai nome do jogador se aprendido pela IA ou dito na mensagem
    let finalLearnedName = aiResult.learnedPlayerName || null;
    if (!finalLearnedName) {
      const textToCheck = isVoiceInput ? playerTranscript : sanitizeInputString(requestData.playerMessage || "");
      if (textToCheck && typeof textToCheck === "string") {
        const m = textToCheck.match(/(?:meu nome [ée]|me chamo|pode me chamar de|sou o|sou a)\s+([A-Za-zÀ-ÿ]{2,18})/i);
        if (m && m[1]) {
          const candidate = m[1].trim();
          const lowerCand = candidate.toLowerCase();
          if (!["um", "uma", "o", "a", "ele", "ela", "nao", "não", "sim", "quem", "zumbi", "monstro"].includes(lowerCand)) {
            finalLearnedName = candidate.charAt(0).toUpperCase() + candidate.slice(1);
          }
        }
      }
    }
    if (finalLearnedName) {
      addLog("PZ", `[INTERAÇÃO PESSOAL] Clarice aprendeu o nome do jogador: "${finalLearnedName}"`);
    }

    const responsePayload = {
      id: requestData.id,
      playerTranscript: playerTranscript,
      reply: cleanReply,
      language: aiResult.language || "PT",
      learnedPlayerName: finalLearnedName,
      trustDelta: aiResult.trustDelta,
      offTopic: aiResult.offTopic === true,
      mood: aiResult.mood || "SCARED",
      disagreed: aiResult.disagreed === true,
      stressDelta: Number(aiResult.stressDelta || 0),
      moraleDelta: Number(aiResult.moraleDelta || 0),
      feelingNote: aiResult.feelingNote || "",
      parentsDeathAcknowledged: aiResult.parentsDeathAcknowledged === true,
      action: aiResult.action,
      voicePlayed: voiceReplyEnabled,
      timestamp: Date.now()
    };

    // Envia a resposta de texto e acao IMEDIATAMENTE para a mesma pasta IPC de onde veio o pedido!
    safeWriteFileSync(resFile, toAsciiJson(responsePayload));
    addLog("RESPOSTA", `Enviada instantaneamente para o PZ [${aiResult.language || "PT"}]: "${cleanReply}" (Ação: ${aiResult.action}, Confiança: ${aiResult.trustDelta >= 0 ? '+' : ''}${aiResult.trustDelta})`);

    // Sintetiza e reproduz a voz em paralelo (sem travar a fila de requisicoes do jogo!)
    const sName = survivor.fullname || "Clarice";
    if (voiceReplyEnabled) {
      (async () => {
        try {
          const vRes = await speakElenaReply(config, cleanReply, questContext, addLog, aiResult, survivor);
          if (!isGameActive() && !isZomboidProcAlive) {
            await audioIO.stopPlayback();
            return;
          }
          if (vRes.ok) {
            const fxLabel = questContext?.communicationMode === "RADIO" ? "Walkie-Talkie + Bip" : "Voz Presencial Limpa";
            const moodTag = aiResult.offTopic || aiResult.mood === "ANGRY"
              ? " | BRAVO/BRAVA"
              : (aiResult.parentsDeathAcknowledged || aiResult.mood === "HEARTBROKEN" ? " | CHORANDO" : "");
            addLog("VOZ", `🔊 Tocando voz de ${sName} (${vRes.durationSec}s | ${fxLabel}${moodTag} | ${vRes.ttsSource})`);
          }
        } catch (vErr) {
          addLog("ERRO", `Falha ao reproduzir voz: ${vErr.message}`);
        }
      })();
    }

  } catch (err) {
    addLog("ERRO", `Falha ao processar requisicao: ${err.message}`);
  } finally {
    isProcessing = false;
    processingStartedAt = 0;
  }
}

// Polling IPC rapido: 90ms para comandos de microfone e 200ms para requisicoes de dialogo
setInterval(checkVoiceControlCommands, 90);
setInterval(checkZomboidRequests, 200);

// -------------------------------------------------------------
// PAINEL DE CONTROLE WEB (Dashboard HTTP)
// -------------------------------------------------------------
const server = http.createServer(async (req, res) => {
  // CORS
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url, `http://${req.headers.host}`);

  // API: Status
  if (url.pathname === "/api/status" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({
      status: "online",
      zomboidDetected: isGameActive(),
      zomboidProcAlive: isZomboidProcAlive,
      zomboidLuaDir: activeIpcDir,
      activeIpcDir: activeIpcDir,
      watchedIpcDirs: getCandidateIpcDirs(),
      isProcessing: isProcessing,
      uptimeSec: Math.round(process.uptime()),
      provider: config.provider,
      hasGeminiKey: !!config.geminiKey,
      hasGroqKey: !!config.groqKey,
      hasOpenaiKey: !!config.openaiKey
    }));
    return;
  }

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
    return;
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
          return;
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
    return;
  }

  // API: Registro de modelos TTS (tags, descricao, GPU e auto-setup)
  if (url.pathname === "/api/tts/models" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, active: config.ttsProvider || "kokoro", models: getAllTtsModels() }));
    return;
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
    return;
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
    return;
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
    return;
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
    return;
  }

  // API: Config
  if (url.pathname === "/api/config") {
    if (req.method === "GET") {
      // Mascara as chaves para seguranca na exibicao
      const safeConfig = {
        ...config,
        geminiKey: config.geminiKey ? config.geminiKey.substring(0, 6) + "..." + config.geminiKey.slice(-4) : "",
        groqKey: config.groqKey ? config.groqKey.substring(0, 6) + "..." + config.groqKey.slice(-4) : "",
        openaiKey: config.openaiKey ? config.openaiKey.substring(0, 6) + "..." + config.openaiKey.slice(-4) : ""
      };
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(safeConfig));
      return;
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

          saveConfig(updates);
          if (config.ttsProvider === "chatterbox-turbo") {
            startChatterboxServerIfSelected();
          }
          addLog("CONFIG", `Configuração atualizada! Provedor: [${config.provider.toUpperCase()}] | TTS: [${String(config.ttsProvider || "kokoro").toUpperCase()}]`);
          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ success: true, message: "Configuração salva com sucesso!" }));
        } catch (e) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: e.message }));
        }
      });
      return;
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
    return;
  }

  // API: Dados do Mapa Build 42 (Cidades e Residencias)
  if (url.pathname === "/api/map/towns" && req.method === "GET") {
    const idx = getMapIndex();
    const counts = {};
    for (const r of (idx.residences || [])) {
      const k = r.baseTown || r.town;
      counts[k] = (counts[k] || 0) + 1;
    }
    const towns = (idx.towns || []).map(t => ({
      ...t,
      residenceCount: counts[t.name] || 0
    }));
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, totalResidences: idx.totalResidences || 0, towns }));
    return;
  }

  if (url.pathname === "/api/map/residences" && req.method === "GET") {
    const idx = getMapIndex();
    const townQ = String(url.searchParams.get("town") || "").trim().toLowerCase();
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit") || 50)));
    let list = idx.residences || [];
    if (townQ && townQ !== "random" && townQ !== "aleatório") {
      list = list.filter(r =>
        String(r.town || "").toLowerCase().includes(townQ) ||
        String(r.baseTown || "").toLowerCase().includes(townQ)
      );
    }
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, total: list.length, residences: list.slice(0, limit) }));
    return;
  }

  if (url.pathname === "/api/map/vector" && req.method === "GET") {
    const vec = getVectorMapData();
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, ...vec }));
    return;
  }

  if (url.pathname === "/api/map/zlevels" && req.method === "GET") {
    const zl = getZLevelsData();
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, minZ: zl.minZ, maxZ: zl.maxZ, floorCounts: zl.floorCounts || {} }));
    return;
  }

  if (url.pathname === "/api/map/floor" && req.method === "GET") {
    const z = Math.round(Number(url.searchParams.get("z") || 0));
    const rooms = getFloorRooms(z);
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, z, rooms }));
    return;
  }

  if (url.pathname === "/api/map/describe" && req.method === "GET") {
    const x = Number(url.searchParams.get("x") || 0);
    const y = Number(url.searchParams.get("y") || 0);
    const z = Number(url.searchParams.get("z") || 0);
    const info = describeCoord(x, y, z);
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, ...info }));
    return;
  }

  // API: Gerador de Personagens Infinitos (LLM)
  if (url.pathname === "/api/characters" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, characters: loadGeneratedCharacters() }));
    return;
  }

  if (url.pathname === "/api/characters/preview-prompt" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", () => {
      try {
        const payload = body.trim() ? JSON.parse(body) : {};
        const existingList = loadGeneratedCharacters();
        const built = buildRandomCharacterPrompt({ ...payload, existingCharacters: existingList });
        const fullPrompt = `[SYSTEM]\n${built.systemPrompt}\n\n[USER]\n${built.userPrompt}`;
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, fullPrompt, residence: built.residence }));
      } catch (err) {
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return;
  }

  if (url.pathname === "/api/characters/generate-draft" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", async () => {
      try {
        const payload = body.trim() ? JSON.parse(body) : {};
        const existingList = loadGeneratedCharacters();
        const charProvider = (config.characterProvider && config.characterProvider !== "same") ? config.characterProvider : config.provider;
        if (charProvider === "lmstudio" && config.lmstudioGpu && config.lmstudioGpu !== "app" && config.lmstudioGgufPath) {
          try {
            const started = await lmGpu.startOnGpu(config.lmstudioGpu, config.lmstudioGgufPath, 1235, addLog);
            if (started?.url && config.lmstudioUrl !== started.url) saveConfig({ lmstudioUrl: started.url });
          } catch (e) {}
        }
        const charConfig = { ...config, provider: charProvider };
        addLog("IA", `Gerando rascunho aleatório via [${charProvider.toUpperCase()}] (Cidade: ${payload.city || "Aleatória"})...`);
        const character = await generateRandomCharacter(charConfig, { ...payload, existingCharacters: existingList });
        addLog("IA", `Rascunho criado: ${character.fullname} (${character.age}a, ${character.profession}) em ${character.spawnLocation?.town || "Knox Country"}`);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, character }));
      } catch (err) {
        addLog("ERRO", `Falha ao gerar rascunho: ${err.message}`);
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return;
  }

  if (url.pathname === "/api/characters/random-phrase" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", async () => {
      try {
        const payload = body.trim() ? JSON.parse(body) : {};
        const phrase = await generateRandomPhraseForNpc(config, payload);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, phrase }));
      } catch (err) {
        addLog("ERRO", `Falha ao gerar frase aleatória: ${err.message}`);
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return;
  }

  if (url.pathname === "/api/characters/save" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", () => {
      try {
        const payload = body.trim() ? JSON.parse(body) : {};
        const list = loadGeneratedCharacters();
        const name = String(payload.fullname || "").trim() || "Sobrevivente Sem Nome";
        const desc = String(payload.description || payload.personality?.backstory || "").trim();
        const id = payload.id && String(payload.id).trim() ? String(payload.id).trim() : `gen_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
        const entry = {
          id,
          fullname: name,
          age: Math.max(12, Math.min(90, Math.round(Number(payload.age) || 30))),
          gender: String(payload.gender || "").toLowerCase().startsWith("f") ? "female" : "male",
          profession: String(payload.profession || "Sobrevivente").trim(),
          personality: {
            trait: String(payload.personality?.trait || "Personalizado").trim(),
            backstory: desc || "Sobrevivente criado no editor."
          },
          psychology: payload.psychology || {
            values: "Sobrevivência em Knox County.",
            stubbornness: 55,
            empathy: 60,
            courage: 55,
            independence: 60
          },
          appearance: String(payload.appearance || "").trim(),
          quirk: String(payload.quirk || "").trim(),
          spawnLocation: payload.spawnLocation || null,
          relationships: Array.isArray(payload.relationships) ? payload.relationships : [],
          kokoroVoice: String(payload.kokoroVoice || "pf_dora").trim(),
          pitchFactor: Number(payload.pitchFactor) || 1.0,
          speed: Number(payload.speed) || 1.0,
          lang: String(payload.lang || "pt-br").trim(),
          mode: payload.mode === "RADIO" ? "RADIO" : "FACE_TO_FACE",
          greeting: String(payload.greeting || "").trim(),
          needs: payload.needs || { hunger: 30, thirst: 28, fatigue: 35, health: 95 },
          trust: typeof payload.trust === "number" ? payload.trust : 50,
          state: payload.state || { currentOrder: "Aguardando" },
          createdAt: payload.createdAt || new Date().toISOString()
        };
        const existingIdx = list.findIndex(c => c.id === id);
        if (existingIdx >= 0) list[existingIdx] = entry;
        else list.unshift(entry);
        saveGeneratedCharacters(list.slice(0, 100));
        addLog("IA", `NPC salvo na lista: ${entry.fullname} (${entry.kokoroVoice}, pitch ${entry.pitchFactor}x)`);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, character: entry, characters: list.slice(0, 100) }));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return;
  }

  if (url.pathname === "/api/characters/generate" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", async () => {
      try {
        const payload = body.trim() ? JSON.parse(body) : {};
        const existingList = loadGeneratedCharacters();
        const charProvider = (config.characterProvider && config.characterProvider !== "same") ? config.characterProvider : config.provider;
        if (charProvider === "lmstudio" && config.lmstudioGpu && config.lmstudioGpu !== "app" && config.lmstudioGgufPath) {
          try {
            const started = await lmGpu.startOnGpu(config.lmstudioGpu, config.lmstudioGgufPath, 1235, addLog);
            if (started?.url && config.lmstudioUrl !== started.url) saveConfig({ lmstudioUrl: started.url });
          } catch (e) {}
        }
        const charConfig = { ...config, provider: charProvider };
        addLog("IA", `Gerando novo sobrevivente aleatório via [${charProvider.toUpperCase()}] (Cidade: ${payload.city || "Aleatória"})...`);
        const character = await generateRandomCharacter(charConfig, { ...payload, existingCharacters: existingList });
        existingList.unshift(character);
        saveGeneratedCharacters(existingList.slice(0, 100));
        addLog("IA", `Personagem gerado: ${character.fullname} (${character.age}a, ${character.profession}) em ${character.spawnLocation?.town || "Knox County"} (${character.spawnLocation?.x}, ${character.spawnLocation?.y})`);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, character, characters: existingList.slice(0, 100) }));
      } catch (err) {
        addLog("ERRO", `Falha ao gerar personagem: ${err.message}`);
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return;
  }

  if (url.pathname === "/api/characters/chat" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", async () => {
      try {
        const payload = JSON.parse(body || "{}");
        const list = loadGeneratedCharacters();
        const character = list.find(c => c.id === payload.characterId);
        if (!character) {
          res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "Personagem não encontrado." }));
          return;
        }
        const msg = String(payload.message || "").trim() || "Oi, quem é você? Como sobreviveu até aqui?";
        const history = Array.isArray(payload.history) ? payload.history : [];
        const ctx = {
          communicationMode: "FACE_TO_FACE",
          selectedLanguage: "PT",
          stage: "FREE_ROAM",
          psychology: {
            ...(character.psychology || {}),
            stress: 28,
            morale: 68,
            fear: 22,
            energy: 80,
            stance: "OPINIONATED_ALLY",
            stanceReason: "Tem personalidade própria e reage conforme seu backstory."
          }
        };
        addLog("PZ", `[SIMULAÇÃO] Para "${character.fullname}": "${msg}"`);
        const aiRes = await generateDialogue(config, character, msg, history, ctx);
        addLog("IA", `[${character.fullname}]: "${aiRes.reply}"`);
        let voiceRes = null;
        if (payload.speak !== false) {
          voiceRes = await speakElenaReply(config, aiRes.reply, ctx, addLog, {
            kokoroVoice: character.kokoroVoice,
            kokoroLang: "pt-br",
            pitchFactor: character.pitchFactor
          }, character);
        }
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, reply: aiRes.reply, action: aiRes.action, voice: voiceRes }));
      } catch (err) {
        addLog("ERRO", `Erro no chat do personagem: ${err.message}`);
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return;
  }

  if (url.pathname === "/api/characters/delete" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", () => {
      try {
        const payload = JSON.parse(body || "{}");
        const list = loadGeneratedCharacters().filter(c => c.id !== payload.characterId);
        saveGeneratedCharacters(list);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, characters: list }));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return;
  }

  // API: Listar todas as vozes Kokoro + Perfis de Personagens
  if (url.pathname === "/api/voices" && req.method === "GET") {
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
    let voices = fallbackVoices;
    let kokoroOnline = false;
    try {
      const baseUrl = String(config.kokoroUrl || "http://127.0.0.1:8880").replace(/\/+$/, "");
      const kRes = await fetch(`${baseUrl}/voices`, { signal: AbortSignal.timeout(2500) });
      if (kRes.ok) {
        const kData = await kRes.json();
        if (Array.isArray(kData.voices) && kData.voices.length > 0) {
          voices = kData.voices;
          kokoroOnline = true;
        }
      }
    } catch (e) {}

    const presets = [
      { id: "custom", label: "Personalizado (Livre)", voice: "pf_dora", pitch: 1.00, lang: "pt-br" },
      { id: "clementine", label: "Clarice (12 anos - Infantil)", voice: "pf_dora", pitch: 1.18, lang: "pt-br" },
      { id: "kenny", label: "Kenny (50 anos - Grave)", voice: "pm_santa", pitch: 0.94, lang: "pt-br" },
      { id: "rick", label: "Rick Grimes (45 anos - Líder)", voice: "pm_alex", pitch: 0.96, lang: "pt-br" },
      { id: "glenn", label: "Glenn (28 anos - Jovem)", voice: "pm_alex", pitch: 1.04, lang: "pt-br" },
      { id: "maggie", label: "Maggie (27 anos - Feminino)", voice: "pf_dora", pitch: 1.00, lang: "pt-br" }
    ];

    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, kokoroOnline, voices, presets }));
    return;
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
        const survivor = payload.preset && presetMap[payload.preset] ? presetMap[payload.preset] : null;
        const aiMeta = {};
        if (payload.voice) aiMeta.kokoroVoice = String(payload.voice).trim();
        if (payload.lang) aiMeta.kokoroLang = langCode;
        if (payload.pitch !== undefined && payload.pitch !== null && payload.pitch !== "") {
          aiMeta.pitchFactor = Number(payload.pitch);
        }
        if (payload.speed !== undefined && payload.speed !== null && payload.speed !== "") {
          aiMeta.kokoroSpeed = Number(payload.speed);
        }

        const voiceDesc = aiMeta.kokoroVoice || (survivor ? survivor.fullname : "Clarice");
        addLog("VOZ", `Testando voz [${voiceDesc}] (${commMode}, ${langCode}, pitch=${aiMeta.pitchFactor ?? "auto"}): "${sampleLine.slice(0, 70)}${sampleLine.length > 70 ? "..." : ""}"`);
        const vRes = await speakElenaReply(config, sampleLine, sampleCtx, addLog, aiMeta, survivor);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ success: true, voice: vRes, text: sampleLine }));
      } catch (err) {
        addLog("ERRO", `Erro no teste de voz: ${err.message}`);
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
    });
    return;
  }

  // API: Logs recentes
  if (url.pathname === "/api/logs" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(recentLogs));
    return;
  }

  // Pagina Principal do Painel Web (HTML/CSS/JS)
  if (url.pathname === "/" || url.pathname === "/index.html") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(renderDashboardHtml());
    return;
  }

  res.writeHead(404);
  res.end("Not Found");
});

function renderDashboardHtml() {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Living Survivors AI - Central de Controle</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
  <style>
    :root {
      --bg: #0b0d11;
      --card-bg: rgba(20, 24, 33, 0.85);
      --card-border: rgba(255, 255, 255, 0.08);
      --primary: #38bdf8;
      --primary-hover: #0ea5e9;
      --success: #34d399;
      --warning: #fbbf24;
      --danger: #f87171;
      --text: #f1f5f9;
      --text-muted: #94a3b8;
      --accent: #818cf8;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: radial-gradient(circle at 15% 15%, #182232 0%, #0b0d11 60%);
      color: var(--text);
      font-family: 'Outfit', sans-serif;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
    }
    header {
      padding: 20px 32px;
      border-bottom: 1px solid var(--card-border);
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: rgba(11, 13, 17, 0.7);
      backdrop-filter: blur(12px);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 14px;
    }
    .logo-badge {
      width: 44px;
      height: 44px;
      border-radius: 12px;
      background: linear-gradient(135deg, #0ea5e9, #6366f1);
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 700;
      font-size: 20px;
      color: #fff;
      box-shadow: 0 4px 14px rgba(14, 165, 233, 0.35);
    }
    .brand h1 { font-size: 20px; font-weight: 600; }
    .brand p { font-size: 13px; color: var(--text-muted); }
    .status-pill {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 14px;
      border-radius: 20px;
      font-size: 13px;
      font-weight: 500;
      background: rgba(52, 211, 153, 0.12);
      color: var(--success);
      border: 1px solid rgba(52, 211, 153, 0.3);
    }
    .status-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--success);
      box-shadow: 0 0 8px var(--success);
      animation: pulse 2s infinite;
    }
    @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }
    main {
      flex: 1;
      max-width: 1180px;
      width: 100%;
      margin: 0 auto;
      padding: 32px 20px;
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 24px;
    }
    @media (max-width: 900px) { main { grid-template-columns: 1fr; } }
    .card {
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      border-radius: 16px;
      padding: 24px;
      backdrop-filter: blur(16px);
      box-shadow: 0 10px 30px rgba(0,0,0,0.3);
    }
    .card-title {
      font-size: 18px;
      font-weight: 600;
      margin-bottom: 6px;
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .card-desc {
      font-size: 13px;
      color: var(--text-muted);
      margin-bottom: 20px;
      line-height: 1.5;
    }
    .provider-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-bottom: 20px;
    }
    .provider-btn {
      padding: 14px;
      border-radius: 12px;
      border: 1px solid var(--card-border);
      background: rgba(255, 255, 255, 0.03);
      color: var(--text);
      cursor: pointer;
      text-align: left;
      transition: all 0.2s ease;
    }
    .provider-btn:hover {
      background: rgba(255, 255, 255, 0.07);
      border-color: rgba(255, 255, 255, 0.2);
    }
    .provider-btn.active {
      border-color: var(--primary);
      background: rgba(56, 189, 248, 0.12);
      box-shadow: 0 0 16px rgba(56, 189, 248, 0.25);
    }
    .provider-name { font-weight: 600; font-size: 15px; margin-bottom: 2px; }
    .provider-badge { font-size: 11px; color: var(--success); font-weight: 500; }
    .form-group {
      margin-bottom: 18px;
    }
    label {
      display: block;
      font-size: 13px;
      font-weight: 500;
      color: var(--text-muted);
      margin-bottom: 6px;
    }
    input[type="text"], input[type="password"] {
      width: 100%;
      padding: 12px 14px;
      background: rgba(0, 0, 0, 0.4);
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 10px;
      color: #fff;
      font-family: inherit;
      font-size: 14px;
      transition: border-color 0.2s;
    }
    input:focus {
      outline: none;
      border-color: var(--primary);
      box-shadow: 0 0 10px rgba(56, 189, 248, 0.25);
    }
    .btn-row {
      display: flex;
      gap: 10px;
      margin-top: 24px;
    }
    button.btn {
      flex: 1;
      padding: 12px 18px;
      border-radius: 10px;
      border: none;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      transition: all 0.2s;
    }
    .btn-primary {
      background: linear-gradient(135deg, #0284c7, #0ea5e9);
      color: #fff;
    }
    .btn-primary:hover {
      background: linear-gradient(135deg, #0369a1, #0284c7);
      transform: translateY(-1px);
    }
    .btn-secondary {
      background: rgba(255, 255, 255, 0.08);
      color: #fff;
      border: 1px solid rgba(255, 255, 255, 0.12);
    }
    .btn-secondary:hover {
      background: rgba(255, 255, 255, 0.14);
    }
    .log-box {
      background: #060709;
      border: 1px solid rgba(255, 255, 255, 0.06);
      border-radius: 12px;
      height: 410px;
      overflow-y: auto;
      padding: 14px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 12px;
      line-height: 1.6;
    }
    .log-line {
      margin-bottom: 6px;
      word-break: break-all;
    }
    .log-time { color: #64748b; margin-right: 6px; }
    .log-type {
      display: inline-block;
      padding: 1px 6px;
      border-radius: 4px;
      font-size: 11px;
      font-weight: 600;
      margin-right: 6px;
    }
    .type-PZ { background: rgba(56, 189, 248, 0.2); color: #38bdf8; }
    .type-IA { background: rgba(168, 85, 247, 0.2); color: #c084fc; }
    .type-RESPOSTA { background: rgba(52, 211, 153, 0.2); color: #34d399; }
    .type-VOZ { background: rgba(16, 185, 129, 0.25); color: #6ee7b7; }
    .type-ERRO { background: rgba(248, 113, 113, 0.2); color: #f87171; }
    .type-CONFIG, .type-TESTE { background: rgba(251, 191, 36, 0.2); color: #fbbf24; }
    .alert-banner {
      padding: 12px 16px;
      border-radius: 10px;
      margin-top: 14px;
      font-size: 13px;
      display: none;
    }
    .alert-success { background: rgba(52, 211, 153, 0.15); color: #6ee7b7; border: 1px solid rgba(52, 211, 153, 0.3); }
    .alert-error { background: rgba(248, 113, 113, 0.15); color: #fca5a5; border: 1px solid rgba(248, 113, 113, 0.3); }
    .link-helper { font-size: 12px; color: var(--primary); text-decoration: none; margin-top: 4px; display: inline-block; }
    .link-helper:hover { text-decoration: underline; }
  </style>
</head>
<body>
  <header>
    <div class="brand">
      <div class="logo-badge">LS</div>
      <div>
        <h1>Living Survivors AI &mdash; Servidor Intermediário</h1>
        <p>Project Zomboid Build 42 &bull; Bridge Local em Node.js</p>
      </div>
    </div>
    <div class="status-pill" id="serverStatusPill">
      <div class="status-dot"></div>
      <span id="serverStatusText">PZ Detectado (Conectado)</span>
    </div>
  </header>

  <nav style="display:flex; gap:10px; padding:14px 32px 0; max-width:1400px; width:100%; margin:0 auto;">
    <button type="button" id="tabBtnMain" class="btn btn-primary" style="flex:0 0 auto; padding:10px 20px;" onclick="switchTab('main')">Principal (IA &amp; Monitor)</button>
    <button type="button" id="tabBtnVoices" class="btn btn-secondary" style="flex:0 0 auto; padding:10px 20px;" onclick="switchTab('voices')">Vozes &amp; Gerador de NPCs</button>
  </nav>

  <main id="tabMain">
    <!-- Card de Configuracao -->
    <div class="card">
      <div class="card-title">Configuração do Provedor de IA</div>
      <p class="card-desc">Escolha onde a inteligência dos sobreviventes será processada. Todas as chaves ficam armazenadas localmente no seu computador, fora dos arquivos do jogo.</p>

      <div class="form-group">
        <label for="providerSelect">Provedor de IA para Falas / Diálogos:</label>
        <select id="providerSelect" onchange="selectProvider(this.value)" style="width:100%; padding:11px 12px; border-radius:10px; background:rgba(15,23,42,0.85); color:#f8fafc; border:1px solid rgba(56,189,248,0.45); font-size:14px; font-weight:500;">
          <option value="lmstudio">LM Studio (Local — Roda na sua GPU)</option>
          <option value="ollama">Ollama (Local — Sem Internet)</option>
          <option value="gemini">Google Gemini (Nuvem Grátis — 15 RPM)</option>
          <option value="groq">Groq Cloud (Nuvem Grátis — Llama 3)</option>
          <option value="openai">OpenAI (GPT-4o-mini — Chave Própria)</option>
        </select>
      </div>

      <div class="form-group">
        <label for="characterProviderSelect">Provedor de IA para Geração de Personagens (Background):</label>
        <select id="characterProviderSelect" onchange="selectCharacterProvider(this.value)" style="width:100%; padding:11px 12px; border-radius:10px; background:rgba(15,23,42,0.85); color:#f8fafc; border:1px solid rgba(168,85,247,0.45); font-size:14px; font-weight:500;">
          <option value="same">Mesmo provedor das falas (Padrão)</option>
          <option value="lmstudio">LM Studio (Local — Roda na sua GPU)</option>
          <option value="ollama">Ollama (Local — Sem Internet)</option>
          <option value="gemini">Google Gemini (Nuvem Grátis — 15 RPM)</option>
          <option value="groq">Groq Cloud (Nuvem Grátis — Llama 3)</option>
          <option value="openai">OpenAI (GPT-4o-mini — Chave Própria)</option>
        </select>
      </div>

      <!-- Campo Gemini -->
      <div class="form-group" id="groupGemini">
        <label for="geminiKey">Chave de API do Google Gemini (Grátis):</label>
        <input type="password" id="geminiKey" placeholder="Cole sua chave AIzaSy..." />
        <a class="link-helper" href="https://aistudio.google.com/app/apikey" target="_blank">&rarr; Gerar chave gratuita no Google AI Studio (Sem cartão)</a>
      </div>

      <!-- Campo Groq -->
      <div class="form-group" id="groupGroq" style="display:none;">
        <label for="groqKey">Chave de API Groq (Grátis):</label>
        <input type="password" id="groqKey" placeholder="Cole sua chave gsk_..." />
        <a class="link-helper" href="https://console.groq.com/keys" target="_blank">&rarr; Obter chave gratuita na Groq Cloud</a>
      </div>

      <!-- Campo Ollama -->
      <div class="form-group" id="groupOllama" style="display:none;">
        <label for="ollamaUrl">URL do Servidor Ollama:</label>
        <input type="text" id="ollamaUrl" value="http://127.0.0.1:11434" />
        <label for="ollamaModel" style="margin-top:10px;">Nome do Modelo no Ollama:</label>
        <input type="text" id="ollamaModel" value="llama3:latest" placeholder="ex: llama3, qwen2.5:7b" />
      </div>

      <!-- Campo LM Studio -->
      <div class="form-group" id="groupLmstudio" style="display:none;">
        <label for="lmstudioUrl">URL do Servidor LM Studio:</label>
        <input type="text" id="lmstudioUrl" value="http://127.0.0.1:1234" />
        <label for="lmstudioModel" style="margin-top:10px;">ID do Modelo no LM Studio ("auto" usa o modelo carregado):</label>
        <input type="text" id="lmstudioModel" value="auto" placeholder="auto ou ex: qwen3.8-4b-distill" />
        <label for="lmstudioGpu" style="margin-top:10px;">Placa de Vídeo (GPU) para LM Studio:</label>
        <select id="lmstudioGpu" style="width:100%; padding:10px; border-radius:8px; background:rgba(15,23,42,0.85); color:#f8fafc; border:1px solid rgba(255,255,255,0.14);">
          <option value="app">LM Studio App Padrão (porta 1234)</option>
        </select>
        <label for="lmstudioGguf" style="margin-top:10px;">Modelo GGUF (quando selecionar GPU específica):</label>
        <div style="display:flex; gap:8px;">
          <select id="lmstudioGguf" style="flex:1; padding:10px; border-radius:8px; background:rgba(15,23,42,0.85); color:#f8fafc; border:1px solid rgba(255,255,255,0.14);">
            <option value="">Carregando modelos...</option>
          </select>
          <button type="button" class="btn btn-secondary" onclick="applyLmStudioGpu()">Aplicar GPU</button>
        </div>
      </div>

      <!-- Campo OpenAI -->
      <div class="form-group" id="groupOpenai" style="display:none;">
        <label for="openaiKey">Chave de API OpenAI:</label>
        <input type="password" id="openaiKey" placeholder="Cole sua chave sk-..." />
      </div>

      <!-- Seletor de Motor TTS e GPU -->
      <div class="form-group" style="margin-top: 14px; padding-top: 14px; border-top: 1px solid rgba(255,255,255,0.08);">
        <label for="ttsProviderSelect">Motor de Voz (TTS):</label>
        <select id="ttsProviderSelect" onchange="selectTtsProvider(this.value)" style="width:100%; padding:10px; border-radius:8px; background:rgba(15,23,42,0.85); color:#f8fafc; border:1px solid rgba(52,211,153,0.45); font-size:14px; font-weight:500;">
          <option value="kokoro">Kokoro-82M (Local — Leve, 54 vozes)</option>
          <option value="chatterbox-turbo">Chatterbox Turbo (Local — GPU, Tags de Emoção)</option>
          <option value="gemini">Google Gemini TTS (Nuvem)</option>
          <option value="sapi">Windows SAPI (Offline Básico)</option>
        </select>

        <div id="kokoroGpuGroup" style="margin-top:10px;">
          <label for="kokoroGpu">Placa de Vídeo (GPU) para Kokoro-TTS:</label>
          <div style="display:flex; gap:8px;">
            <select id="kokoroGpu" style="flex:1; padding:10px; border-radius:8px; background:rgba(15,23,42,0.85); color:#f8fafc; border:1px solid rgba(255,255,255,0.14);">
              <option value="cpu">CPU (Processador — Padrão)</option>
            </select>
            <button type="button" class="btn btn-secondary" style="flex:0 0 auto; padding:10px 14px;" onclick="applyKokoroGpu()">Aplicar GPU TTS</button>
          </div>
        </div>

        <div id="chatterboxGpuGroup" style="display:none; margin-top:10px;">
          <label for="chatterboxGpu">Placa de Vídeo (GPU) para Chatterbox Turbo:</label>
          <div style="display:flex; gap:8px;">
            <select id="chatterboxGpu" style="flex:1; padding:10px; border-radius:8px; background:rgba(15,23,42,0.85); color:#f8fafc; border:1px solid rgba(255,255,255,0.14);">
              <option value="auto">Automático (CUDA se disponível, senão CPU)</option>
            </select>
            <button type="button" class="btn btn-secondary" style="flex:0 0 auto; padding:10px 14px;" onclick="applyChatterboxGpu()">Aplicar GPU TTS</button>
          </div>
        </div>

        <div id="ttsTagsBox" style="margin-top:10px; padding:10px 12px; border-radius:8px; background:rgba(2,6,23,0.65); border:1px solid rgba(255,255,255,0.09); font-size:12px; color:#cbd5e1; line-height:1.45;"></div>
      </div>

      <div class="btn-row">
        <button class="btn btn-primary" onclick="saveConfiguration()">Salvar Configuração</button>
        <button class="btn btn-secondary" onclick="testConnection()">Testar Geração de Texto</button>
      </div>

      <div class="alert-banner" id="alertBox"></div>
    </div>

    <!-- Card de Logs ao Vivo -->
    <div class="card">
      <div class="card-title">Monitor de Conversas em Tempo Real</div>
      <p class="card-desc">Acompanhe as falas do jogador enviadas a partir do Project Zomboid e as respostas geradas pela IA.</p>
      <div class="log-box" id="logContainer">
        <div class="log-line"><span class="log-time">[00:00:00]</span><span class="log-type type-PZ">INFO</span>Aguardando conexões do Project Zomboid...</div>
      </div>
    </div>
  </main>

  <!-- Aba 2: Criador de NPCs & Testador de Vozes Kokoro -->
  <section id="tabVoices" style="display:none; flex-direction:column; gap:20px; max-width:1400px; width:100%; margin:0 auto; padding:24px 32px;">
    <div class="card">
      <div class="card-title">Criador de NPCs &amp; Testador de Vozes Kokoro</div>
      <p class="card-desc">Gere um personagem aleatório com a IA, ajuste voz/tom/descrição/frase, teste sem salvar ou clique em <strong>Salvar</strong> para adicionar à lista abaixo.</p>

      <div style="display:grid; grid-template-columns: 1.6fr 1fr; gap:12px; margin-bottom:12px;">
        <div>
          <label for="npcNameInput">Nome do Personagem:</label>
          <input type="text" id="npcNameInput" placeholder="Ex: Marcos Silva..." />
        </div>
        <div>
          <label for="genCity">Cidade de Spawn (<span id="mapResTotal">5843</span> casas):</label>
          <select id="genCity" onchange="refreshNpcPromptPreview()" style="width:100%; padding:10px; border-radius:8px; background:rgba(15,23,42,0.85); color:#f8fafc; border:1px solid rgba(255,255,255,0.14);">
            <option value="random" selected>Aleatória (Todo Knox Country)</option>
          </select>
        </div>
      </div>

      <div style="display:grid; grid-template-columns: 1fr 1fr 1fr; gap:12px; margin-bottom:12px;">
        <div>
          <label for="genAgeRange">Faixa de Idade (Aleatório):</label>
          <select id="genAgeRange" onchange="refreshNpcPromptPreview()" style="width:100%; padding:10px; border-radius:8px; background:rgba(15,23,42,0.85); color:#f8fafc; border:1px solid rgba(255,255,255,0.14);">
            <option value="random" selected>Aleatório</option>
            <option value="0-12">0 - 12 anos</option>
            <option value="12-18">12 - 18 anos</option>
            <option value="18-25">18 - 25 anos</option>
            <option value="25-35">25 - 35 anos</option>
            <option value="35-50">35 - 50 anos</option>
            <option value="50-65">50 - 65 anos</option>
            <option value="65-90">65 - 90 anos</option>
          </select>
        </div>
        <div>
          <label for="genGender">Sexo (Aleatório):</label>
          <select id="genGender" onchange="refreshNpcPromptPreview()" style="width:100%; padding:10px; border-radius:8px; background:rgba(15,23,42,0.85); color:#f8fafc; border:1px solid rgba(255,255,255,0.14);">
            <option value="random" selected>Aleatório</option>
            <option value="male">Masculino</option>
            <option value="female">Feminino</option>
          </select>
        </div>
        <div>
          <label for="genPersonality">Personalidade:</label>
          <select id="genPersonality" onchange="refreshNpcPromptPreview()" style="width:100%; padding:10px; border-radius:8px; background:rgba(15,23,42,0.85); color:#f8fafc; border:1px solid rgba(255,255,255,0.14);">
            <option value="random" selected>Aleatório</option>
            <option value="Corajoso e protetor">Corajoso e protetor</option>
            <option value="Cauteloso e desconfiado">Cauteloso e desconfiado</option>
            <option value="Sarcástico e pragmático">Sarcástico e pragmático</option>
            <option value="Empático e calmo">Empático e calmo</option>
            <option value="Teimoso e impulsivo">Teimoso e impulsivo</option>
            <option value="Analítico e organizado">Analítico e organizado</option>
            <option value="Assustado e ansioso">Assustado e ansioso</option>
            <option value="Carismático e otimista">Carismático e otimista</option>
            <option value="Solitário e frio">Solitário e frio</option>
            <option value="Irônico e bem-humorado">Irônico e bem-humorado</option>
          </select>
        </div>
      </div>

      <div style="display:grid; grid-template-columns: 1fr 1fr 1fr; gap:12px; margin-bottom:12px;">
        <div>
          <label for="testVoiceSelect">Voz Kokoro (<span id="voiceCountLabel">54</span>):</label>
          <select id="testVoiceSelect" style="width:100%; padding:10px; border-radius:8px; background:rgba(15,23,42,0.85); color:#f8fafc; border:1px solid rgba(255,255,255,0.14);">
            <option value="pf_dora">pf_dora (PT Feminina)</option>
          </select>
        </div>
        <div>
          <label for="testVoiceLang">Idioma / Sotaque:</label>
          <select id="testVoiceLang" style="width:100%; padding:10px; border-radius:8px; background:rgba(15,23,42,0.85); color:#f8fafc; border:1px solid rgba(255,255,255,0.14);">
            <option value="pt-br" selected>Português (pt-br)</option>
            <option value="en-us">Inglês US (en-us)</option>
            <option value="en-gb">Inglês UK (en-gb)</option>
            <option value="es">Espanhol (es)</option>
            <option value="fr-fr">Francês (fr-fr)</option>
            <option value="it">Italiano (it)</option>
            <option value="ja">Japonês (ja)</option>
            <option value="zh">Chinês (zh)</option>
            <option value="hi">Hindi (hi)</option>
          </select>
        </div>
        <div>
          <label for="testVoiceMode">Efeito de Áudio:</label>
          <select id="testVoiceMode" style="width:100%; padding:10px; border-radius:8px; background:rgba(15,23,42,0.85); color:#f8fafc; border:1px solid rgba(255,255,255,0.14);">
            <option value="FACE_TO_FACE" selected>Presencial (Voz Limpa)</option>
            <option value="RADIO">Rádio 102.2 MHz (Walkie-Talkie)</option>
          </select>
        </div>
      </div>

      <div style="display:grid; grid-template-columns: 1fr 1fr; gap:12px; margin-bottom:12px;">
        <div>
          <label for="testVoicePitch">Pitch (Tom): <strong id="testVoicePitchLabel" style="color:#38bdf8;">1.00x</strong></label>
          <input type="range" id="testVoicePitch" min="0.75" max="1.35" step="0.02" value="1.00" style="width:100%; accent-color:#38bdf8; cursor:pointer;" oninput="document.getElementById('testVoicePitchLabel').textContent = Number(this.value).toFixed(2) + 'x'" />
        </div>
        <div>
          <label for="testVoiceSpeed">Velocidade: <strong id="testVoiceSpeedLabel" style="color:#38bdf8;">1.00x</strong></label>
          <input type="range" id="testVoiceSpeed" min="0.75" max="1.35" step="0.05" value="1.00" style="width:100%; accent-color:#38bdf8; cursor:pointer;" oninput="document.getElementById('testVoiceSpeedLabel').textContent = Number(this.value).toFixed(2) + 'x'" />
        </div>
      </div>

      <div style="margin-bottom:12px;">
        <label for="npcDescInput">Descrição / Background do NPC:</label>
        <textarea id="npcDescInput" rows="6" placeholder="História, profissão, personalidade, aparência e localização em Knox Country..." style="width:100%; min-height:150px; padding:10px; border-radius:8px; background:rgba(15,23,42,0.85); color:#f8fafc; border:1px solid rgba(255,255,255,0.14); font-family:inherit; resize:vertical;"></textarea>
      </div>

      <div style="margin-bottom:12px;">
        <label for="testVoiceText">Frase de Teste:</label>
        <textarea id="testVoiceText" rows="2" style="width:100%; padding:10px; border-radius:8px; background:rgba(15,23,42,0.85); color:#f8fafc; border:1px solid rgba(255,255,255,0.14); font-family:inherit; resize:vertical;">Ei! Cuidado ali na esquina, tem dois infectados perto daquele carro de polícia!</textarea>
      </div>

      <div style="margin-bottom:12px;">
        <label for="npcPromptPreview">Prompt enviado para a LLM (prévia antes de gerar):</label>
        <textarea id="npcPromptPreview" rows="5" readonly style="width:100%; padding:10px; border-radius:8px; background:rgba(2,6,23,0.75); color:#94a3b8; border:1px solid rgba(255,255,255,0.1); font-family:'JetBrains Mono', monospace; font-size:11.5px; line-height:1.45; resize:vertical;"></textarea>
      </div>

      <div class="btn-row" style="margin-top:14px;">
        <button type="button" class="btn btn-secondary" id="btnRandomNpc" onclick="generateDraftNpc()">Aleatório</button>
        <button type="button" class="btn btn-secondary" id="btnRandomPhrase" onclick="generateRandomPhrase()">Nova Frase Aleatória</button>
        <button type="button" class="btn btn-primary" onclick="testCustomVoice()">Executar</button>
        <button type="button" class="btn btn-secondary" style="border:1px solid rgba(52,211,153,0.45); color:#34d399;" onclick="saveCurrentNpcToList()">Salvar</button>
      </div>
      <div class="alert-banner" id="voiceAlertBox"></div>
    </div>

    <!-- Card: Mapa Interativo do Project Zomboid (Build 42) -->
    <div class="card">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:10px;">
        <div>
          <div class="card-title" style="margin-bottom:2px;">Mapa Interativo do Project Zomboid (Build 42)</div>
          <div style="font-size:0.82rem; color:var(--text-muted);">Arraste para mover &bull; Scroll para zoom &bull; Clique para marcar ponto vermelho e capturar coordenadas reais</div>
        </div>
        <div style="display:flex; gap:8px; align-items:center;">
          <select id="mapJumpCity" onchange="jumpMapToSelectedCity()" style="padding:8px 10px; border-radius:8px; background:rgba(15,23,42,0.85); color:#f8fafc; border:1px solid rgba(255,255,255,0.14); font-size:0.84rem;">
            <option value="">Ir para cidade...</option>
          </select>
          <button type="button" class="btn btn-secondary" style="padding:8px 12px; font-size:0.84rem; flex:0 0 auto;" onclick="resetPzMapView()">Resetar Visão</button>
        </div>
      </div>

      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:10px; padding:8px 12px; border-radius:8px; background:rgba(15,23,42,0.7); border:1px solid rgba(255,255,255,0.08); font-size:0.84rem;">
        <div id="mapClickedInfo" style="color:#f87171; font-weight:600;">Clique no mapa para marcar um ponto vermelho (X, Y, Z=0).</div>
        <div id="mapHoverCoord" style="font-family:'JetBrains Mono', monospace; color:#94a3b8;">Cursor: X=--, Y=--</div>
      </div>

      <div style="position:relative; width:100%;">
        <canvas id="pzMapCanvas" style="width:100%; height:460px; display:block; border-radius:10px; background:#09111a; cursor:grab; border:1px solid rgba(255,255,255,0.12);"></canvas>

        <!-- Controle vertical de Andares (Eixo Z: Poroes/Bunkers <-> Arranha-ceus) -->
        <div style="position:absolute; right:14px; top:50%; transform:translateY(-50%); display:flex; flex-direction:column; align-items:center; width:46px; background:rgba(15,23,42,0.88); border:1px solid rgba(255,255,255,0.18); border-radius:999px; box-shadow:0 8px 24px rgba(0,0,0,0.45); backdrop-filter:blur(8px); overflow:hidden; user-select:none;">
          <button type="button" title="Subir andar (+Z)" onclick="changePzFloor(1)" style="width:100%; height:44px; background:transparent; border:none; color:#f8fafc; font-size:22px; font-weight:600; cursor:pointer; line-height:1;">+</button>
          <div onclick="setPzFloor(0)" title="Clique para voltar ao Térreo (Z=0)" style="width:100%; padding:6px 2px; text-align:center; border-top:1px solid rgba(255,255,255,0.1); border-bottom:1px solid rgba(255,255,255,0.1); cursor:pointer;">
            <div style="font-size:10px; color:#94a3b8; letter-spacing:0.5px;">ANDAR</div>
            <div id="mapFloorLabel" style="font-size:13px; font-weight:700; color:#38bdf8; font-family:'JetBrains Mono', monospace;">Z=0</div>
          </div>
          <button type="button" title="Descer andar (-Z)" onclick="changePzFloor(-1)" style="width:100%; height:44px; background:transparent; border:none; color:#f8fafc; font-size:22px; font-weight:600; cursor:pointer; line-height:1;">&minus;</button>
        </div>
      </div>
    </div>

    <!-- Card: Lista de NPCs Salvos -->
    <div class="card">
      <div class="card-title">NPCs Salvos (<span id="genCountLabel">0</span>)</div>
      <p class="card-desc">Clique em um personagem salvo para ver o background completo, coordenadas no mapa Build 42, relações e conversar com ele.</p>

      <div style="display:grid; grid-template-columns: 280px 1fr; gap:16px;">
        <div>
          <div id="genList" style="max-height:340px; overflow-y:auto; display:flex; flex-direction:column; gap:6px;">
            <div style="font-size:0.84rem; color:var(--text-muted);">Nenhum NPC salvo ainda.</div>
          </div>
        </div>
        <div id="genDetailBox" style="background:rgba(15,23,42,0.65); border:1px solid rgba(255,255,255,0.08); border-radius:10px; padding:14px;">
          <div style="color:var(--text-muted); font-size:0.9rem;">Use <strong>Aleatório</strong> ou preencha os campos acima e clique em <strong>Salvar</strong>.</div>
        </div>
      </div>
    </div>
  </section>

  <script>
    let currentProvider = "gemini";
    let currentCharacterProvider = "same";
    let currentTtsProvider = "kokoro";
    let ttsModelsCatalog = [];

    async function loadTtsModels(selectedId) {
      try {
        const res = await fetch('/api/tts/models');
        const data = await res.json();
        if (!data.ok || !Array.isArray(data.models)) return;
        ttsModelsCatalog = data.models;
        const sel = document.getElementById('ttsProviderSelect');
        if (sel) {
          sel.innerHTML = ttsModelsCatalog.map(m =>
            '<option value="' + m.id + '">' + escHtml(m.label) + '</option>'
          ).join('');
        }
        selectTtsProvider(selectedId || data.active || 'kokoro');
      } catch (e) {}
    }

    function selectTtsProvider(id) {
      currentTtsProvider = id || 'kokoro';
      const sel = document.getElementById('ttsProviderSelect');
      if (sel) sel.value = currentTtsProvider;
      const kGrp = document.getElementById('kokoroGpuGroup');
      const cbGrp = document.getElementById('chatterboxGpuGroup');
      if (kGrp) kGrp.style.display = currentTtsProvider === 'kokoro' ? 'block' : 'none';
      if (cbGrp) cbGrp.style.display = currentTtsProvider === 'chatterbox-turbo' ? 'block' : 'none';
      const tagsBox = document.getElementById('ttsTagsBox');
      if (tagsBox) {
        const info = ttsModelsCatalog.find(m => m.id === currentTtsProvider);
        if (info) {
          const tagsHtml = (info.tags && info.tags.length > 0)
            ? info.tags.map(t => '<code style="color:#6ee7b7; background:rgba(16,185,129,0.12); padding:1px 5px; border-radius:4px;">' + escHtml(t.tag) + '</code> ' + escHtml(t.description)).join(' &bull; ')
            : 'Nenhuma tag especial suportada neste motor.';
          tagsBox.innerHTML = '<strong>Tags para a LLM (' + escHtml(info.id) + '):</strong> ' + tagsHtml;
        } else {
          tagsBox.textContent = '';
        }
      }
    }

    async function loadChatterboxDevices(selectedGpu, retryCount = 0) {
      try {
        const res = await fetch('/api/chatterbox/devices');
        const data = await res.json();
        const sel = document.getElementById('chatterboxGpu');
        if (!sel || !data.ok) return;
        sel.innerHTML = '';
        for (const d of (data.devices || [])) {
          const opt = document.createElement('option');
          opt.value = d.id;
          opt.textContent = d.label;
          sel.appendChild(opt);
        }
        sel.value = selectedGpu || data.selectedGpu || data.activeDevice || 'auto';
        if (!data.online && currentTtsProvider === 'chatterbox-turbo' && retryCount < 6) {
          setTimeout(() => loadChatterboxDevices(selectedGpu, retryCount + 1), 3000);
        }
      } catch (e) {}
    }

    async function applyChatterboxGpu() {
      const device = document.getElementById('chatterboxGpu')?.value || 'auto';
      showAlert('Alterando GPU do Chatterbox Turbo para [' + device + ']...', false);
      try {
        const res = await fetch('/api/chatterbox/gpu', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ device })
        });
        const data = await res.json();
        showAlert(data.ok ? data.message : ('Erro: ' + (data.error || 'falha')), !data.ok);
      } catch (e) {
        showAlert('Erro ao alterar GPU do Chatterbox: ' + e.message, true);
      }
    }

    function switchTab(tab) {
      const isMain = tab !== 'voices';
      document.getElementById('tabMain').style.display = isMain ? 'grid' : 'none';
      document.getElementById('tabVoices').style.display = isMain ? 'none' : 'flex';
      document.getElementById('tabBtnMain').className = 'btn ' + (isMain ? 'btn-primary' : 'btn-secondary');
      document.getElementById('tabBtnVoices').className = 'btn ' + (isMain ? 'btn-secondary' : 'btn-primary');
      if (!isMain) {
        setTimeout(() => { ensurePzMapLoaded(); resizeAndDrawPzMap(); }, 30);
      }
    }

    function updateProviderGroupsVisibility() {
      const activeSet = new Set([currentProvider]);
      if (currentCharacterProvider && currentCharacterProvider !== 'same') {
        activeSet.add(currentCharacterProvider);
      }
      document.getElementById('groupGemini').style.display = activeSet.has('gemini') ? 'block' : 'none';
      document.getElementById('groupGroq').style.display = activeSet.has('groq') ? 'block' : 'none';
      document.getElementById('groupOllama').style.display = activeSet.has('ollama') ? 'block' : 'none';
      document.getElementById('groupLmstudio').style.display = activeSet.has('lmstudio') ? 'block' : 'none';
      document.getElementById('groupOpenai').style.display = activeSet.has('openai') ? 'block' : 'none';
    }

    function selectProvider(p) {
      currentProvider = p;
      const sel = document.getElementById('providerSelect');
      if (sel) sel.value = p;
      updateProviderGroupsVisibility();
    }

    function selectCharacterProvider(p) {
      currentCharacterProvider = p || 'same';
      const sel = document.getElementById('characterProviderSelect');
      if (sel) sel.value = currentCharacterProvider;
      updateProviderGroupsVisibility();
    }

    async function loadConfig() {
      try {
        const res = await fetch('/api/config');
        const data = await res.json();
        if (data.characterProvider) selectCharacterProvider(data.characterProvider);
        if (data.provider) selectProvider(data.provider);
        if (data.geminiKey) document.getElementById('geminiKey').value = data.geminiKey;
        if (data.groqKey) document.getElementById('groqKey').value = data.groqKey;
        if (data.ollamaUrl) document.getElementById('ollamaUrl').value = data.ollamaUrl;
        if (data.ollamaModel) document.getElementById('ollamaModel').value = data.ollamaModel;
        if (data.lmstudioUrl) document.getElementById('lmstudioUrl').value = data.lmstudioUrl;
        if (data.lmstudioModel) document.getElementById('lmstudioModel').value = data.lmstudioModel;
        await loadLmStudioDevices(data.lmstudioGpu, data.lmstudioGgufPath);
        await loadTtsModels(data.ttsProvider || 'kokoro');
        await loadKokoroDevices(data.kokoroGpu);
        await loadChatterboxDevices(data.chatterboxGpu);
        if (data.openaiKey) document.getElementById('openaiKey').value = data.openaiKey;
        const volEl = document.getElementById('voiceVolume');
        if (volEl && typeof data.voiceVolume === 'number') {
          const pct = Math.round(data.voiceVolume * 100);
          volEl.value = pct;
          const volLbl = document.getElementById('voiceVolumeLabel');
          if (volLbl) volLbl.textContent = pct + '%';
        }
      } catch (e) {
        console.error(e);
      }
    }

    async function loadLmStudioDevices(selectedGpu, selectedGguf) {
      try {
        const res = await fetch('/api/lmstudio/devices');
        const data = await res.json();
        const gpuSel = document.getElementById('lmstudioGpu');
        const ggufSel = document.getElementById('lmstudioGguf');
        if (!gpuSel || !ggufSel) return;

        gpuSel.innerHTML = '<option value="app">LM Studio App Padrão (porta 1234)</option>';
        for (const d of (data.devices || [])) {
          const opt = document.createElement('option');
          opt.value = d.id;
          opt.textContent = d.id + ': ' + d.label;
          gpuSel.appendChild(opt);
        }
        gpuSel.value = selectedGpu || data.selectedGpu || 'app';

        ggufSel.innerHTML = '';
        if (!data.models || data.models.length === 0) {
          ggufSel.innerHTML = '<option value="">Nenhum arquivo .gguf encontrado</option>';
        } else {
          for (const m of data.models) {
            const opt = document.createElement('option');
            opt.value = m.path;
            opt.textContent = m.name + ' (' + m.sizeGb + ' GB)';
            ggufSel.appendChild(opt);
          }
          const targetPath = selectedGguf || data.selectedGgufPath;
          if (targetPath) ggufSel.value = targetPath;
        }
      } catch (e) {}
    }

    async function applyLmStudioGpu() {
      const deviceId = document.getElementById('lmstudioGpu').value;
      const modelPath = document.getElementById('lmstudioGguf').value;
      showAlert('Aplicando configuração de GPU (' + deviceId + ')... aguarde.', false);
      try {
        const res = await fetch('/api/lmstudio/gpu', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deviceId, modelPath })
        });
        const data = await res.json();
        if (data.ok) {
          if (data.lmstudioUrl) document.getElementById('lmstudioUrl').value = data.lmstudioUrl;
          showAlert(data.message, false);
        } else {
          showAlert('Erro ao aplicar GPU: ' + (data.error || 'falha desconhecida'), true);
        }
      } catch (e) {
        showAlert('Erro ao aplicar GPU: ' + e.message, true);
      }
    }

    async function loadKokoroDevices(selectedGpu, retryCount = 0) {
      try {
        const res = await fetch('/api/kokoro/devices');
        const data = await res.json();
        const sel = document.getElementById('kokoroGpu');
        if (!sel || !data.ok) return;
        sel.innerHTML = '';
        for (const d of (data.devices || [])) {
          const opt = document.createElement('option');
          opt.value = d.id;
          opt.textContent = d.label;
          sel.appendChild(opt);
        }
        sel.value = selectedGpu || data.selectedGpu || data.activeDevice || 'cpu';
        if (!data.online && retryCount < 6) {
          setTimeout(() => loadKokoroDevices(selectedGpu, retryCount + 1), 2500);
        }
      } catch (e) {}
    }

    async function applyKokoroGpu() {
      const device = document.getElementById('kokoroGpu')?.value || 'cpu';
      showAlert('Alterando GPU do Kokoro-TTS para [' + device + ']...', false);
      try {
        const res = await fetch('/api/kokoro/gpu', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ device })
        });
        const data = await res.json();
        if (data.ok) {
          showAlert(data.message, false);
        } else {
          showAlert('Erro ao alterar GPU do Kokoro: ' + (data.error || 'falha'), true);
        }
      } catch (e) {
        showAlert('Erro ao alterar GPU do Kokoro: ' + e.message, true);
      }
    }

    async function saveConfiguration() {
      const volEl = document.getElementById('voiceVolume');
      const kokoroGpu = document.getElementById('kokoroGpu')?.value || 'cpu';
      const chatterboxGpu = document.getElementById('chatterboxGpu')?.value || 'auto';
      const ttsProvider = document.getElementById('ttsProviderSelect')?.value || currentTtsProvider || 'kokoro';
      const characterProvider = document.getElementById('characterProviderSelect')?.value || 'same';
      const lmstudioGpu = document.getElementById('lmstudioGpu')?.value || 'app';
      const lmstudioGgufPath = document.getElementById('lmstudioGguf')?.value || '';
      const payload = {
        provider: currentProvider,
        characterProvider,
        ttsProvider,
        geminiKey: document.getElementById('geminiKey').value.trim(),
        groqKey: document.getElementById('groqKey').value.trim(),
        ollamaUrl: document.getElementById('ollamaUrl').value.trim(),
        ollamaModel: document.getElementById('ollamaModel').value.trim(),
        lmstudioUrl: document.getElementById('lmstudioUrl').value.trim(),
        lmstudioModel: document.getElementById('lmstudioModel').value.trim() || 'auto',
        lmstudioGpu,
        lmstudioGgufPath,
        openaiKey: document.getElementById('openaiKey').value.trim(),
        kokoroGpu,
        chatterboxGpu
      };
      if (volEl) {
        payload.voiceVolume = Math.round(Number(volEl.value || 150)) / 100;
      }

      try {
        const res = await fetch('/api/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        showAlert(data.message || 'Configuração salva!', false);
      } catch (e) {
        showAlert('Erro ao salvar configuração: ' + e.message, true);
      }
    }

    async function testConnection() {
      showAlert('Gerando frase aleatória de teste com o provedor ativo...', false);
      try {
        const res = await fetch('/api/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({})
        });
        const data = await res.json();
        if (data.success) {
          showAlert('Frase gerada: "' + data.result.reply + '"', false);
        } else {
          showAlert('Falha no teste de texto: ' + data.error, true);
        }
      } catch (e) {
        showAlert('Erro ao testar: ' + e.message, true);
      }
    }

    async function testRadioVoice() {
      showAlert('Sintetizando voz juvenil de 12 anos da Clarice + Bip e filtro de Walkie-Talkie... ouça nos alto-falantes!', false);
      try {
        const res = await fetch('/api/test-voice', { method: 'POST' });
        const data = await res.json();
        if (data.success) {
          showAlert('Tocando transmissão de rádio (' + data.voice.durationSec + 's via ' + data.voice.ttsSource + ')!', false);
        } else {
          showAlert('Falha no teste de voz: ' + data.error, true);
        }
      } catch (e) {
        showAlert('Erro no teste de voz: ' + e.message, true);
      }
    }

    function showAlert(msg, isError) {
      for (const id of ['alertBox', 'voiceAlertBox']) {
        const box = document.getElementById(id);
        if (!box) continue;
        box.textContent = msg;
        box.className = 'alert-banner ' + (isError ? 'alert-error' : 'alert-success');
        box.style.display = 'block';
        setTimeout(() => { box.style.display = 'none'; }, 8000);
      }
    }

    async function pollLogs() {
      try {
        const res = await fetch('/api/logs');
        const logs = await res.json();
        const container = document.getElementById('logContainer');
        if (logs.length > 0) {
          container.innerHTML = logs.map(l => \`
            <div class="log-line">
              <span class="log-time">[\${l.timestamp}]</span>
              <span class="log-type type-\${l.type}">\${l.type}</span>
              \${l.message}
            </div>
          \`).join('');
        }
      } catch (e) {}
    }

    let voicePresets = [];

    function formatKokoroVoiceLabel(v) {
      const prefixMap = {
        pf: "PT-BR Fem", pm: "PT-BR Masc",
        af: "EN-US Fem", am: "EN-US Masc",
        bf: "EN-UK Fem", bm: "EN-UK Masc",
        ef: "ES Fem", em: "ES Masc",
        ff: "FR Fem", hf: "HI Fem", hm: "HI Masc",
        if: "IT Fem", im: "IT Masc",
        jf: "JA Fem", jm: "JA Masc",
        zf: "ZH Fem", zm: "ZH Masc"
      };
      const p = v.slice(0, 2);
      const tag = prefixMap[p] || p.toUpperCase();
      return v + " (" + tag + ")";
    }

    async function loadVoices() {
      try {
        const res = await fetch('/api/voices');
        const data = await res.json();
        if (!data.ok) return;
        voicePresets = data.presets || [];
        const presetSel = document.getElementById('testVoicePreset');
        if (presetSel && voicePresets.length) {
          presetSel.innerHTML = voicePresets.map(p =>
            '<option value="' + p.id + '">' + p.label + '</option>'
          ).join('');
        }
        const voiceSel = document.getElementById('testVoiceSelect');
        const countLabel = document.getElementById('voiceCountLabel');
        if (voiceSel && Array.isArray(data.voices)) {
          if (countLabel) countLabel.textContent = String(data.voices.length);
          const sorted = [...data.voices].sort((a, b) => {
            const aPt = a.startsWith('p') ? 0 : 1;
            const bPt = b.startsWith('p') ? 0 : 1;
            return aPt - bPt || a.localeCompare(b);
          });
          voiceSel.innerHTML = sorted.map(v =>
            '<option value="' + v + '">' + formatKokoroVoiceLabel(v) + '</option>'
          ).join('');
          voiceSel.value = sorted.includes('pf_dora') ? 'pf_dora' : sorted[0];
        }
      } catch (e) {}
    }

    function onVoicePresetChange() {
      const id = document.getElementById('testVoicePreset').value;
      const preset = voicePresets.find(p => p.id === id);
      if (!preset) return;
      const voiceSel = document.getElementById('testVoiceSelect');
      if (voiceSel && preset.voice) voiceSel.value = preset.voice;
      const langSel = document.getElementById('testVoiceLang');
      if (langSel && preset.lang) langSel.value = preset.lang;
      const pitchEl = document.getElementById('testVoicePitch');
      if (pitchEl && preset.pitch) {
        pitchEl.value = preset.pitch;
        document.getElementById('testVoicePitchLabel').textContent = Number(preset.pitch).toFixed(2) + 'x';
      }
    }

    async function testCustomVoice() {
      const voice = document.getElementById('testVoiceSelect').value;
      const preset = document.getElementById('testVoicePreset')?.value || 'custom';
      const lang = document.getElementById('testVoiceLang').value;
      const mode = document.getElementById('testVoiceMode').value;
      const pitch = Number(document.getElementById('testVoicePitch').value);
      const speed = Number(document.getElementById('testVoiceSpeed').value);
      const text = document.getElementById('testVoiceText').value.trim();
      if (!text) {
        showAlert('Digite uma frase para testar a voz!', true);
        return;
      }
      showAlert('Gerando voz [' + voice + '] no Kokoro-82M...', false);
      try {
        const res = await fetch('/api/test-voice', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, voice, lang, mode, pitch, speed, preset: preset === 'custom' ? null : preset })
        });
        const data = await res.json();
        if (data.success) {
          showAlert('Tocando ' + voice + ' (' + data.voice.durationSec + 's via ' + data.voice.ttsSource + ')!', false);
        } else {
          showAlert('Falha no teste de voz: ' + data.error, true);
        }
      } catch (e) {
        showAlert('Erro no teste de voz: ' + e.message, true);
      }
    }

    let generatedChars = [];
    let selectedGenCharId = null;
    let currentDraftMeta = null;

    async function refreshNpcPromptPreview() {
      const box = document.getElementById('npcPromptPreview');
      if (!box) return;
      const city = document.getElementById('genCity')?.value || 'random';
      const gender = document.getElementById('genGender')?.value || 'random';
      const ageRange = document.getElementById('genAgeRange')?.value || 'random';
      const personality = document.getElementById('genPersonality')?.value || 'random';
      const fixedLocation = (pzMapMarker && currentDraftMeta?.spawnLocation && currentDraftMeta.spawnLocation.x === pzMapMarker.x && currentDraftMeta.spawnLocation.y === pzMapMarker.y)
        ? currentDraftMeta.spawnLocation
        : null;
      try {
        const res = await fetch('/api/characters/preview-prompt', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ city, gender, ageRange, personality, z: pzMapZ, fixedLocation })
        });
        const data = await res.json();
        if (data.ok && data.fullPrompt) {
          box.value = data.fullPrompt;
        }
      } catch (e) {}
    }

    async function generateDraftNpc() {
      const btn = document.getElementById('btnRandomNpc');
      const city = document.getElementById('genCity')?.value || 'random';
      const gender = document.getElementById('genGender')?.value || 'random';
      const ageRange = document.getElementById('genAgeRange')?.value || 'random';
      const personality = document.getElementById('genPersonality')?.value || 'random';
      if (btn) { btn.disabled = true; btn.textContent = 'Gerando...'; }
      showAlert('Gerando personagem aleatório + background + frase de teste com a IA...', false);
      try {
        const res = await fetch('/api/characters/generate-draft', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ city, gender, ageRange, personality, z: pzMapZ })
        });
        const data = await res.json();
        if (!data.ok || !data.character) {
          showAlert('Erro ao gerar rascunho: ' + (data.error || 'falha'), true);
          return;
        }
        const c = data.character;
        currentDraftMeta = c;
        if (c.promptSent) {
          const pBox = document.getElementById('npcPromptPreview');
          if (pBox) pBox.value = c.promptSent;
        }
        document.getElementById('npcNameInput').value = c.fullname || '';
        const descParts = [];
        if (c.profession) descParts.push(c.profession + ' (' + c.age + ' anos)');
        if (c.personality?.backstory) descParts.push(c.personality.backstory);
        if (c.spawnLocation) descParts.push('Local: ' + c.spawnLocation.town + ', ' + c.spawnLocation.street + ' (X=' + c.spawnLocation.x + ', Y=' + c.spawnLocation.y + ', Z=' + (c.spawnLocation.z ?? 0) + ')');
        if (c.quirk) descParts.push('Mania: ' + c.quirk);
        document.getElementById('npcDescInput').value = descParts.join(' | ');
        document.getElementById('testVoiceText').value = c.greeting || '';
        const voiceSel = document.getElementById('testVoiceSelect');
        if (voiceSel && c.kokoroVoice) voiceSel.value = c.kokoroVoice;
        const langSel = document.getElementById('testVoiceLang');
        if (langSel) langSel.value = 'pt-br';
        const pitchEl = document.getElementById('testVoicePitch');
        if (pitchEl && c.pitchFactor) {
          pitchEl.value = c.pitchFactor;
          document.getElementById('testVoicePitchLabel').textContent = Number(c.pitchFactor).toFixed(2) + 'x';
        }
        if (c.spawnLocation && Number.isFinite(c.spawnLocation.x)) {
          setMapMarker(c.spawnLocation.x, c.spawnLocation.y, false, c.spawnLocation.z ?? 0);
          focusMapOn(c.spawnLocation.x, c.spawnLocation.y, 2.4);
        }
        showAlert('Rascunho gerado: ' + c.fullname + '! Clique em Executar para ouvir ou Salvar para guardar na lista.', false);
      } catch (e) {
        showAlert('Erro ao gerar rascunho: ' + e.message, true);
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = 'Aleatório'; }
      }
    }

    async function generateRandomPhrase() {
      const btn = document.getElementById('btnRandomPhrase');
      const name = document.getElementById('npcNameInput')?.value.trim() || 'Sobrevivente';
      const description = document.getElementById('npcDescInput')?.value.trim() || '';
      const lang = document.getElementById('testVoiceLang')?.value || 'pt-br';
      const mode = document.getElementById('testVoiceMode')?.value || 'FACE_TO_FACE';
      if (btn) { btn.disabled = true; btn.textContent = 'Gerando frase...'; }
      try {
        const res = await fetch('/api/characters/random-phrase', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, description, lang, mode })
        });
        const data = await res.json();
        if (data.ok && data.phrase) {
          document.getElementById('testVoiceText').value = data.phrase;
          showAlert('Nova frase gerada! Clique em Executar para ouvir.', false);
        } else {
          showAlert('Erro ao gerar frase: ' + (data.error || 'falha'), true);
        }
      } catch (e) {
        showAlert('Erro ao gerar frase: ' + e.message, true);
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = 'Nova Frase Aleatória'; }
      }
    }

    async function saveCurrentNpcToList() {
      const name = document.getElementById('npcNameInput')?.value.trim();
      if (!name) {
        showAlert('Digite um Nome para salvar o personagem na lista!', true);
        return;
      }
      const base = currentDraftMeta || {};
      const payload = {
        ...base,
        fullname: name,
        description: document.getElementById('npcDescInput')?.value.trim() || '',
        greeting: document.getElementById('testVoiceText')?.value.trim() || '',
        kokoroVoice: document.getElementById('testVoiceSelect')?.value || 'pf_dora',
        lang: document.getElementById('testVoiceLang')?.value || 'pt-br',
        mode: document.getElementById('testVoiceMode')?.value || 'FACE_TO_FACE',
        pitchFactor: Number(document.getElementById('testVoicePitch')?.value || 1.0),
        speed: Number(document.getElementById('testVoiceSpeed')?.value || 1.0)
      };
      try {
        const res = await fetch('/api/characters/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (data.ok) {
          generatedChars = data.characters || generatedChars;
          selectedGenCharId = data.character.id;
          currentDraftMeta = data.character;
          renderCharacterList();
          renderSelectedCharacter();
          showAlert('NPC "' + data.character.fullname + '" salvo na lista!', false);
        } else {
          showAlert('Erro ao salvar: ' + (data.error || 'falha'), true);
        }
      } catch (e) {
        showAlert('Erro ao salvar: ' + e.message, true);
      }
    }

    function escHtml(s) {
      return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    async function loadCharacters() {
      try {
        const res = await fetch('/api/characters');
        const data = await res.json();
        if (!data.ok) return;
        generatedChars = data.characters || [];
        if (!selectedGenCharId && generatedChars.length > 0) {
          selectedGenCharId = generatedChars[0].id;
        }
        renderCharacterList();
        renderSelectedCharacter();
      } catch (e) {}
    }

    function renderCharacterList() {
      const box = document.getElementById('genList');
      const countEl = document.getElementById('genCountLabel');
      if (countEl) countEl.textContent = String(generatedChars.length);
      if (!box) return;
      if (generatedChars.length === 0) {
        box.innerHTML = '<div style="font-size:0.84rem; color:var(--text-muted);">Nenhum NPC gerado ainda.</div>';
        return;
      }
      box.innerHTML = generatedChars.map(c => {
        const active = c.id === selectedGenCharId;
        return '<div onclick="selectGeneratedChar(\\'' + c.id + '\\')" style="cursor:pointer; padding:8px 10px; border-radius:8px; border:1px solid ' + (active ? 'var(--primary)' : 'rgba(255,255,255,0.08)') + '; background:' + (active ? 'rgba(56,189,248,0.12)' : 'rgba(15,23,42,0.55)') + ';">'
          + '<div style="font-weight:600; font-size:0.88rem;">' + escHtml(c.fullname) + ' (' + c.age + 'a)</div>'
          + '<div style="font-size:0.76rem; color:var(--text-muted);">' + escHtml(c.profession) + ' · ' + escHtml(c.kokoroVoice) + '</div>'
          + '</div>';
      }).join('');
    }

    function selectGeneratedChar(id) {
      selectedGenCharId = id;
      renderCharacterList();
      renderSelectedCharacter();
      const c = generatedChars.find(x => x.id === id);
      if (c && c.spawnLocation && Number.isFinite(c.spawnLocation.x)) {
        setMapMarker(c.spawnLocation.x, c.spawnLocation.y, false, c.spawnLocation.z ?? 0);
        focusMapOn(c.spawnLocation.x, c.spawnLocation.y, 0.75);
      }
    }

    function renderSelectedCharacter() {
      const box = document.getElementById('genDetailBox');
      if (!box) return;
      const c = generatedChars.find(x => x.id === selectedGenCharId);
      if (!c) {
        box.innerHTML = '<div style="color:var(--text-muted); font-size:0.9rem;">Clique em <strong>Gerar Novo NPC</strong> para criar um personagem completo com a IA conectada.</div>';
        return;
      }
      const psy = c.psychology || {};
      const loc = c.spawnLocation || null;
      const locHtml = loc
        ? '<div style="font-size:0.82rem; color:#fbbf24; margin-bottom:6px;"><strong>Residência (Build 42):</strong> ' + escHtml(loc.town) + ' — ' + escHtml(loc.street) + ' (X=' + loc.x + ', Y=' + loc.y + ', Z=' + (loc.z || 0) + ') <a href="https://projectzomboidmap.com/?x=' + loc.x + '&y=' + loc.y + '&z=0" target="_blank" style="color:#38bdf8; text-decoration:underline; margin-left:6px;">Ver no Mapa</a></div>'
        : '';
      const rels = Array.isArray(c.relationships) && c.relationships.length > 0
        ? '<div style="font-size:0.82rem; color:#c084fc; margin-bottom:6px;"><strong>Relações:</strong> ' + c.relationships.map(r => escHtml(r.targetName || 'Sobrevivente') + ' (' + escHtml(r.relation) + ')').join(' · ') + '</div>'
        : '';
      box.innerHTML =
        '<div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; margin-bottom:10px;">'
        + '<div><div style="font-size:1.1rem; font-weight:700;">' + escHtml(c.fullname) + ' · ' + c.age + ' anos (' + (c.gender === 'female' ? 'Fem' : 'Masc') + ')</div>'
        + '<div style="font-size:0.84rem; color:#38bdf8;">' + escHtml(c.profession) + ' — ' + escHtml(c.personality?.trait || '') + '</div></div>'
        + '<div style="display:flex; gap:6px;">'
        + '<button type="button" class="btn btn-secondary" style="padding:6px 10px; font-size:0.8rem;" onclick="speakGeneratedGreeting()">Ouvir Saudação</button>'
        + '<button type="button" class="btn btn-secondary" style="padding:6px 10px; font-size:0.8rem; color:#f87171;" onclick="deleteGeneratedNpc(\\'' + c.id + '\\')">Excluir</button>'
        + '</div></div>'
        + locHtml
        + '<div style="font-size:0.86rem; line-height:1.45; margin-bottom:8px;"><strong>Backstory:</strong> ' + escHtml(c.personality?.backstory || '') + '</div>'
        + rels
        + '<div style="font-size:0.83rem; color:var(--text-muted); margin-bottom:6px;"><strong>Valores:</strong> ' + escHtml(psy.values || '') + '</div>'
        + '<div style="font-size:0.83rem; color:var(--text-muted); margin-bottom:6px;"><strong>Aparência:</strong> ' + escHtml(c.appearance || '') + ' · <strong>Mania:</strong> ' + escHtml(c.quirk || '') + '</div>'
        + '<div style="font-size:0.8rem; color:#34d399; margin-bottom:10px;">Voz Kokoro: <code>' + escHtml(c.kokoroVoice) + '</code> (pitch ' + c.pitchFactor + 'x) · Teimosia ' + (psy.stubbornness ?? 50) + ' | Empatia ' + (psy.empathy ?? 50) + ' | Coragem ' + (psy.courage ?? 50) + '</div>'
        + '<div style="font-size:0.85rem; background:rgba(0,0,0,0.28); padding:8px 10px; border-radius:8px; margin-bottom:10px; font-style:italic;">"' + escHtml(c.greeting || '') + '"</div>'
        + '<div style="display:flex; gap:8px; align-items:center;">'
        + '<input type="text" id="genChatInput" onkeydown="if(event.key===\\\'Enter\\\'){chatWithGeneratedNpc();}" placeholder="Falar com ' + escHtml(c.fullname) + '..." style="flex:1; padding:8px 10px; border-radius:8px; background:rgba(15,23,42,0.9); color:#f8fafc; border:1px solid rgba(255,255,255,0.14);" />'
        + '<button type="button" id="btnNpcMic" class="btn btn-secondary" style="flex:0 0 auto; padding:8px 12px; border:1px solid rgba(56,189,248,0.4);" onclick="toggleNpcMic()">Falar (Mic)</button>'
        + '<button type="button" class="btn btn-primary" style="flex:0 0 auto; padding:8px 14px;" onclick="chatWithGeneratedNpc()">Conversar + Ouvir</button>'
        + '</div>'
        + '<div id="genChatReply" style="margin-top:8px; font-size:0.86rem; color:#e2e8f0; max-height:140px; overflow-y:auto;"></div>';
      renderNpcChatHistory(c);
    }

    async function loadMapTowns() {
      try {
        const res = await fetch('/api/map/towns');
        const data = await res.json();
        if (!data.ok) return;
        const totalEl = document.getElementById('mapResTotal');
        if (totalEl) totalEl.textContent = String(data.totalResidences || 0);
        const sel = document.getElementById('genCity');
        if (sel && Array.isArray(data.towns)) {
          sel.innerHTML = '<option value="random" selected>Aleatória (Todo Knox Country)</option>' +
            data.towns.map(t => '<option value="' + escHtml(t.name) + '">' + escHtml(t.name) + ' (' + t.residenceCount + ' casas)</option>').join('');
        }
      } catch (e) {}
    }

    async function generateInfiniteCharacter() {
      const btn = document.getElementById('btnGenChar');
      const theme = document.getElementById('genTheme').value.trim();
      const city = document.getElementById('genCity').value;
      const gender = document.getElementById('genGender').value;
      if (btn) { btn.disabled = true; btn.textContent = 'Gerando...'; }
      showAlert('Pedindo para a IA criar um novo sobrevivente completo...', false);
      try {
        const res = await fetch('/api/characters/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ theme, city, gender })
        });
        const data = await res.json();
        if (data.ok && data.character) {
          generatedChars = data.characters || [data.character, ...generatedChars];
          selectedGenCharId = data.character.id;
          renderCharacterList();
          renderSelectedCharacter();
          showAlert('Novo NPC criado: ' + data.character.fullname + '!', false);
        } else {
          showAlert('Erro ao gerar personagem: ' + (data.error || 'falha desconhecida'), true);
        }
      } catch (e) {
        showAlert('Erro ao gerar personagem: ' + e.message, true);
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = 'Gerar Novo NPC'; }
      }
    }

    async function speakGeneratedGreeting() {
      const c = generatedChars.find(x => x.id === selectedGenCharId);
      if (!c) return;
      showAlert('Sintetizando saudação de ' + c.fullname + ' (' + c.kokoroVoice + ')...', false);
      try {
        const res = await fetch('/api/test-voice', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: c.greeting,
            voice: c.kokoroVoice,
            lang: 'pt-br',
            mode: 'FACE_TO_FACE',
            pitch: c.pitchFactor
          })
        });
        const data = await res.json();
        if (!data.success) showAlert('Erro na voz: ' + data.error, true);
      } catch (e) {
        showAlert('Erro na voz: ' + e.message, true);
      }
    }

    const npcChatHistories = {};
    let activeMicRec = null;
    let isMicListening = false;

    function renderNpcChatHistory(c) {
      const replyBox = document.getElementById('genChatReply');
      if (!replyBox || !c) return;
      const hist = npcChatHistories[c.id] || [];
      if (hist.length === 0) {
        replyBox.innerHTML = '';
        return;
      }
      replyBox.innerHTML = hist.map(h =>
        '<div style="margin-top:4px; line-height:1.35;">'
        + (h.role === 'user'
          ? '<span style="color:#94a3b8;"><strong>Você:</strong> ' + escHtml(h.text) + '</span>'
          : '<span style="color:#e2e8f0;"><strong>' + escHtml(c.fullname) + ':</strong> "' + escHtml(h.text) + '"</span>')
        + '</div>'
      ).join('');
      replyBox.scrollTop = replyBox.scrollHeight;
    }

    function toggleNpcMic() {
      const c = generatedChars.find(x => x.id === selectedGenCharId);
      if (!c) return;
      const btn = document.getElementById('btnNpcMic');
      const input = document.getElementById('genChatInput');
      const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SpeechRec) {
        showAlert('Seu navegador não suporta Web Speech API. Use Chrome ou Edge em http://localhost:3000!', true);
        return;
      }
      if (isMicListening && activeMicRec) {
        try { activeMicRec.stop(); } catch (e) {}
        return;
      }

      const rec = new SpeechRec();
      activeMicRec = rec;
      const langCode = String(c.lang || 'pt-br').toLowerCase();
      rec.lang = langCode.startsWith('en') ? 'en-US' : (langCode.startsWith('es') ? 'es-ES' : 'pt-BR');
      rec.interimResults = true;
      rec.continuous = false;

      rec.onstart = () => {
        isMicListening = true;
        if (btn) {
          btn.textContent = 'Ouvindo... (Clique p/ Parar)';
          btn.style.background = 'rgba(239, 68, 68, 0.25)';
          btn.style.borderColor = '#ef4444';
          btn.style.color = '#fca5a5';
        }
      };

      rec.onresult = (event) => {
        let interim = '';
        let finalText = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const tr = event.results[i][0].transcript;
          if (event.results[i].isFinal) finalText += tr;
          else interim += tr;
        }
        if (input) input.value = (finalText || interim).trim();
        if (finalText.trim()) {
          chatWithGeneratedNpc(finalText.trim());
        }
      };

      rec.onerror = (ev) => {
        showAlert('Erro no microfone (' + ev.error + '). Verifique a permissão de microfone no navegador.', true);
      };

      rec.onend = () => {
        isMicListening = false;
        activeMicRec = null;
        if (btn) {
          btn.textContent = 'Falar (Mic)';
          btn.style.background = '';
          btn.style.borderColor = 'rgba(56,189,248,0.4)';
          btn.style.color = '';
        }
      };

      try {
        rec.start();
      } catch (e) {
        showAlert('Não foi possível iniciar o microfone: ' + e.message, true);
      }
    }

    async function chatWithGeneratedNpc(overrideText = null) {
      const c = generatedChars.find(x => x.id === selectedGenCharId);
      if (!c) return;
      const input = document.getElementById('genChatInput');
      const replyBox = document.getElementById('genChatReply');
      const msg = String(overrideText !== null ? overrideText : (input?.value || '')).trim() || 'Oi, qual é a sua história?';
      if (!npcChatHistories[c.id]) npcChatHistories[c.id] = [];
      const historySnapshot = npcChatHistories[c.id].slice(-8);
      if (replyBox) {
        replyBox.innerHTML += '<div style="margin-top:4px; color:#94a3b8;"><strong>Você:</strong> ' + escHtml(msg) + ' <em>(pensando...)</em></div>';
        replyBox.scrollTop = replyBox.scrollHeight;
      }
      if (input) input.value = '';
      try {
        const res = await fetch('/api/characters/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ characterId: c.id, message: msg, history: historySnapshot, speak: true })
        });
        const data = await res.json();
        if (data.ok) {
          npcChatHistories[c.id].push({ role: 'user', text: msg });
          npcChatHistories[c.id].push({ role: 'model', text: data.reply });
          renderNpcChatHistory(c);
        } else {
          if (replyBox) replyBox.textContent = 'Erro: ' + data.error;
        }
      } catch (e) {
        if (replyBox) replyBox.textContent = 'Erro: ' + e.message;
      }
    }

    async function deleteGeneratedNpc(id) {
      try {
        const res = await fetch('/api/characters/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ characterId: id })
        });
        const data = await res.json();
        if (data.ok) {
          generatedChars = data.characters || [];
          selectedGenCharId = generatedChars[0]?.id || null;
          renderCharacterList();
          renderSelectedCharacter();
        }
      } catch (e) {}
    }

    // ---------------------------------------------------------
    // Mapa Interativo Build 42 (Canvas + Pan + Zoom + Pin)
    // ---------------------------------------------------------
    let pzMapData = null;
    let pzMapLoading = false;
    let pzMapCam = { x: 8500, y: 8000, scale: 0.055 };
    let pzMapMarker = null; // { x, y, z, label }
    let pzMapBound = false;
    let pzMapZ = 0;
    let pzZMeta = { minZ: -17, maxZ: 27, floorCounts: {} };
    const pzRoomsCache = {};

    async function ensurePzMapLoaded() {
      if (pzMapData) {
        resizeAndDrawPzMap();
        return;
      }
      if (pzMapLoading) return;
      pzMapLoading = true;
      const infoEl = document.getElementById('mapClickedInfo');
      if (infoEl && !pzMapMarker) infoEl.textContent = 'Carregando vetor e andares do mapa Build 42...';
      try {
        const [vRes, zRes] = await Promise.all([
          fetch('/api/map/vector'),
          fetch('/api/map/zlevels')
        ]);
        const data = await vRes.json();
        const zData = await zRes.json();
        if (zData.ok) {
          pzZMeta = { minZ: zData.minZ ?? -17, maxZ: zData.maxZ ?? 27, floorCounts: zData.floorCounts || {} };
        }
        if (data.ok) {
          pzMapData = data;
          const jumpSel = document.getElementById('mapJumpCity');
          if (jumpSel && Array.isArray(data.towns)) {
            jumpSel.innerHTML = '<option value="">Ir para cidade...</option>' +
              data.towns.map(t => '<option value="' + t.x + ',' + t.y + '">' + escHtml(t.name) + ' (' + t.x + ', ' + t.y + ')</option>').join('') +
              '<option value="5578,12463,-17">Bunker Militar Secreto (Z=-17)</option>' +
              '<option value="12640,1750,27">Edifício Bateman Louisville (Z=27)</option>';
          }
          if (!pzMapMarker && infoEl) {
            infoEl.textContent = 'Clique no mapa para marcar um ponto vermelho (X, Y, Z=0).';
          }
          bindPzMapEvents();
          if (pzMapMarker) {
            focusMapOn(pzMapMarker.x, pzMapMarker.y, 2.4);
          } else {
            resetPzMapView();
          }
        }
      } catch (e) {
        if (infoEl) infoEl.textContent = 'Erro ao carregar mapa: ' + e.message;
      } finally {
        pzMapLoading = false;
      }
    }

    async function loadFloorRooms(z) {
      const zi = Math.round(Number(z) || 0);
      if (pzRoomsCache[zi]) return pzRoomsCache[zi];
      try {
        const res = await fetch('/api/map/floor?z=' + zi);
        const d = await res.json();
        if (d.ok && Array.isArray(d.rooms)) {
          pzRoomsCache[zi] = d.rooms;
          return d.rooms;
        }
      } catch (e) {}
      return [];
    }

    async function setPzFloor(newZ) {
      const clamped = Math.max(pzZMeta.minZ ?? -17, Math.min(pzZMeta.maxZ ?? 27, Math.round(newZ)));
      pzMapZ = clamped;
      const lbl = document.getElementById('mapFloorLabel');
      if (lbl) {
        lbl.textContent = 'Z=' + clamped;
        lbl.style.color = clamped < 0 ? '#22d3ee' : (clamped > 0 ? '#fbbf24' : '#38bdf8');
      }
      await loadFloorRooms(clamped);
      resizeAndDrawPzMap();
      if (pzMapMarker) {
        setMapMarker(pzMapMarker.x, pzMapMarker.y, true, clamped);
      }
    }

    function changePzFloor(delta) {
      setPzFloor(pzMapZ + delta);
    }

    function resetPzMapView() {
      const canvas = document.getElementById('pzMapCanvas');
      if (!canvas || !pzMapData) return;
      const w = canvas.clientWidth || 900;
      const h = canvas.clientHeight || 460;
      const b = pzMapData.bounds || { minX: 0, minY: 0, maxX: 19800, maxY: 15900 };
      const bw = Math.max(1, b.maxX - b.minX);
      const bh = Math.max(1, b.maxY - b.minY);
      pzMapCam.scale = Math.min(w / bw, h / bh) * 0.92;
      pzMapCam.x = (b.minX + b.maxX) / 2;
      pzMapCam.y = (b.minY + b.maxY) / 2;
      resizeAndDrawPzMap();
    }

    function focusMapOn(wx, wy, zoomScale) {
      pzMapCam.x = Number(wx) || 8500;
      pzMapCam.y = Number(wy) || 8000;
      if (zoomScale) pzMapCam.scale = zoomScale;
      resizeAndDrawPzMap();
    }

    function jumpMapToSelectedCity() {
      const v = document.getElementById('mapJumpCity')?.value;
      if (!v) return;
      const parts = v.split(',');
      if (parts.length >= 2) {
        const x = Number(parts[0]), y = Number(parts[1]);
        const targetZ = parts.length >= 3 ? Number(parts[2]) : 0;
        setPzFloor(targetZ);
        focusMapOn(x, y, parts.length >= 3 ? 1.8 : 0.42);
      }
    }

    async function setMapMarker(wx, wy, updateDraftSpawn = true, wz = null) {
      const x = Math.round(wx);
      const y = Math.round(wy);
      const z = wz !== null ? Math.round(Number(wz) || 0) : pzMapZ;
      pzMapMarker = { x, y, z, label: 'X=' + x + ', Y=' + y + ', Z=' + z };
      resizeAndDrawPzMap();
      const infoEl = document.getElementById('mapClickedInfo');
      if (infoEl) infoEl.textContent = 'Ponto Vermelho: X=' + x + ', Y=' + y + ', Z=' + z + ' (consultando...)';
      try {
        const res = await fetch('/api/map/describe?x=' + x + '&y=' + y + '&z=' + z);
        const d = await res.json();
        if (d.ok) {
          pzMapMarker.label = d.town + ' | ' + d.street + ' (' + x + ', ' + y + ', Z=' + z + ')';
          if (infoEl) {
            infoEl.textContent = 'Ponto Vermelho: X=' + x + ', Y=' + y + ', Z=' + z + ' — ' + d.town + ' · ' + d.street + ' [' + d.buildingLabel + ']';
          }
          if (updateDraftSpawn) {
            if (!currentDraftMeta) currentDraftMeta = {};
            currentDraftMeta.spawnLocation = {
              town: d.town,
              baseTown: d.baseTown,
              street: d.street,
              x, y, z,
              buildingType: d.buildingLabel,
              buildingLabel: d.buildingLabel
            };
            refreshNpcPromptPreview();
          }
          resizeAndDrawPzMap();
        }
      } catch (e) {}
    }

    function bindPzMapEvents() {
      const canvas = document.getElementById('pzMapCanvas');
      if (!canvas || pzMapBound) return;
      pzMapBound = true;

      let dragging = false;
      let startClientX = 0, startClientY = 0;
      let startCamX = 0, startCamY = 0;
      let maxMoved = 0;

      const screenToWorld = (clientX, clientY) => {
        const rect = canvas.getBoundingClientRect();
        const sx = clientX - rect.left;
        const sy = clientY - rect.top;
        const wx = pzMapCam.x + (sx - rect.width / 2) / pzMapCam.scale;
        const wy = pzMapCam.y + (sy - rect.height / 2) / pzMapCam.scale;
        return { wx, wy, sx, sy, rect };
      };

      canvas.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        dragging = true;
        startClientX = e.clientX;
        startClientY = e.clientY;
        startCamX = pzMapCam.x;
        startCamY = pzMapCam.y;
        maxMoved = 0;
        canvas.style.cursor = 'grabbing';
      });

      window.addEventListener('mousemove', (e) => {
        const hoverEl = document.getElementById('mapHoverCoord');
        const rect = canvas.getBoundingClientRect();
        if (hoverEl && e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom) {
          const p = screenToWorld(e.clientX, e.clientY);
          hoverEl.textContent = 'Cursor: X=' + Math.round(p.wx) + ', Y=' + Math.round(p.wy);
        }
        if (!dragging) return;
        const dx = e.clientX - startClientX;
        const dy = e.clientY - startClientY;
        maxMoved = Math.max(maxMoved, Math.hypot(dx, dy));
        pzMapCam.x = startCamX - dx / pzMapCam.scale;
        pzMapCam.y = startCamY - dy / pzMapCam.scale;
        resizeAndDrawPzMap();
      });

      window.addEventListener('mouseup', (e) => {
        if (!dragging) return;
        dragging = false;
        canvas.style.cursor = 'grab';
        if (maxMoved < 5) {
          const rect = canvas.getBoundingClientRect();
          if (e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom) {
            const p = screenToWorld(e.clientX, e.clientY);
            setMapMarker(p.wx, p.wy, true);
          }
        }
      });

      canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        const pBefore = screenToWorld(e.clientX, e.clientY);
        const zoomFactor = e.deltaY < 0 ? 1.22 : (1 / 1.22);
        const nextScale = Math.max(0.03, Math.min(14.0, pzMapCam.scale * zoomFactor));
        pzMapCam.scale = nextScale;
        pzMapCam.x = pBefore.wx - (pBefore.sx - pBefore.rect.width / 2) / nextScale;
        pzMapCam.y = pBefore.wy - (pBefore.sy - pBefore.rect.height / 2) / nextScale;
        resizeAndDrawPzMap();
      }, { passive: false });

      window.addEventListener('resize', resizeAndDrawPzMap);
    }

    function resizeAndDrawPzMap() {
      const canvas = document.getElementById('pzMapCanvas');
      if (!canvas || canvas.offsetParent === null) return;
      const dpr = window.devicePixelRatio || 1;
      const cw = canvas.clientWidth || 900;
      const ch = canvas.clientHeight || 460;
      if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
        canvas.width = Math.round(cw * dpr);
        canvas.height = Math.round(ch * dpr);
      }
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Fundo Knox Country
      ctx.fillStyle = '#0c1614';
      ctx.fillRect(0, 0, cw, ch);

      if (!pzMapData) return;

      const s = pzMapCam.scale;
      const halfW = (cw / 2) / s;
      const halfH = (ch / 2) / s;
      const vMinX = pzMapCam.x - halfW;
      const vMaxX = pzMapCam.x + halfW;
      const vMinY = pzMapCam.y - halfH;
      const vMaxY = pzMapCam.y + halfH;

      const toSX = (wx) => (wx - pzMapCam.x) * s + cw / 2;
      const toSY = (wy) => (wy - pzMapCam.y) * s + ch / 2;

      // Grade de celulas (300x300) quando houver zoom medio
      if (s >= 0.08) {
        ctx.strokeStyle = 'rgba(255,255,255,0.04)';
        ctx.lineWidth = 1;
        const gx0 = Math.floor(vMinX / 300) * 300;
        const gy0 = Math.floor(vMinY / 300) * 300;
        ctx.beginPath();
        for (let x = gx0; x <= vMaxX; x += 300) {
          const sx = toSX(x);
          ctx.moveTo(sx, 0); ctx.lineTo(sx, ch);
        }
        for (let y = gy0; y <= vMaxY; y += 300) {
          const sy = toSY(y);
          ctx.moveTo(0, sy); ctx.lineTo(cw, sy);
        }
        ctx.stroke();
      }

      // Rios e Agua (com stroke da mesma cor para eliminar frestas de 1px entre celulas)
      ctx.fillStyle = '#153a5b';
      ctx.strokeStyle = '#153a5b';
      ctx.lineWidth = 1;
      for (const poly of (pzMapData.water || [])) {
        ctx.beginPath();
        for (let i = 0; i < poly.length; i += 2) {
          const sx = toSX(poly[i]);
          const sy = toSY(poly[i + 1]);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // Ruas locais (streets.xml) em zoom medio/alto
      if (s >= 0.22 && Array.isArray(pzMapData.streetLines)) {
        ctx.strokeStyle = 'rgba(71, 85, 105, 0.55)';
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const st of pzMapData.streetLines) {
          const pts = st[1];
          if (!pts || pts.length < 4) continue;
          ctx.lineWidth = Math.max(1.2, (st[0] || 8) * s * 0.65);
          ctx.beginPath();
          for (let i = 0; i < pts.length; i += 2) {
            const sx = toSX(pts[i]);
            const sy = toSY(pts[i + 1]);
            if (i === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.stroke();
        }
      }

      // Estradas e Ferrovias (Polygon vs LineString)
      for (const r of (pzMapData.roads || [])) {
        const t = r[0];
        const pts = r[1];
        const isLine = r[2] === 1;
        if (s < 0.05 && t === 'l') continue;
        const color = t === 'p' ? '#7c5f34' : (t === 'r' ? '#475569' : (t === 's' ? '#4b5563' : '#334155'));
        ctx.beginPath();
        for (let i = 0; i < pts.length; i += 2) {
          const sx = toSX(pts[i]);
          const sy = toSY(pts[i + 1]);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        if (isLine) {
          ctx.strokeStyle = color;
          ctx.lineWidth = Math.max(1.5, 4 * s);
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.stroke();
        } else {
          ctx.closePath();
          ctx.fillStyle = color;
          ctx.fill();
        }
      }

      // Predios e Residencias (esmaecem quando visualizando poroes ou andares superiores)
      const isGround = pzMapZ === 0;
      for (const b of (pzMapData.buildings || [])) {
        const bx = b[0], by = b[1], bw = b[2], bh = b[3], cat = b[4];
        if (bx + bw < vMinX || bx > vMaxX || by + bh < vMinY || by > vMaxY) continue;
        const sx = toSX(bx);
        const sy = toSY(by);
        const sw = Math.max(1.4, bw * s);
        const sh = Math.max(1.4, bh * s);
        if (isGround) {
          ctx.fillStyle = cat === 0 ? '#d97706' : (cat === 1 ? '#38bdf8' : '#94a3b8');
        } else {
          ctx.fillStyle = 'rgba(148, 163, 184, 0.14)';
        }
        ctx.fillRect(sx, sy, sw, sh);
      }

      // Salas e Comodos do Andar Atual (pzMapZ)
      const floorRooms = pzRoomsCache[pzMapZ] || [];
      if (floorRooms.length > 0 && (pzMapZ !== 0 || s >= 0.45)) {
        const roomFill = pzMapZ < 0 ? 'rgba(34, 211, 238, 0.55)' : (pzMapZ > 0 ? 'rgba(250, 204, 21, 0.52)' : 'rgba(251, 191, 36, 0.25)');
        const roomStroke = pzMapZ < 0 ? '#67e8f9' : (pzMapZ > 0 ? '#fde047' : 'rgba(255,255,255,0.22)');
        for (const rm of floorRooms) {
          const rx = rm[0], ry = rm[1], rw = rm[2], rh = rm[3], rName = rm[4];
          if (rx + rw < vMinX || rx > vMaxX || ry + rh < vMinY || ry > vMaxY) continue;
          const sx = toSX(rx);
          const sy = toSY(ry);
          const sw = Math.max(pzMapZ !== 0 ? 4 : 1.5, rw * s);
          const sh = Math.max(pzMapZ !== 0 ? 4 : 1.5, rh * s);
          ctx.fillStyle = roomFill;
          ctx.fillRect(sx, sy, sw, sh);
          if (s >= 0.6) {
            ctx.strokeStyle = roomStroke;
            ctx.lineWidth = 1;
            ctx.strokeRect(sx, sy, sw, sh);
          }
          if (s >= 2.2 && rName) {
            ctx.font = '10px JetBrains Mono, monospace';
            ctx.fillStyle = '#f8fafc';
            ctx.textAlign = 'center';
            ctx.fillText(rName, sx + sw / 2, sy + sh / 2 + 3);
          }
        }
      }

      // Nomes de Ruas (em zoom alto)
      if (s >= 0.45) {
        ctx.font = '11px Outfit, sans-serif';
        ctx.fillStyle = 'rgba(226,232,240,0.72)';
        ctx.textAlign = 'center';
        for (const st of (pzMapData.streets || [])) {
          if (st.x < vMinX || st.x > vMaxX || st.y < vMinY || st.y > vMaxY) continue;
          ctx.fillText(st.name, toSX(st.x), toSY(st.y));
        }
      }

      // Nomes das Cidades
      ctx.font = '600 13px Outfit, sans-serif';
      ctx.textAlign = 'center';
      for (const t of (pzMapData.towns || [])) {
        const sx = toSX(t.x);
        const sy = toSY(t.y);
        if (sx < -80 || sx > cw + 80 || sy < -30 || sy > ch + 30) continue;
        ctx.fillStyle = 'rgba(0,0,0,0.65)';
        ctx.fillText(t.name, sx + 1, sy + 1);
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(t.name, sx, sy);
      }

      // Marcadores de NPCs Salvos (sempre visiveis em qualquer andar Z)
      for (const c of generatedChars) {
        if (!c.spawnLocation) continue;
        const sx = toSX(c.spawnLocation.x);
        const sy = toSY(c.spawnLocation.y);
        if (sx < -20 || sx > cw + 20 || sy < -20 || sy > ch + 20) continue;
        const cz = Number(c.spawnLocation.z ?? 0);
        const sameZ = cz === pzMapZ;
        ctx.beginPath();
        ctx.arc(sx, sy, sameZ ? 4.5 : 5, 0, Math.PI * 2);
        ctx.fillStyle = sameZ ? '#34d399' : '#22d3ee';
        ctx.fill();
        ctx.strokeStyle = sameZ ? '#064e3b' : '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        if (!sameZ && s >= 0.2) {
          ctx.font = '600 10px JetBrains Mono, monospace';
          ctx.fillStyle = '#67e8f9';
          ctx.textAlign = 'left';
          ctx.fillText('Z=' + cz, sx + 7, sy + 3);
        }
      }

      // Marcador Vermelho do Clique / Spawn Atual (visivel mesmo quando Z != pzMapZ)
      if (pzMapMarker) {
        const mx = toSX(pzMapMarker.x);
        const my = toSY(pzMapMarker.y);
        const mz = Number(pzMapMarker.z ?? 0);
        const diffZ = mz !== pzMapZ;

        ctx.beginPath();
        ctx.arc(mx, my, 13, 0, Math.PI * 2);
        ctx.fillStyle = diffZ ? 'rgba(34, 211, 238, 0.22)' : 'rgba(239, 68, 68, 0.22)';
        ctx.fill();
        if (diffZ) {
          ctx.save();
          ctx.setLineDash([3, 3]);
          ctx.strokeStyle = mz < 0 ? '#22d3ee' : '#fbbf24';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.restore();
        }

        ctx.beginPath();
        ctx.arc(mx, my, 6, 0, Math.PI * 2);
        ctx.fillStyle = '#ef4444';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();

        const coordTag = '(' + pzMapMarker.x + ', ' + pzMapMarker.y + ', Z=' + mz + ')';
        ctx.font = '600 11px JetBrains Mono, monospace';
        const tw = ctx.measureText(coordTag).width;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.fillRect(mx + 8, my - 9, tw + 8, 17);
        ctx.fillStyle = diffZ ? '#67e8f9' : '#fca5a5';
        ctx.textAlign = 'left';
        ctx.fillText(coordTag, mx + 12, my + 3);
      }
    }

    loadConfig();
    loadVoices();
    loadMapTowns();
    loadCharacters();
    refreshNpcPromptPreview();
    setInterval(pollLogs, 1500);
  </script>
</body>
</html>`;
}

let kokoroChild = null;

async function startKokoroServerIfInstalled() {
  const ttsMode = String(config.ttsProvider || "kokoro").toLowerCase();
  if (ttsMode !== "kokoro" && ttsMode !== "auto") return;

  try {
    const ready = await ensureKokoroInstalled(addLog);
    if (!ready) return;
  } catch (setupErr) {
    addLog("AVISO", `Auto-download do Kokoro-82M falhou: ${setupErr.message}`);
    return;
  }

  const pyExe = path.join(__dirname, "kokoro-tts", ".venv", "Scripts", "python.exe");
  const script = path.join(__dirname, "kokoro-tts", "kokoro_server.py");
  const model = path.join(__dirname, "kokoro-tts", "models", "kokoro-v1.0.onnx");
  if (!fs.existsSync(pyExe) || !fs.existsSync(script) || !fs.existsSync(model)) return;

  try {
    kokoroChild = spawn(pyExe, [script], {
      cwd: path.join(__dirname, "kokoro-tts"),
      env: { ...process.env, KOKORO_DEVICE: String(config.kokoroGpu || "cpu") },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    });
    kokoroChild.stdout.on("data", (d) => {
      const line = String(d || "").trim();
      if (line) addLog("VOZ", line);
    });
    kokoroChild.stderr.on("data", (d) => {
      const line = String(d || "").trim();
      if (line && !line.includes("UserWarning")) addLog("VOZ", `[Kokoro] ${line.slice(0, 140)}`);
    });
    kokoroChild.on("exit", () => { kokoroChild = null; });
    const cleanup = () => {
      if (kokoroChild && !kokoroChild.killed) {
        try { kokoroChild.kill(); } catch (e) {}
      }
    };
    process.on("exit", () => { cleanup(); lmGpu.stopGpuServer(); });
    process.on("SIGINT", () => { cleanup(); lmGpu.stopGpuServer(); process.exit(0); });
  } catch (e) {
    addLog("AVISO", `Não foi possível iniciar Kokoro-82M automaticamente: ${e.message}`);
  }
}

let chatterboxChild = null;

async function startChatterboxServerIfSelected() {
  const ttsMode = String(config.ttsProvider || "kokoro").toLowerCase();
  if (ttsMode !== "chatterbox-turbo" || chatterboxChild) return;
  try {
    const ready = await ensureChatterboxInstalled(addLog);
    if (!ready) return;
  } catch (setupErr) {
    addLog("AVISO", `Auto-instalação do Chatterbox Turbo falhou: ${setupErr.message}`);
    return;
  }
  const pyExe = path.join(__dirname, "chatterbox-tts", ".venv", "Scripts", "python.exe");
  const script = path.join(__dirname, "chatterbox-tts", "chatterbox_server.py");
  if (!fs.existsSync(pyExe) || !fs.existsSync(script)) return;
  try {
    chatterboxChild = spawn(pyExe, [script], {
      cwd: path.join(__dirname, "chatterbox-tts"),
      env: { ...process.env, CHATTERBOX_DEVICE: String(config.chatterboxGpu || "auto") },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    });
    chatterboxChild.stdout.on("data", (d) => {
      const line = String(d || "").trim();
      if (line) addLog("VOZ", line);
    });
    chatterboxChild.stderr.on("data", (d) => {
      const line = String(d || "").trim();
      if (line && !line.includes("UserWarning")) addLog("VOZ", `[Chatterbox] ${line.slice(0, 140)}`);
    });
    chatterboxChild.on("exit", () => { chatterboxChild = null; });
    process.on("exit", () => { if (chatterboxChild && !chatterboxChild.killed) try { chatterboxChild.kill(); } catch (e) {} });
  } catch (e) {
    addLog("AVISO", `Não foi possível iniciar Chatterbox Turbo: ${e.message}`);
  }
}

// Inicia servidor HTTP e pre-aquece worker nativo de audio do Windows
const PORT = config.port || 3000;
server.on("error", (err) => {
  if (err && err.code === "EADDRINUSE") {
    addLog("AVISO", `Porta ${PORT} já está em uso! Outra janela do Bridge Server provavelmente já está rodando em http://localhost:${PORT}.`);
  } else {
    addLog("ERRO", `Erro no servidor HTTP: ${err?.message || err}`);
  }
});

server.listen(PORT, async () => {
  const watched = getCandidateIpcDirs(true);
  addLog("CONFIG", `Servidor intermediario Living Survivors iniciado na porta ${PORT}!`);
  addLog("CONFIG", `Painel de controle: http://localhost:${PORT}`);
  addLog("CONFIG", `Canais IPC monitorados (${watched.length}): ${watched.join(" | ")}`);
  startKokoroServerIfInstalled();
  startChatterboxServerIfSelected();
  const usesLmStudio = config.provider === "lmstudio" || config.characterProvider === "lmstudio";
  if (usesLmStudio && config.lmstudioGpu && config.lmstudioGpu !== "app" && config.lmstudioGgufPath) {
    lmGpu.startOnGpu(config.lmstudioGpu, config.lmstudioGgufPath, 1235, addLog).catch((e) => {
      addLog("AVISO", `GPU dedicada (${config.lmstudioGpu}) não iniciou automaticamente: ${e.message}`);
    });
  }
  try {
    const st = await audioIO.getStatus();
    addLog("VOZ", `Motor de Voz e Rádio pronto! Microfones detectados no Windows: ${st.micDevices} (${st.micSummary || "Padrão"})`);
  } catch (e) {
    addLog("AVISO", `Áudio inicializado em modo contingência: ${e.message}`);
  }
  try {
    startBackgroundVisionRefresh(isGameActive);
    addLog("VISAO", "Visão Multimodal 3D + Captura de Tela em Tempo Real do Jogo ativada!");
  } catch (e) {
    addLog("AVISO", `Visão 3D em segundo plano indisponível: ${e.message}`);
  }
});
