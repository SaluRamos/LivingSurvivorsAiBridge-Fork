/**
 * Living Survivors AI - ipc-bridge.js
 * Comunicação IPC com Project Zomboid Build 42 (heartbeat, comandos de voz e diálogos).
 */

const fs = require("fs");
const path = require("path");
const { generateDialogue, generateVoiceDialogue, generateSocialDialogue } = require("./ai-providers");
const { audioIO, enhanceCapturedMicWav } = require("./audio-io");
const { speakElenaReply } = require("./voice-engine");
const { getConfig, loadGeneratedCharacters, addLog } = require("./config-store");
const { Character } = require("./domain/Character");

// Localiza todos os diretorios IPC possiveis do Project Zomboid Build 42:
// - B42 atual: Zomboid/mod_storage/livingsurvivorsai (Publico) e livingsurvivorsai_dev (ADM/DEV)
// - B42 legado: Zomboid/Lua
const IPC_REQ_NAME = "living_ai_request.json";
const IPC_RES_NAME = "living_ai_response.json";
const IPC_VOICE_NAME = "living_voice_cmd.json";
const IPC_HB_NAME = "living_heartbeat.json";
const IPC_ROSTER_NAME = "living_npc_roster.json";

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

    const customList = loadGeneratedCharacters();
    const rawSurv = requestData.survivor || {};
    const matchedCustom = customList.find(c =>
      c && (c.id === rawSurv.id || String(c.fullname || "").toLowerCase() === String(rawSurv.fullname || "").toLowerCase())
    );
    const survivor = matchedCustom || customList[0] || { ...rawSurv, fullname: rawSurv.fullname || "Sobrevivente" };
    const questContext = requestData.questContext || null;
    const isVoiceInput = requestData.isVoiceInput === true;
    const voiceReplyEnabled = requestData.voiceReplyEnabled !== false;

    // -----------------------------------------------------------------
    // CHAMADA PROATIVA NO WALKIE-TALKIE (SEM ESPERA DE LLM)
    // -----------------------------------------------------------------
    if (requestData.isProactiveCall === true) {
      const proactiveText = sanitizeInputString(requestData.proactiveText || "");
      const sName = survivor.fullname || "Sobrevivente";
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
            const vRes = await speakElenaReply(getConfig(), proactiveText, questContext, addLog, {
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

      const socialRes = await generateSocialDialogue(getConfig(), requestData, addLog);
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
        aiResult = await generateVoiceDialogue(getConfig(), survivor, normalized.wavBuffer, cleanHistory, questContext, addLog);
        playerTranscript = aiResult.playerTranscript || "[Mensagem de voz]";
        addLog("PZ", `[${modeTag} | VOZ] Jogador disse: "${playerTranscript}"`);
      }
    } else {
      const playerMsg = sanitizeInputString(requestData.playerMessage || "");
      addLog("PZ", `[${modeTag}] Para "${survivor.fullname}": "${playerMsg}"`);
      addLog("IA", `Processando via [${getConfig().provider.toUpperCase()}]...`);
      aiResult = await generateDialogue(
        getConfig(),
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
      friendshipDelta: Number(aiResult.friendshipDelta || 0),
      romanceDelta: Number(aiResult.romanceDelta || 0),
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
          const vRes = await speakElenaReply(getConfig(), cleanReply, questContext, addLog, aiResult, survivor);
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

let ipcPollingStarted = false;

function startIpcPolling() {
  if (ipcPollingStarted) return;
  ipcPollingStarted = true;
  // Polling IPC rapido: 90ms para comandos de microfone e 200ms para requisicoes de dialogo
  setInterval(checkVoiceControlCommands, 90);
  setInterval(checkZomboidRequests, 200);
}

function normalizeUnitScore(val, fallback = 0.5) {
  let num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  // Regra critica: usar > 2 (nunca > 1) para nao transformar 1.05 em 0.01!
  if (num > 2) num = num / 100;
  return Math.max(0, Math.min(1, Number(num.toFixed(2))));
}

function buildRosterPayload(characters) {
  const list = Array.isArray(characters) ? characters : [];
  const compact = list
    .filter(c => c && c.spawnLocation && Number.isFinite(Number(c.spawnLocation.x)) && Number.isFinite(Number(c.spawnLocation.y)))
    .map((c, idx) => Character.fromJSON(c).toRosterEntry(idx));
  return { updatedAt: new Date().toISOString(), npcs: compact };
}

function syncNpcRosterToIpc(characters) {
  const payloadObj = buildRosterPayload(characters);
  const payload = JSON.stringify(payloadObj);
  const dirs = getCandidateIpcDirs(false);
  for (const dir of dirs) {
    try {
      safeWriteFileSync(path.join(dir, IPC_ROSTER_NAME), payload);
    } catch (e) {}
  }
  return payloadObj.npcs.length;
}

function getIpcStatus() {
  return {
    zomboidDetected: isGameActive(),
    zomboidProcAlive: isZomboidProcAlive,
    activeIpcDir,
    watchedIpcDirs: getCandidateIpcDirs(),
    isProcessing
  };
}

module.exports = {
  getCandidateIpcDirs,
  isGameActive,
  getIpcStatus,
  checkVoiceControlCommands,
  checkZomboidRequests,
  buildRosterPayload,
  syncNpcRosterToIpc,
  startIpcPolling
};
