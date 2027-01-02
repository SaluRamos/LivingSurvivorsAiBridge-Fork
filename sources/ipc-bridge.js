/**
 * Living Survivors AI - sources/ipc-bridge.js
 * Comunicação IPC com Project Zomboid Build 42:
 *   - Sincronização de roster (living_npc_roster.json) com rótulos dos enums do Bridge;
 *   - Escuta contínua do microfone (VAD) quando em jogo: ao falar e ficar 3s em silêncio,
 *     transcreve via STT, envia à LLM ativa do NPC, persiste deltas/memória, envia resposta
 *     ao jogo (living_ai_response.json) e sintetiza a voz TTS.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { exec } = require("child_process");
const { generateCharacterChatReply } = require("./character-generator");
const { transcribeWavBuffer } = require("./stt-engine");
const { audioIO, enhanceCapturedMicWav } = require("./audio-io");
const { speakElenaReply } = require("./voice-engine");
const {
  getConfig,
  loadGeneratedCharacters,
  saveGeneratedCharacters,
  getCharacterMemory,
  updateCharacterMemory,
  getGroupChatMemory,
  updateGroupChatMemory,
  addLog
} = require("./config-store");
const { getTrustLevelInfo, getFriendshipLevelInfo, getRomanceLevelInfo } = require("./relationships");
const { getRelationshipEnumsCatalog } = require("./domain/relationship-enums");
const { Character } = require("./domain/Character");
const { resolveVoiceTargetCharacter } = require("./domain/npc-routing");
const { planLootWithLlm } = require("./loot-planner");
const { attemptNpcConversation, normalizeNpcSocialConfig } = require("./domain/npc-social");
const { playNpcSocialVoiceCommand } = require("./domain/npc-social-audio");
const { enrichWorldTelemetry, summarizeWorldTelemetry } = require("./domain/world-telemetry");

const IPC_REQ_NAME = "living_ai_request.json";
const IPC_RES_NAME = "living_ai_response.json";
const IPC_LOOT_REQ_NAME = "living_loot_request.json";
const IPC_LOOT_RES_NAME = "living_loot_response.json";
const IPC_VOICE_NAME = "living_voice_cmd.json";
const IPC_STATUS_UPDATE_NAME = "living_status_update.json";
const IPC_ENUM_REQ_NAME = "living_enum_request.json";
const IPC_ENUMS_NAME = "living_relationship_enums.json";
const IPC_HB_NAME = "living_heartbeat.json";
const IPC_ROSTER_NAME = "living_npc_roster.json";
const IPC_NPC_SOCIAL_REQ_NAME = "living_npc_social_request.json";
const IPC_NPC_SOCIAL_RES_NAME = "living_npc_social_response.json";
const IPC_NPC_SOCIAL_VOICE_REQ_NAME = "living_npc_social_voice_cmd.json";
const IPC_NPC_SOCIAL_VOICE_RES_NAME = "living_npc_social_voice_status.json";
const VAD_SILENCE_MS = 3000;
const syncedEnumDirs = new Set();

function getZomboidRootDir() {
  const userProfile = process.env.USERPROFILE || process.env.HOME || "";
  return path.join(userProfile, "Zomboid");
}

function getZomboidLuaDir() {
  const luaDir = path.join(getZomboidRootDir(), "Lua");
  if (!fs.existsSync(luaDir)) {
    try { fs.mkdirSync(luaDir, { recursive: true }); } catch (e) {}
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

  addDir(path.join(zomboidModStorageDir, "livingsurvivorsai"));
  addDir(path.join(zomboidModStorageDir, "livingsurvivorsai_dev"));

  try {
    if (fs.existsSync(zomboidModStorageDir)) {
      const entries = fs.readdirSync(zomboidModStorageDir, { withFileTypes: true });
      for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        const full = path.join(zomboidModStorageDir, ent.name);
        if (
          ent.name.toLowerCase().includes("living") ||
          fs.existsSync(path.join(full, IPC_HB_NAME)) ||
          fs.existsSync(path.join(full, IPC_REQ_NAME)) ||
          fs.existsSync(path.join(full, IPC_LOOT_REQ_NAME))
        ) {
          addDir(full);
        }
      }
    }
  } catch (e) {}

  addDir(zomboidLuaDir);
  if (dirs.length === 0) dirs.push(zomboidLuaDir);
  cachedCandidateDirs = dirs;
  return dirs;
}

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
      if (e && e.code === "ENOENT") return "";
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
  const key = norm.toLowerCase();
  if (key !== String(activeIpcDir || "").toLowerCase()) {
    activeIpcDir = norm;
    addLog("IPC", `Canal IPC ativo conectado: ${activeIpcDir}`);
  }
  if (!syncedEnumDirs.has(key)) {
    try {
      syncRelationshipEnumsToIpc([norm]);
    } catch (e) {}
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

function sanitizeForPzFont(str) {
  return String(str || "")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u2014\u2013]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\uFFFD+/g, "")
    .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|\uD83C[\uDF00-\uDFFF]|\uD83D[\uDC00-\uDE4F]/g, "")
    .trim();
}

function extractQuickFacts(userMsg, existingFacts = []) {
  const txt = String(userMsg || "").trim();
  if (!txt) return [];
  const lower = txt.toLowerCase();
  const found = [];

  const nameMatch = txt.match(/(?:meu nome [eé]|me chamo|pode me chamar de|eu sou (?:o|a)?)\s+([A-ZÀ-Ú][a-zà-ú]{1,20}(?:\s+[A-ZÀ-Ú][a-zà-ú]{1,20})?)/i);
  if (nameMatch && nameMatch[1]) {
    const cleanName = nameMatch[1].trim();
    if (!/^(um|uma|de|do|da|aqui|agora|seu|sua)$/i.test(cleanName)) {
      found.push(`A pessoa em contato disse que se chama ${cleanName}.`);
    }
  }
  if (/\b(prometo|juro|te ajudo|vou te ajudar|pode contar comigo|vou voltar)\b/i.test(lower)) {
    found.push(`A pessoa em contato fez uma promessa: "${txt.slice(0, 90)}"`);
  }
  if (/\b(toma|te dou|trouxe|dividir|divido)\b.{0,25}\b(comida|agua|água|remedio|remédio|curativo|arma|munição|municao|gasolina)\b/i.test(lower)) {
    found.push(`A pessoa em contato ofereceu/dividiu suprimentos: "${txt.slice(0, 90)}"`);
  }
  if (/\b(vou te matar|atirar em voc[eê]|te roubar|cala a boca|idiota|babaca)\b/i.test(lower)) {
    found.push(`A pessoa em contato foi hostil/ameaçadora: "${txt.slice(0, 90)}"`);
  }
  if (/\b(amo voc[eê]|gosto de voc[eê]|me apaixonei|namora|beijar)\b/i.test(lower)) {
    found.push(`A pessoa em contato demonstrou afeto romântico: "${txt.slice(0, 90)}"`);
  }

  const normalizeFact = (fact) => String(fact).replace(/^O jogador\b/i, "A pessoa em contato").toLowerCase();
  const existingSet = new Set(existingFacts.map(normalizeFact));
  return found.filter((f) => !existingSet.has(normalizeFact(f)));
}

let latestHeartbeatData = null;
let isZomboidProcAlive = false;
let isCheckingProc = false;
let lastProcessCheckTime = 0;

function checkZomboidProcessAsync() {
  const now = Date.now();
  if (isCheckingProc || now - lastProcessCheckTime < 10000) return;
  lastProcessCheckTime = now;
  isCheckingProc = true;
  try {
    const cp = exec('tasklist /FI "IMAGENAME eq ProjectZomboid64.exe" /NH', { timeout: 4000 }, (err, stdout) => {
      isCheckingProc = false;
      isZomboidProcAlive = Boolean(!err && stdout && stdout.toLowerCase().includes("projectzomboid64"));
    });
    if (cp) cp.on("error", () => { isCheckingProc = false; });
  } catch (e) {
    isCheckingProc = false;
  }
}

function readZomboidHeartbeat() {
  const dirs = getCandidateIpcDirs();
  const now = Date.now();
  let bestDir = null;
  let bestMtime = 0;
  let bestHb = null;

  for (const dir of dirs) {
    const hbFile = path.join(dir, IPC_HB_NAME);
    const stats = safeStatSync(hbFile);
    if (!stats || stats.mtimeMs <= bestMtime) continue;

    if (now - stats.mtimeMs < 12000) {
      const raw = safeReadFileSync(hbFile).trim();
      if (raw) {
        try {
          const hb = JSON.parse(raw);
          bestMtime = stats.mtimeMs;
          bestDir = dir;
          bestHb = hb;
        } catch (e) {}
      }
    }
  }

  if (bestDir && bestHb && bestHb.inGame !== false) {
    setActiveIpcDir(bestDir);
    latestHeartbeatData = bestHb;
    return true;
  }

  latestHeartbeatData = null;
  return false;
}

function isGameActive() {
  checkZomboidProcessAsync();
  return readZomboidHeartbeat();
}

let gamePreviouslyActive = false;
let isProcessing = false;
let processingStartedAt = 0;
let isProcessingLoot = false;
let lootProcessingStartedAt = 0;
let isProcessingSocial = false;
let isProcessingSocialVoice = false;
let socialPollStartedAt = 0;
let socialPairCursor = 0;
let socialAttemptCounter = 0;

function buildRelationshipEnumsPayload() {
  return getRelationshipEnumsCatalog();
}

function syncRelationshipEnumsToIpc(targetDirs = null) {
  const payloadObj = buildRelationshipEnumsPayload();
  const payload = toAsciiJson(payloadObj);
  const dirs = Array.isArray(targetDirs) && targetDirs.length > 0 ? targetDirs : getCandidateIpcDirs(false);
  let synced = 0;
  for (const dir of dirs) {
    try {
      if (safeWriteFileSync(path.join(dir, IPC_ENUMS_NAME), payload)) {
        syncedEnumDirs.add(path.normalize(dir).toLowerCase());
        synced++;
      }
    } catch (e) {}
  }
  return synced;
}

function buildRosterPayload(characters) {
  const list = Array.isArray(characters) ? characters : [];
  const compact = list
    .filter((c) => c && c.spawnLocation && Number.isFinite(Number(c.spawnLocation.x)) && Number.isFinite(Number(c.spawnLocation.y)))
    .map((c, idx) => Character.fromJSON(c).toRosterEntry(idx));
  return { updatedAt: new Date().toISOString(), npcs: compact };
}

function syncNpcRosterToIpc(characters) {
  const payloadObj = buildRosterPayload(characters);
  const { npcSocial, llmActionSwitches } = getConfig();
  payloadObj.legacyNpcSettings = { npcSocial, llmActionSwitches };
  const payload = toAsciiJson(payloadObj);
  const dirs = getCandidateIpcDirs(false);
  for (const dir of dirs) {
    try {
      safeWriteFileSync(path.join(dir, IPC_ROSTER_NAME), payload);
    } catch (e) {}
  }
  return payloadObj.npcs.length;
}

function resolveTargetCharacterRecord(targetRef) {
  const list = loadGeneratedCharacters();
  if (!Array.isArray(list) || list.length === 0) return { list: [], index: -1, record: null };

  if (targetRef && (targetRef.id || targetRef.fullname)) {
    const refId = String(targetRef.id || "").trim();
    const refName = String(targetRef.fullname || "").trim().toLowerCase();
    const idx = list.findIndex((c) =>
      c && ((refId && c.id === refId) || (refName && String(c.fullname || "").toLowerCase() === refName))
    );
    if (idx >= 0) {
      return { list, index: idx, record: list[idx] };
    }
  }
  return { list, index: 0, record: list[0] };
}

function resolveWorldContextForNpc(npcId, sourceData = null) {
  const id = String(npcId || "").trim();
  const gameTime = String(sourceData?.gameTime || latestHeartbeatData?.gameTime || "").trim();

  let hasWristWatch;
  if (id && sourceData?.npcWatches && typeof sourceData.npcWatches[id] === "boolean") {
    hasWristWatch = sourceData.npcWatches[id];
  } else if (id && sourceData?.npc?.id === id && typeof sourceData.npc.hasWristWatch === "boolean") {
    hasWristWatch = sourceData.npc.hasWristWatch;
  } else if (id && sourceData?.survivor?.id === id && typeof sourceData.survivor.hasWristWatch === "boolean") {
    hasWristWatch = sourceData.survivor.hasWristWatch;
  } else if (id && latestHeartbeatData?.npcWatches && typeof latestHeartbeatData.npcWatches[id] === "boolean") {
    hasWristWatch = latestHeartbeatData.npcWatches[id];
  } else if (id && latestHeartbeatData?.nearestNpc?.id === id && typeof latestHeartbeatData.nearestNpc.hasWristWatch === "boolean") {
    hasWristWatch = latestHeartbeatData.nearestNpc.hasWristWatch;
  }

  let inventory = null;
  if (id && sourceData?.npcInventories && Array.isArray(sourceData.npcInventories[id])) {
    inventory = sourceData.npcInventories[id];
  } else if (id && sourceData?.npc?.id === id && Array.isArray(sourceData.npc.inventory)) {
    inventory = sourceData.npc.inventory;
  } else if (id && sourceData?.survivor?.id === id && Array.isArray(sourceData.survivor.inventory)) {
    inventory = sourceData.survivor.inventory;
  } else if (id && latestHeartbeatData?.npcInventories && Array.isArray(latestHeartbeatData.npcInventories[id])) {
    inventory = latestHeartbeatData.npcInventories[id];
  } else if (id && latestHeartbeatData?.nearestNpc?.id === id && Array.isArray(latestHeartbeatData.nearestNpc.inventory)) {
    inventory = latestHeartbeatData.nearestNpc.inventory;
  }

  const hasWorldTelemetry = Boolean(
    sourceData?.worldTelemetry && typeof sourceData.worldTelemetry === "object"
    || latestHeartbeatData?.worldTelemetry && typeof latestHeartbeatData.worldTelemetry === "object"
  );
  if (typeof hasWristWatch !== "boolean" && !Array.isArray(inventory) && !hasWorldTelemetry) return null;
  const ctx = {};
  if (typeof hasWristWatch === "boolean") {
    ctx.hasWristWatch = hasWristWatch;
    ctx.gameTime = gameTime;
  }
  if (Array.isArray(inventory)) {
    ctx.inventory = inventory;
  }
  const worldTelemetrySource = sourceData?.worldTelemetry || latestHeartbeatData?.worldTelemetry;
  if (worldTelemetrySource && typeof worldTelemetrySource === "object") {
    const enrichedTelemetry = enrichWorldTelemetry(worldTelemetrySource);
    if (enrichedTelemetry) {
      const visitSource = sourceData?.visitedAreas || latestHeartbeatData?.visitedAreas;
      const npcAreas = Array.isArray(visitSource)
        ? visitSource
        : (visitSource && id && Array.isArray(visitSource[id]) ? visitSource[id] : []);
      ctx.worldTelemetry = {
        ...enrichedTelemetry,
        visitedAreas: npcAreas
      };
    }
  }
  return ctx;
}

function getRuntimeWorldContextForNpc(npcId) {
  if (!isGameActive()) return null;
  const context = resolveWorldContextForNpc(npcId, null);
  const switches = getModActionSwitches(latestHeartbeatData);
  return switches ? { ...context, actionSwitches: switches } : context;
}

function getModActionSwitches(heartbeat) {
  const switches = heartbeat?.npcSettings?.llmActionSwitches;
  if (!switches || typeof switches !== "object" || Array.isArray(switches)) return null;
  const allowedIds = ["CUT_TREES", "GATHER", "LOOT_HOUSE", "FISH", "EAT", "DRINK", "IDLE", "TREAT_INJURIES"];
  const result = Object.fromEntries(allowedIds.filter((id) => typeof switches[id] === "boolean")
    .map((id) => [id, switches[id]]));
  if (result.TREAT_INJURIES === false) result.HEAL = false;
  return result;
}

function getModSocialConfig(config, heartbeat = latestHeartbeatData) {
  const social = heartbeat?.npcSettings?.npcSocial;
  return social && typeof social === "object" && !Array.isArray(social)
    ? { ...config, npcSocial: normalizeNpcSocialConfig(social) }
    : config;
}

function resolvePlayerAudioEndedAt(rawTs, fallbackMs = Date.now()) {
  const num = Number(rawTs);
  if (!Number.isFinite(num) || num <= 0) return fallbackMs;
  const now = Date.now();
  if (num > now + 5000 || now - num > 5 * 60 * 1000) return fallbackMs;
  return Math.min(num, now);
}

function computeResponseLatencyMs(playerAudioEndedAt, npcSpeechStartedAt) {
  const start = Number(playerAudioEndedAt);
  const end = Number(npcSpeechStartedAt);
  if (!Number.isFinite(start) || start <= 0 || !Number.isFinite(end) || end <= 0) {
    return null;
  }
  return Math.max(0, Math.round(end - start));
}

async function runCharacterDialogueTurn({
  targetRef,
  playerText,
  npcInitiated = false,
  requestId = null,
  resDir = null,
  voiceReplyEnabled = true,
  worldContext = null,
  playerAudioEndedAt = null,
  sttMs = 0,
  deps = null
}) {
  const getCfg = deps?.getConfig || getConfig;
  const loadChars = deps?.loadGeneratedCharacters || loadGeneratedCharacters;
  const saveChars = deps?.saveGeneratedCharacters || saveGeneratedCharacters;
  const syncRoster = deps?.syncNpcRosterToIpc || syncNpcRosterToIpc;
  const getMem = deps?.getCharacterMemory || getCharacterMemory;
  const updateMem = deps?.updateCharacterMemory || updateCharacterMemory;
  const useUnifiedGroup = !deps?.getCharacterMemory && !deps?.updateCharacterMemory;
  const genReply = deps?.generateCharacterChatReply || generateCharacterChatReply;
  const speakReply = deps?.speakElenaReply || speakElenaReply;
  const writeFile = deps?.safeWriteFileSync || safeWriteFileSync;
  const stopAudio = deps?.stopPlayback || (() => audioIO.stopPlayback());
  const logFn = deps?.addLog || addLog;

  const config = getCfg();
  const list = loadChars();
  let index = -1;
  let record = null;
  if (Array.isArray(list) && list.length > 0) {
    if (targetRef && (targetRef.id || targetRef.fullname)) {
      const refId = String(targetRef.id || "").trim();
      const refName = String(targetRef.fullname || "").trim().toLowerCase();
      index = list.findIndex((c) =>
        c && ((refId && c.id === refId) || (refName && String(c.fullname || "").toLowerCase() === refName))
      );
      if (index >= 0) {
        record = list[index];
      }
    }
    if (!record) {
      index = 0;
      record = list[0];
    }
  }
  if (!record) {
    logFn("AVISO", "Nenhum NPC cadastrado em generated-survivors.json para responder.");
    return null;
  }

  const turnAudioEndedAt = Number.isFinite(Number(playerAudioEndedAt)) && Number(playerAudioEndedAt) > 0
    ? Number(playerAudioEndedAt)
    : null;

  const charEntity = Character.fromJSON(record);
  const storedMem = getMem(charEntity.id);
  const groupMem = useUnifiedGroup ? getGroupChatMemory() : null;
  const history = (groupMem && (groupMem.updatedAt || (Array.isArray(groupMem.history) && groupMem.history.length > 0)))
    ? (Array.isArray(groupMem.history) ? groupMem.history.slice(-24) : [])
    : (Array.isArray(storedMem.history) ? storedMem.history.slice(-24) : []);
  const facts = groupMem
    ? [...new Set([...(groupMem.facts || []), ...(storedMem.facts || [])])]
    : (Array.isArray(storedMem.facts) ? storedMem.facts : []);
  const context = worldContext || resolveWorldContextForNpc(charEntity.id);
  const switches = getModActionSwitches(deps?.heartbeat || latestHeartbeatData);
  const resolvedWorldContext = switches ? { ...context, actionSwitches: switches } : context;

  const dialogueText = String(playerText || "");
  logFn(
    npcInitiated ? "IA" : "PZ",
    npcInitiated
      ? `[INICIATIVA -> ${charEntity.fullname}] Iniciando conversa espontânea com o jogador.`
      : `[VOZ -> ${charEntity.fullname}] [Conf ${charEntity.trust.toFixed(2)} | Amiz ${charEntity.friendship.toFixed(2)}]: "${dialogueText}"`
  );
  logFn("IA", `Processando resposta de ${charEntity.fullname} via [${String(config.provider || "lmstudio").toUpperCase()}]...`);

  const tStart = Date.now();
  const aiRes = await genReply(
    config,
    charEntity.toJSON(),
    dialogueText,
    history,
    facts,
    resolvedWorldContext,
    { npcInitiated: npcInitiated === true }
  );
  const llmMs = Date.now() - tStart;
  const llmSec = (llmMs / 1000).toFixed(2);
  if (aiRes?.actionValidationError) {
    logFn("AVISO", `Ação da LLM bloqueada para ${charEntity.fullname}: ${aiRes.actionValidationError}`);
  }

  const deltaOutcome = charEntity.applyDeltas(npcInitiated ? {} : (aiRes.deltas || {}));
  const nextNickname = !npcInitiated && aiRes.nickname ? Character.sanitizeNickname(aiRes.nickname) : "";
  const nicknameChanged = Boolean(nextNickname && nextNickname !== (charEntity.nickname || ""));
  if (nicknameChanged) {
    charEntity.setNickname(nextNickname);
  }
  const updatedJson = charEntity.toJSON();
  if (index >= 0 && index < list.length) {
    list[index] = {
      ...list[index],
      trust: updatedJson.trust,
      friendship: updatedJson.friendship,
      romance: updatedJson.romance,
      nickname: updatedJson.nickname
    };
    saveChars(list);
    syncRoster(list);
  }

  if (nicknameChanged) {
    logFn("IA", `[APELIDO ${charEntity.fullname} -> "${charEntity.nickname}"]`);
  }

  const { trustDelta, friendshipDelta, romanceDelta } = deltaOutcome.deltas;
  if (trustDelta || friendshipDelta || romanceDelta) {
    logFn(
      "IA",
      `[STATUS ${charEntity.fullname}] Conf ${trustDelta >= 0 ? "+" : ""}${trustDelta.toFixed(2)} -> ${charEntity.trust.toFixed(2)} (${deltaOutcome.trustInfo.label}) | Amiz ${friendshipDelta >= 0 ? "+" : ""}${friendshipDelta.toFixed(2)} -> ${charEntity.friendship.toFixed(2)} (${deltaOutcome.friendshipInfo.label}) | Rom ${romanceDelta >= 0 ? "+" : ""}${romanceDelta.toFixed(2)} -> ${charEntity.romance.toFixed(2)}`
    );
  }

  const newFacts = npcInitiated ? [] : extractQuickFacts(dialogueText, facts);
  updateMem(charEntity.id, (cur) => {
    if (!npcInitiated) {
      cur.history.push({ role: "user", text: dialogueText, ts: new Date().toISOString() });
    }
    cur.history.push({ role: "model", text: aiRes.reply, ts: new Date().toISOString(), deltas: deltaOutcome.deltas });
    if (cur.history.length > 40) cur.history = cur.history.slice(-40);
    for (const nf of newFacts) cur.facts.push(nf);
    if (cur.facts.length > 20) cur.facts = cur.facts.slice(-20);
    return cur;
  });

  const cleanReply = sanitizeForPzFont(aiRes.reply || "...");
  logFn("IA", `[${charEntity.fullname}] (${llmSec}s): "${cleanReply}"`);

  let npcSpeechStartedAt = Date.now();
  let ttsMs = 0;
  if (voiceReplyEnabled && cleanReply) {
    const tTtsStart = Date.now();
    try {
      const effectiveLang = String(config?.ttsLanguage || record.lang || "pt-br").toLowerCase();
      const ctx = {
        communicationMode: deps?.communicationMode || "FACE_TO_FACE",
        selectedLanguage: effectiveLang.startsWith("en") ? "EN" : (effectiveLang.startsWith("es") ? "ES" : "PT")
      };
      const vRes = await speakReply(
        config,
        cleanReply,
        ctx,
        logFn,
        {
          voice: record.voice || record.kokoroVoice || charEntity.voice,
          language: effectiveLang,
          pitchFactor: record.pitchFactor || charEntity.pitchFactor,
          speed: record.speed || 1.0
        },
        record,
        { streaming: true }
      );
      ttsMs = Date.now() - tTtsStart;
      if (!deps && !isGameActive() && !isZomboidProcAlive) {
        await stopAudio();
        npcSpeechStartedAt = Date.now();
      } else if (vRes && vRes.ok) {
        if (vRes.playbackStarted) {
          npcSpeechStartedAt = await vRes.playbackStarted;
          if (vRes.streaming) ttsMs = Date.now() - tTtsStart;
        } else {
          npcSpeechStartedAt = Date.now();
        }
        if (npcSpeechStartedAt !== null) {
          const audio = vRes.streaming ? `streaming | ${vRes.ttsSource}` : `${vRes.durationSec}s | ${vRes.ttsSource}`;
          logFn("VOZ", `🔊 Tocando voz de ${charEntity.fullname} (${audio})`);
        }
      } else {
        npcSpeechStartedAt = Date.now();
      }
    } catch (vErr) {
      ttsMs = Date.now() - tTtsStart;
      npcSpeechStartedAt = Date.now();
      logFn("ERRO", `Falha ao reproduzir voz de ${charEntity.fullname}: ${vErr.message}`);
    }
  }

  const safeSttMs = Math.max(0, Math.round(Number(sttMs) || 0));
  const timings = { sttMs: safeSttMs, llmMs, ttsMs, totalMs: safeSttMs + llmMs + ttsMs };
  const nowIso = new Date().toISOString();
  const userGroupEntry = !npcInitiated ? {
    msgId: crypto.randomUUID(),
    role: "user",
    text: dialogueText,
    ts: nowIso,
    authorType: "player",
    authorId: "player",
    authorName: "Jogador (Player)",
    targetType: "npc",
    targetId: charEntity.id,
    targetUuid: charEntity.uuid || null,
    targetName: charEntity.fullname,
    senderType: "player",
    senderId: "player",
    senderName: "Jogador (Player)",
    sttMs: safeSttMs
  } : null;
  const modelGroupEntry = {
    msgId: crypto.randomUUID(),
    role: "model",
    text: aiRes.reply,
    ts: nowIso,
    authorType: "npc",
    authorId: charEntity.id,
    authorUuid: charEntity.uuid || null,
    authorName: charEntity.fullname,
    targetType: "player",
    targetId: "player",
    targetName: "Jogador (Player)",
    senderType: "player",
    senderId: "player",
    senderName: "Jogador (Player)",
    deltas: deltaOutcome.deltas,
    timings,
    promptSent: String(aiRes.promptSent || "")
  };
  if (useUnifiedGroup) {
    updateGroupChatMemory((cur) => {
      if (userGroupEntry) cur.history.push(userGroupEntry);
      cur.history.push(modelGroupEntry);
      for (const nf of newFacts) cur.facts.push(nf);
      return cur;
    });
  }

  const responseLatencyMs = computeResponseLatencyMs(turnAudioEndedAt, npcSpeechStartedAt);
  if (responseLatencyMs !== null) {
    logFn("VOZ", `⏱️ Latência fim do áudio -> início da fala (${charEntity.fullname}): ${responseLatencyMs}ms`);
  }

  const eventId = requestId || `vad_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const responsePayload = {
    id: eventId,
    eventId,
    npcId: charEntity.id,
    npcName: charEntity.fullname,
    nickname: sanitizeForPzFont(charEntity.nickname || ""),
    playerTranscript: npcInitiated ? "" : sanitizeForPzFont(dialogueText),
    npcInitiated: npcInitiated === true,
    reply: cleanReply,
    action: npcInitiated ? "NONE" : (aiRes.action || "NONE"),
    actionArgs: !npcInitiated && aiRes.actionArgs && typeof aiRes.actionArgs === "object" ? aiRes.actionArgs : {},
    actionValidationError: npcInitiated ? null : (aiRes.actionValidationError || null),
    trust: charEntity.trust,
    friendship: charEntity.friendship,
    romance: charEntity.romance,
    trustLabel: deltaOutcome.trustInfo.label,
    friendshipLabel: deltaOutcome.friendshipInfo.label,
    romanceLabel: deltaOutcome.romanceInfo.disabled ? "" : deltaOutcome.romanceInfo.label,
    trustDelta,
    friendshipDelta,
    romanceDelta,
    voicePlayed: voiceReplyEnabled,
    playerAudioEndedAt: turnAudioEndedAt,
    npcSpeechStartedAt,
    responseLatencyMs,
    timestamp: Date.now()
  };

  const outDir = resDir || activeIpcDir;
  writeFile(path.join(outDir, IPC_RES_NAME), toAsciiJson(responsePayload));

  return responsePayload;
}

function extractHeartbeatNearbyNpcIds(heartbeat) {
  const nearby = heartbeat?.worldTelemetry?.nearbyNpcs;
  if (!Array.isArray(nearby)) return [];
  return nearby.map((entry) => String(entry?.id || "").trim()).filter(Boolean);
}

async function handleVadUtterance(utterance) {
  const wavFile = utterance?.filePath;
  const playerAudioEndedAt = Date.now();
  try {
    if (!wavFile || !fs.existsSync(wavFile)) return;
    if (isProcessing || !isGameActive()) return;

    const nearestNpc = latestHeartbeatData?.nearestNpc || null;
    if (!nearestNpc || !nearestNpc.id) {
      return;
    }

    isProcessing = true;
    processingStartedAt = Date.now();
    await audioIO.setVadPaused(true);

    const curConfig = getConfig();
    const rawWavBuf = fs.readFileSync(wavFile);
    const normalized = enhanceCapturedMicWav(rawWavBuf, {
      voiceIsolation: curConfig.sttVoiceIsolation || "standard"
    });
    if (normalized.boostedPeak < 30 || normalized.hasSpeech === false) {
      addLog("VOZ", "Som ambiente isolado sem fala detectada; retomando escuta contínua.");
      return;
    }

    const isoNote = normalized.applied
      ? ` | isolado=${normalized.boostedPeak} (-${normalized.noiseReductionDb}dB ruído)`
      : "";
    addLog(
      "VOZ",
      `🎙️ Fala concluída após 3s de silêncio (${utterance.durationSec}s | pico=${normalized.rawPeak}${isoNote}). Transcrevendo...`
    );

    const tSttStart = Date.now();
    const sttRes = await transcribeWavBuffer(curConfig, normalized.wavBuffer, {
      alreadyIsolated: normalized.applied
    });
    const vadSttMs = Date.now() - tSttStart;
    const transcript = String(sttRes?.transcript || "").trim();
    if (!transcript || transcript.length < 2) {
      addLog("VOZ", "Transcrição vazia/ruído ignorado; retomando escuta contínua.");
      return;
    }

    const characters = loadGeneratedCharacters();
    const routing = resolveVoiceTargetCharacter({
      characters,
      transcript,
      heartbeatNearestNpc: nearestNpc,
      heartbeatNearbyIds: extractHeartbeatNearbyNpcIds(latestHeartbeatData)
    });
    const resolvedTarget = routing.record || nearestNpc;

    await runCharacterDialogueTurn({
      targetRef: resolvedTarget,
      playerText: transcript,
      voiceReplyEnabled: true,
      playerAudioEndedAt,
      sttMs: vadSttMs
    });
  } catch (err) {
    addLog("ERRO", `Erro no fluxo de voz contínua: ${err.message}`);
  } finally {
    if (wavFile) {
      try { fs.unlinkSync(wavFile); } catch (e) {}
    }
    isProcessing = false;
    processingStartedAt = 0;
    if (audioIO.isVadActive && !audioIO.vadResumeTimer) {
      audioIO.setVadPaused(false).catch(() => {});
    }
  }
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

let isHandlingVoiceCmd = false;
async function handlePttStopAndSend(cmdData) {
  if (!audioIO.isRecording) {
    return;
  }
  const playerAudioEndedAt = resolvePlayerAudioEndedAt(cmdData?.ts);
  const recRes = await audioIO.stopRecording();
  if (!recRes.ok || !recRes.filePath || !fs.existsSync(recRes.filePath)) {
    addLog("AVISO", `PTT encerrado sem áudio válido: ${recRes.error || "arquivo ausente"}`);
    return;
  }

  const rawWavBuf = fs.readFileSync(recRes.filePath);
  try { fs.unlinkSync(recRes.filePath); } catch (e) {}

  if (Number(recRes.bytes || 0) < 6400) {
    addLog("VOZ", "🎙️ PTT muito curto (<0.2s) — ignorado.");
    return;
  }

  const curConfig = getConfig();
  const normalized = enhanceCapturedMicWav(rawWavBuf, {
    voiceIsolation: curConfig.sttVoiceIsolation || "standard"
  });
  if (normalized.boostedPeak < 30 || normalized.hasSpeech === false) {
    addLog("VOZ", "🎙️ PTT silencioso ou apenas som ambiente — ignorado.");
    return;
  }

  const characters = loadGeneratedCharacters();
  const targetNpc = (cmdData?.npc && cmdData.npc.id)
    ? cmdData.npc
    : (latestHeartbeatData?.nearestNpc || null);
  if ((!Array.isArray(characters) || characters.length === 0) && (!targetNpc || !targetNpc.id)) {
    addLog("AVISO", "🎙️ PTT captado, mas nenhum NPC cadastrado ou próximo foi detectado.");
    return;
  }

  if (isProcessing) {
    addLog("AVISO", "🎙️ Já existe uma resposta em processamento — aguarde concluir.");
    return;
  }

  isProcessing = true;
  processingStartedAt = Date.now();
  try {
    const isoNote = normalized.applied
      ? ` | isolado=${normalized.boostedPeak} (-${normalized.noiseReductionDb}dB ruído)`
      : "";
    addLog(
      "VOZ",
      `🎙️ PTT concluído (${recRes.durationSec}s | pico=${normalized.rawPeak}${isoNote}). Transcrevendo...`
    );
    const tPttSttStart = Date.now();
    const sttRes = await transcribeWavBuffer(curConfig, normalized.wavBuffer, {
      alreadyIsolated: normalized.applied
    });
    const pttSttMs = Date.now() - tPttSttStart;
    const transcript = String(sttRes?.transcript || "").trim();
    if (!transcript || transcript.length < 2) {
      addLog("VOZ", "Transcrição vazia/ruído ignorado.");
      return;
    }

    const routing = resolveVoiceTargetCharacter({
      characters,
      transcript,
      cmdData,
      heartbeatNearestNpc: latestHeartbeatData?.nearestNpc || null,
      heartbeatNearbyIds: extractHeartbeatNearbyNpcIds(latestHeartbeatData)
    });

    if (!routing.record) {
      addLog("AVISO", `🎙️ PTT "${transcript}" ignorado: nenhum NPC próximo ou citado pelo nome/apelido.`);
      return;
    }

    if (routing.routeReason === "visual_target_direct") {
      addLog("VOZ", `🎯 PTT direto (1ª pessoa) -> ${routing.record.fullname}`);
    } else if (routing.routeReason === "transcript_name_match") {
      addLog("VOZ", `🔎 PTT direcionado por nome/apelido ("${routing.matchedToken}" [${routing.matchedBy}]) -> ${routing.record.fullname}`);
    } else {
      addLog("VOZ", `📍 PTT direcionado ao NPC mais próximo -> ${routing.record.fullname}`);
    }

    await runCharacterDialogueTurn({
      targetRef: routing.record,
      playerText: transcript,
      voiceReplyEnabled: true,
      worldContext: resolveWorldContextForNpc(routing.record.id, cmdData),
      playerAudioEndedAt,
      sttMs: pttSttMs
    });
  } catch (err) {
    addLog("ERRO", `Erro no fluxo PTT: ${err.message}`);
  } finally {
    isProcessing = false;
    processingStartedAt = 0;
  }
}

async function checkVoiceControlCommands() {
  if (isHandlingVoiceCmd) return;
  const pending = findPendingIpcFile(IPC_VOICE_NAME);
  if (!pending) return;

  try {
    const raw = safeReadFileSync(pending.filePath).trim();
    if (!raw) return;
    if (!isGameActive() && Date.now() - pending.mtimeMs > 15000) {
      safeWriteFileSync(pending.filePath, "");
      return;
    }

    setActiveIpcDir(pending.dir);
    isHandlingVoiceCmd = true;
    safeWriteFileSync(pending.filePath, "");

    const cmdData = JSON.parse(raw);
    const cmd = String(cmdData?.cmd || "").toUpperCase();
    if (cmd === "STOP_AUDIO") {
      await audioIO.stopPlayback();
    } else if (cmd === "START_RECORD") {
      if (!audioIO.isRecording) {
        const startRes = await audioIO.startRecording();
        if (startRes.ok) {
          const isVisual = cmdData?.visualTargeted === true || cmdData?.npc?.visualTargeted === true;
          const npcName = cmdData?.npc?.fullname || latestHeartbeatData?.nearestNpc?.fullname || "";
          if (isVisual && npcName) {
            addLog("VOZ", `🔴 PTT iniciado [V] (alvo visual 1ª pessoa: "${npcName}") — gravando...`);
          } else if (npcName) {
            addLog("VOZ", `🔴 PTT iniciado [V] livre (próximo: "${npcName}") — fale o nome/apelido do NPC se quiser direcionar...`);
          } else {
            addLog("VOZ", `🔴 PTT iniciado [V] livre — fale o nome ou apelido de um NPC para direcionar...`);
          }
        } else {
          addLog("ERRO", `Falha ao iniciar gravação PTT: ${startRes.error || "erro"}`);
        }
      }
    } else if (cmd === "STOP_RECORD") {
      await handlePttStopAndSend(cmdData);
    } else if (cmd === "CANCEL_RECORD") {
      if (audioIO.isRecording) {
        await audioIO.cancelRecording();
        addLog("VOZ", "PTT cancelado.");
      }
    }
  } catch (e) {
    addLog("ERRO", `Erro ao processar comando de voz IPC: ${e.message}`);
  } finally {
    isHandlingVoiceCmd = false;
  }
}

async function checkZomboidRequests() {
  if (isProcessing) return;
  const pending = findPendingIpcFile(IPC_REQ_NAME);
  if (!pending) return;

  const reqFile = pending.filePath;
  try {
    let raw = safeReadFileSync(reqFile).trim();
    if (!raw) return;

    const reqAgeMs = Date.now() - pending.mtimeMs;
    if (!isGameActive() && reqAgeMs > 20000) {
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
      await new Promise((r) => setTimeout(r, 60));
      raw = safeReadFileSync(reqFile).trim();
      try {
        requestData = JSON.parse(raw);
      } catch (e2) {
        if (reqAgeMs > 5000) safeWriteFileSync(reqFile, "");
        return;
      }
    }

    safeWriteFileSync(reqFile, "");
    const playerMsg = String(requestData?.playerMessage || "").trim();
    const npcInitiated = requestData?.npcInitiated === true;
    if (!playerMsg && !npcInitiated) return;

    await audioIO.setVadPaused(true);
    const target = requestData.survivor || latestHeartbeatData?.nearestNpc || null;
    const playerAudioEndedAt = resolvePlayerAudioEndedAt(requestData?.ts);
    await runCharacterDialogueTurn({
      targetRef: target,
      playerText: playerMsg,
      npcInitiated,
      requestId: requestData.id || null,
      resDir: pending.dir,
      voiceReplyEnabled: requestData.voiceReplyEnabled !== false,
      worldContext: resolveWorldContextForNpc(target?.id, requestData),
      playerAudioEndedAt
    });
  } catch (err) {
    addLog("ERRO", `Falha ao processar requisição IPC: ${err.message}`);
  } finally {
    isProcessing = false;
    processingStartedAt = 0;
    if (audioIO.isVadActive && !audioIO.vadResumeTimer) {
      audioIO.setVadPaused(false).catch(() => {});
    }
  }
}

async function tickWatchdogAndVad() {
  const active = isGameActive();

  if (isProcessing && processingStartedAt > 0 && Date.now() - processingStartedAt > 95000) {
    addLog("AVISO", "Watchdog detectou requisição longa (>95s). Destravando fila IPC.");
    isProcessing = false;
    processingStartedAt = 0;
    if (audioIO.isVadActive) {
      audioIO.setVadPaused(false).catch(() => {});
    }
  }

  if (isProcessingLoot && lootProcessingStartedAt > 0 && Date.now() - lootProcessingStartedAt > 75000) {
    addLog("AVISO", "Watchdog detectou planejamento de loot longo (>75s). Destravando fila de loot IPC.");
    isProcessingLoot = false;
    lootProcessingStartedAt = 0;
  }

  if (active && !gamePreviouslyActive) {
    addLog("VOZ", "🎙️ Modo Push-to-Talk ativo: segure [V] no jogo para gravar o microfone e solte para enviar.");
  } else if (gamePreviouslyActive && !active) {
    addLog("SISTEMA", "🔌 Project Zomboid fora de partida. Microfone e áudio encerrados.");
    try { await audioIO.cancelRecording(); } catch (e) {}
    try { await audioIO.stopContinuousVad(); } catch (e) {}
    try { await audioIO.stopPlayback(); } catch (e) {}
    isProcessing = false;
    processingStartedAt = 0;
    isProcessingLoot = false;
    lootProcessingStartedAt = 0;
    clearFileInAllCandidates(IPC_REQ_NAME);
    clearFileInAllCandidates(IPC_RES_NAME);
    clearFileInAllCandidates(IPC_LOOT_REQ_NAME);
    clearFileInAllCandidates(IPC_LOOT_RES_NAME);
  }

  gamePreviouslyActive = active;
}

function checkEnumRequestsFromGame() {
  const pending = findPendingIpcFile(IPC_ENUM_REQ_NAME);
  if (!pending) return false;
  try {
    const raw = safeReadFileSync(pending.filePath).trim();
    if (!raw) return false;
    safeWriteFileSync(pending.filePath, "");
    setActiveIpcDir(pending.dir);
    const count = syncRelationshipEnumsToIpc([pending.dir]);
    if (count > 0) {
      addLog("IPC", `Catálogo de enums enviado sob demanda para ${pending.dir} (${IPC_ENUMS_NAME}).`);
    }
    return count > 0;
  } catch (e) {
    addLog("ERRO", `Falha ao processar pedido de enums do jogo: ${e.message}`);
    return false;
  }
}

let ipcPollingStarted = false;

let isHandlingStatusUpdate = false;
function checkStatusUpdatesFromGame() {
  if (isHandlingStatusUpdate) return;
  const pending = findPendingIpcFile(IPC_STATUS_UPDATE_NAME);
  if (!pending) return;

  try {
    const raw = safeReadFileSync(pending.filePath).trim();
    if (!raw) return;
    isHandlingStatusUpdate = true;
    safeWriteFileSync(pending.filePath, "");

    const data = JSON.parse(raw);
    const npcId = String(data?.npcId || "").trim();
    if (!npcId) return;

    const list = loadGeneratedCharacters();
    const ch = list.find(c => c.id === npcId);
    if (!ch) return;

    if (typeof data.trust === "number") {
      ch.trust = getTrustLevelInfo(data.trust).score;
    }
    if (typeof data.friendship === "number") {
      ch.friendship = getFriendshipLevelInfo(data.friendship).score;
    }
    if (typeof data.romance === "number") {
      ch.romance = getRomanceLevelInfo(data.romance, ch.age).score;
    }
    saveGeneratedCharacters(list);
    syncNpcRosterToIpc(list);
    addLog("IPC", `Status de ${ch.fullname} atualizado pelo jogo (Conf ${ch.trust.toFixed(2)} | Amiz ${ch.friendship.toFixed(2)} | Rom ${ch.romance.toFixed(2)}).`);
  } catch (e) {
    addLog("ERRO", `Falha ao sincronizar status vindo do jogo: ${e.message}`);
  } finally {
    isHandlingStatusUpdate = false;
  }
}

async function checkLootRequestsFromGame(deps = null) {
  if (isProcessingLoot) return null;
  const d = deps && typeof deps === "object" ? deps : null;
  const findPending = d?.findPendingIpcFile || (() => findPendingIpcFile(IPC_LOOT_REQ_NAME));
  const readFile = d?.safeReadFileSync || safeReadFileSync;
  const writeFile = d?.safeWriteFileSync || safeWriteFileSync;
  const checkGameActive = d?.isGameActive || isGameActive;
  const setIpcDir = d?.setActiveIpcDir || setActiveIpcDir;
  const getCfg = d?.getConfig || getConfig;
  const planLoot = d?.planLootWithLlm || planLootWithLlm;
  const logFn = d?.addLog || addLog;

  const pending = findPending(IPC_LOOT_REQ_NAME);
  if (!pending) return null;

  const reqFile = pending.filePath;
  let requestData = null;
  let requestId = "";
  let npcId = "";
  let npcName = "NPC";

  try {
    let raw = readFile(reqFile).trim();
    if (!raw) return null;

    const reqAgeMs = Date.now() - pending.mtimeMs;
    if (!checkGameActive() && reqAgeMs > 20000) {
      writeFile(reqFile, "");
      return null;
    }

    setIpcDir(pending.dir);
    isProcessingLoot = true;
    lootProcessingStartedAt = Date.now();

    try {
      requestData = JSON.parse(raw);
    } catch (e) {
      await new Promise((r) => setTimeout(r, 60));
      raw = readFile(reqFile).trim();
      if (!raw) return null;
      try {
        requestData = JSON.parse(raw);
      } catch (e2) {
        if (reqAgeMs > 5000) {
          writeFile(reqFile, "");
          logFn("ERRO", `Falha ao interpretar ${IPC_LOOT_REQ_NAME}: ${e2.message}`);
        }
        return null;
      }
    }

    writeFile(reqFile, "");
    if (!requestData || typeof requestData !== "object" || Array.isArray(requestData)) {
      throw new Error("Requisição de loot inválida.");
    }

    requestId = String(requestData.requestId ?? requestData.id ?? "").trim();
    npcId = String(requestData?.npc?.id || requestData?.npcId || "").trim();
    npcName = String(requestData?.npc?.fullname || npcId || "NPC").trim();

    const config = getCfg();
    const itemCount = Array.isArray(requestData.items) ? requestData.items.length : 0;
    logFn("LOOT", `Planejando loot para ${npcName} (${itemCount} itens) via [${String(config?.provider || "lmstudio").toUpperCase()}]...`);

    const plan = await planLoot({ requestData, config });
    const responsePayload = {
      ok: true,
      requestId,
      npcId,
      takeIds: plan.takeIds,
      dropIds: plan.dropIds,
      reason: sanitizeForPzFont(plan.reason || ""),
      ts: Date.now()
    };

    writeFile(path.join(pending.dir, IPC_LOOT_RES_NAME), toAsciiJson(responsePayload));
    logFn(
      "LOOT",
      `Plano para ${npcName}: pegar [${plan.takeIds.join(", ")}] | largar [${plan.dropIds.join(", ")}]${responsePayload.reason ? ` — ${responsePayload.reason}` : ""}`
    );
    return responsePayload;
  } catch (err) {
    const errorMsg = sanitizeForPzFont(err?.message || "Erro desconhecido no planejamento de loot.");
    logFn("ERRO", `Falha ao planejar loot para ${npcName}: ${errorMsg}`);
    if (pending && pending.dir && requestData) {
      const errorPayload = {
        ok: false,
        requestId,
        npcId,
        error: errorMsg,
        takeIds: [],
        dropIds: [],
        ts: Date.now()
      };
      writeFile(path.join(pending.dir, IPC_LOOT_RES_NAME), toAsciiJson(errorPayload));
      return errorPayload;
    }
    return null;
  } finally {
    isProcessingLoot = false;
    lootProcessingStartedAt = 0;
  }
}

function buildNpcSocialCandidates(worldTelemetry, characters) {
  const telemetry = worldTelemetry && typeof worldTelemetry === "object" ? worldTelemetry : {};
  const nearby = Array.isArray(telemetry.nearbyNpcs) ? telemetry.nearbyNpcs : [];
  const list = Array.isArray(characters) ? characters : [];
  const byId = new Map();
  for (const character of list) {
    if (!character || !character.uuid) continue;
    byId.set(String(character.id || ""), character);
    byId.set(String(character.uuid), character);
  }
  const participantRows = nearby.map((entry) => {
    const ref = String(entry?.id || entry?.uuid || "");
    const character = byId.get(ref);
    if (!character) return null;
    return {
      character,
      x: Number(entry.x),
      y: Number(entry.y),
      z: Number(entry.z),
      distance: Number(entry.distance),
      distanceFrom: String(entry.distanceFrom || "")
    };
  }).filter(Boolean);

  const rows = [];
  const observerRef = String(telemetry.observerNpcId || "");
  const observer = observerRef ? byId.get(observerRef) : null;
  if (observer) {
    const center = telemetry.center && typeof telemetry.center === "object" ? telemetry.center : {};
    rows.push({ character: observer, x: Number(center.x), y: Number(center.y), z: Number(center.z) });
  }

  const candidates = [];
  const addPair = (left, right, distance) => {
    if (!left?.character || !right?.character || left.character.uuid === right.character.uuid) return;
    if (!Number.isFinite(distance) || distance > 10) return;
    if (Number.isFinite(left.z) && Number.isFinite(right.z) && Math.abs(left.z - right.z) > 1.5) return;
    const key = [String(left.character.uuid), String(right.character.uuid)].sort().join("|");
    if (candidates.some((candidate) => candidate.key === key)) return;
    candidates.push({ key, first: left.character, second: right.character });
  };

  if (observer) {
    const center = rows[0];
    for (const row of participantRows) {
      let distance = Number(row.distance);
      if (Number.isFinite(center.x) && Number.isFinite(center.y) && Number.isFinite(row.x) && Number.isFinite(row.y)) {
        distance = Math.hypot(center.x - row.x, center.y - row.y);
      }
      addPair(center, row, distance);
    }
  } else {
    for (let i = 0; i < participantRows.length; i += 1) {
      for (let j = i + 1; j < participantRows.length; j += 1) {
        const a = participantRows[i];
        const b = participantRows[j];
        const distance = Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(b.x) && Number.isFinite(b.y)
          ? Math.hypot(a.x - b.x, a.y - b.y)
          : Infinity;
        addPair(a, b, distance);
      }
    }
  }
  return candidates;
}

async function checkNpcSocialConversations(deps = null) {
  const d = deps && typeof deps === "object" ? deps : null;
  const now = typeof d?.now === "function" ? d.now : () => Date.now();
  const checkGameActive = d?.isGameActive || isGameActive;
  if (isProcessingSocial || isProcessing || isProcessingLoot || !checkGameActive()) return null;
  if (now() - socialPollStartedAt < 12000) return null;
  socialPollStartedAt = now();

  const heartbeat = d?.heartbeat || latestHeartbeatData;
  const telemetry = heartbeat?.worldTelemetry;
  if (!telemetry || typeof telemetry !== "object") return null;
  const forcedRequest = (d?.findPendingIpcFile || findPendingIpcFile)(IPC_NPC_SOCIAL_REQ_NAME);
  if (forcedRequest) return null;
  const outputDir = d?.activeIpcDir || activeIpcDir;
  const existingSocialResponse = safeStatSync(path.join(outputDir, IPC_NPC_SOCIAL_RES_NAME));
  if (existingSocialResponse && existingSocialResponse.size > 0) return null;
  const loadChars = d?.loadGeneratedCharacters || loadGeneratedCharacters;
  const saveChars = d?.saveGeneratedCharacters || saveGeneratedCharacters;
  const syncRoster = d?.syncNpcRosterToIpc || syncNpcRosterToIpc;
  const getCfg = d?.getConfig || getConfig;
  const attempt = d?.attemptNpcConversation || attemptNpcConversation;
  const writeFile = d?.safeWriteFileSync || safeWriteFileSync;
  const logFn = d?.addLog || addLog;
  const list = loadChars();
  const pairs = buildNpcSocialCandidates(telemetry, list);
  if (pairs.length === 0) return null;

  const selectedIndex = socialPairCursor % pairs.length;
  socialPairCursor = (selectedIndex + 1) % pairs.length;
  const pair = pairs[selectedIndex];
  socialAttemptCounter += 1;
  const reverse = (socialAttemptCounter % 2) === 0;
  const initiator = reverse ? pair.second : pair.first;
  const target = reverse ? pair.first : pair.second;
  const zombies = telemetry.zombies && typeof telemetry.zombies === "object" ? telemetry.zombies : {};
  const nearbyThreat = Number(zombies.pursuing) > 0;
  const baseConfig = getCfg();
  const config = getModSocialConfig(baseConfig, heartbeat);

  isProcessingSocial = true;
  try {
    const result = await attempt({
      config,
      characters: list,
      initiator,
      target,
      context: {
        inRange: true,
        nearbyThreat,
        playerInCombat: false,
        gameTime: String(heartbeat?.gameTime || ""),
        worldSummary: summarizeWorldTelemetry(telemetry),
        intervalKey: config !== baseConfig
          ? [config.npcSocial.minIntervalMinutes, config.npcSocial.maxIntervalMinutes].join(":")
          : null
      },
      saveCharacters: saveChars,
      log: logFn,
      now: now()
    });
    if (result?.started === true && result.conversation) {
      syncRoster(list);
      const payload = {
        id: result.conversation.id,
        ts: now(),
        conversation: result.conversation
      };
      writeFile(path.join(outputDir, IPC_NPC_SOCIAL_RES_NAME), toAsciiJson(payload));
      return payload;
    }
    return result;
  } catch (error) {
    logFn("ERRO", `Falha na conversa NPC-NPC: ${sanitizeForPzFont(error?.message || error)}`);
    return { ok: false, error: error?.message || String(error) };
  } finally {
    isProcessingSocial = false;
  }
}

async function checkForcedNpcSocialConversation(deps = null) {
  const d = deps && typeof deps === "object" ? deps : null;
  const checkGameActive = d?.isGameActive || isGameActive;
  if (isProcessingSocial || isProcessing || isProcessingLoot || !checkGameActive()) return null;
  const findPending = d?.findPendingIpcFile || findPendingIpcFile;
  const pending = findPending(IPC_NPC_SOCIAL_REQ_NAME);
  if (!pending) return null;

  const readFile = d?.safeReadFileSync || safeReadFileSync;
  const writeFile = d?.safeWriteFileSync || safeWriteFileSync;
  const loadChars = d?.loadGeneratedCharacters || loadGeneratedCharacters;
  const saveChars = d?.saveGeneratedCharacters || saveGeneratedCharacters;
  const syncRoster = d?.syncNpcRosterToIpc || syncNpcRosterToIpc;
  const getCfg = d?.getConfig || getConfig;
  const statFile = d?.safeStatSync || safeStatSync;
  const attempt = d?.attemptNpcConversation || attemptNpcConversation;
  const now = d?.now || Date.now;
  const logFn = d?.addLog || addLog;
  const heartbeat = d?.heartbeat || latestHeartbeatData;
  const telemetry = heartbeat?.worldTelemetry;
  setActiveIpcDir(pending.dir || activeIpcDir);
  const responseFile = path.join(pending.dir || activeIpcDir, IPC_NPC_SOCIAL_RES_NAME);
  const existingResponse = statFile(responseFile);
  if (existingResponse && existingResponse.size > 0) return null;

  let payload = null;
  let requestId = "";
  try {
    const raw = String(readFile(pending.filePath) || "").trim();
    if (!raw) return null;
    writeFile(pending.filePath, "");
    const request = JSON.parse(raw);
    requestId = String(request.id || "");
    const initiatorRef = String(request.initiatorId || "");
    const targetRef = String(request.targetId || "");
    if (!initiatorRef || !targetRef || initiatorRef === targetRef) {
      throw new Error("O pedido de conversa contém dois NPCs inválidos.");
    }
    if (!telemetry || typeof telemetry !== "object") {
      throw new Error("A telemetria de proximidade dos NPCs ainda não chegou ao Bridge.");
    }

    const list = loadChars();
    const findCharacter = (ref) => list.find((character) => character
      && (String(character.id || "") === ref || String(character.uuid || "") === ref));
    const initiator = findCharacter(initiatorRef);
    const target = findCharacter(targetRef);
    if (!initiator || !target || String(initiator.uuid || "") === String(target.uuid || "")) {
      throw new Error("Um dos NPCs da conversa não está no roster atual.");
    }

    const pairKey = [String(initiator.uuid), String(target.uuid)].sort().join("|");
    const pairIsNearby = buildNpcSocialCandidates(telemetry, list).some((pair) => pair.key === pairKey);
    if (!pairIsNearby) throw new Error("O outro NPC não está mais próximo para conversar.");

    const zombies = telemetry.zombies && typeof telemetry.zombies === "object" ? telemetry.zombies : {};
    const nearbyThreat = Number(zombies.pursuing) > 0;
    isProcessingSocial = true;
    const result = await attempt({
      config: getModSocialConfig(getCfg(), heartbeat),
      characters: list,
      initiator,
      target,
      context: {
        inRange: true,
        nearbyThreat,
        playerInCombat: false,
        worldSummary: summarizeWorldTelemetry(telemetry)
      },
      saveCharacters: saveChars,
      log: logFn,
      now: now(),
      force: true
    });
    if (!result?.started || !result.conversation) {
      throw new Error(result?.reason === "unsafe_context"
        ? "Há uma ameaça próxima. A conversa foi cancelada."
        : "O Bridge não conseguiu iniciar a conversa.");
    }

    syncRoster(list);
    payload = {
      requestId,
      id: result.conversation.id,
      ts: now(),
      conversation: result.conversation
    };
    writeFile(responseFile, toAsciiJson(payload));
    return payload;
  } catch (error) {
    const message = sanitizeForPzFont(error?.message || error);
    logFn("ERRO", `Falha na conversa forçada NPC-NPC: ${message}`);
    payload = { requestId, id: requestId || `social_error_${now()}`, ts: now(), error: message };
    if (pending.dir) writeFile(responseFile, toAsciiJson(payload));
    return { ok: false, error: message };
  } finally {
    isProcessingSocial = false;
  }
}

async function checkNpcSocialVoiceCommands(deps = null) {
  if (isProcessingSocialVoice) return null;
  const d = deps && typeof deps === "object" ? deps : null;
  const findPending = d?.findPendingIpcFile || findPendingIpcFile;
  const pending = findPending(IPC_NPC_SOCIAL_VOICE_REQ_NAME);
  if (!pending) return null;

  const readFile = d?.safeReadFileSync || safeReadFileSync;
  const writeFile = d?.safeWriteFileSync || safeWriteFileSync;
  const loadChars = d?.loadGeneratedCharacters || loadGeneratedCharacters;
  const getCfg = d?.getConfig || getConfig;
  const speak = d?.speakElenaReply || speakElenaReply;
  const logFn = d?.addLog || addLog;
  const now = d?.now || Date.now;
  let command = null;
  try {
    const raw = String(readFile(pending.filePath) || "").trim();
    if (!raw) return null;
    writeFile(pending.filePath, "");
    command = JSON.parse(raw);
  } catch (error) {
    logFn("ERRO", `Comando de áudio NPC-NPC inválido: ${sanitizeForPzFont(error?.message || error)}`);
    return { ok: false, error: error?.message || String(error) };
  }

  isProcessingSocialVoice = true;
  const statusPath = path.join(pending.dir || activeIpcDir, IPC_NPC_SOCIAL_VOICE_RES_NAME);
  const publishStatus = (status) => writeFile(statusPath, toAsciiJson(status));
  try {
    return await playNpcSocialVoiceCommand({
      command,
      config: getModSocialConfig(getCfg(), d?.heartbeat || latestHeartbeatData),
      characters: loadChars(),
      speak,
      publishStatus,
      wait: d?.wait || ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
      log: logFn
    });
  } catch (error) {
    const status = {
      id: String(command?.id || ""),
      conversationId: String(command?.conversationId || ""),
      turnIndex: Math.max(0, Math.floor(Number(command?.turnIndex) || 0)),
      status: "error",
      error: sanitizeForPzFont(error?.message || error),
      ts: now()
    };
    publishStatus(status);
    logFn("ERRO", `[NPC-NPC] Falha no TTS: ${status.error}`);
    return { ok: false, error: status.error };
  } finally {
    isProcessingSocialVoice = false;
  }
}

function startIpcPolling() {
  if (ipcPollingStarted) return;
  ipcPollingStarted = true;

  setInterval(tickWatchdogAndVad, 1000);
  setInterval(checkVoiceControlCommands, 50);
  setInterval(checkEnumRequestsFromGame, 200);
  setInterval(checkStatusUpdatesFromGame, 200);
  setInterval(checkZomboidRequests, 200);
  setInterval(checkLootRequestsFromGame, 200);
  setInterval(checkForcedNpcSocialConversation, 200);
  setInterval(checkNpcSocialVoiceCommands, 100);
  setInterval(checkNpcSocialConversations, 1000);
}

function getIpcStatus() {
  return {
    zomboidDetected: isGameActive(),
    zomboidProcAlive: isZomboidProcAlive,
    activeIpcDir,
    watchedIpcDirs: getCandidateIpcDirs(),
    isProcessing,
    isProcessingLoot,
    isProcessingSocial,
    isProcessingSocialVoice,
    vadActive: audioIO.isVadActive,
    nearestNpc: latestHeartbeatData?.nearestNpc || null
  };
}

module.exports = {
  getCandidateIpcDirs,
  isGameActive,
  getIpcStatus,
  checkVoiceControlCommands,
  checkEnumRequestsFromGame,
  checkZomboidRequests,
  checkLootRequestsFromGame,
  checkForcedNpcSocialConversation,
  checkNpcSocialVoiceCommands,
  checkNpcSocialConversations,
  buildNpcSocialCandidates,
  buildRelationshipEnumsPayload,
  syncRelationshipEnumsToIpc,
  buildRosterPayload,
  syncNpcRosterToIpc,
  resolveWorldContextForNpc,
  getRuntimeWorldContextForNpc,
  getModSocialConfig,
  resolvePlayerAudioEndedAt,
  computeResponseLatencyMs,
  runCharacterDialogueTurn,
  startIpcPolling
};
