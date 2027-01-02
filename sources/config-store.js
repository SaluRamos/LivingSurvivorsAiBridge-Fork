/**
 * Living Survivors AI - config-store.js
 * Gerencia config.json, generated-survivors.json e o buffer de logs do painel.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { normalizeUuid } = require("./domain/Character");
const { normalizeTtsLanguage } = require("./domain/tts-languages");

const ROOT_DIR = path.join(__dirname, "..");
const RESOURCES_DIR = path.join(ROOT_DIR, "resources");
const CONFIG_FILE = path.join(RESOURCES_DIR, "config.json");
const GENERATED_CHARS_FILE = path.join(RESOURCES_DIR, "generated-survivors.json");
const CHAR_MEMORIES_FILE = path.join(RESOURCES_DIR, "character-memories.json");
const CHAR_MEMORIES_DIR = path.join(RESOURCES_DIR, "memories");
const LOG_FILE = path.join(RESOURCES_DIR, "bridge.log");

let config = {
  provider: "gemini",
  characterProvider: "same",
  characterLlmConfigInitialized: false,
  geminiKey: "",
  geminiModel: "gemini-2.5-flash-lite",
  sttProvider: "local",
  sttLocalUrl: "http://127.0.0.1:8000/v1/audio/transcriptions",
  sttLocalModel: "small",
  sttGpu: "auto",
  cohereSttGpu: "auto",
  sttVoiceIsolation: "standard",
  groqKey: "",
  groqModel: "llama-3.3-70b-versatile",
  openaiKey: "",
  openaiModel: "gpt-4o-mini",
  ollamaUrl: "http://127.0.0.1:11434",
  ollamaModel: "llama3:latest",
  lmstudioUrl: "http://127.0.0.1:1234",
  lmstudioModel: "auto",
  lmstudioGpu: "app",
  lmstudioGgufPath: "",
  llmMaxTokens: 1800,
  llmTemperature: 0.8,
  llmTimeoutSec: 60,
  kokoroGpu: "cpu",
  chatterboxGpu: "auto",
  chatterboxMultilingualGpu: "auto",
  zonos3MiniGpu: "auto",
  ttsProvider: "kokoro",
  ttsLanguage: "pt-br",
  kokoroUrl: "http://127.0.0.1:8880",
  chatterboxUrl: "http://127.0.0.1:8881",
  chatterboxMultilingualUrl: "http://127.0.0.1:8884",
  neuttsMiniUrl: "http://127.0.0.1:8883",
  zonos3MiniUrl: "http://127.0.0.1:8885",
  hfToken: "",
  voiceVolume: 1.5,
  llmActionSwitches: {
    CUT_TREES: true,
    GATHER: true,
    LOOT_HOUSE: true,
    FISH: true,
    EAT: true,
    DRINK: true,
    IDLE: true,
    TREAT_INJURIES: true
  },
  npcSocial: {
    enabled: true,
    minIntervalMinutes: 8,
    maxIntervalMinutes: 20,
    chancePerAttempt: 0.35,
    maxRounds: 3,
    timeWindowEnabled: false,
    startHour: 7,
    endHour: 22,
    pauseBetweenTurnsSeconds: 0.5
  },
  port: 3000
};

function normalizeJsonBackstory(rawBackstory, charData = {}) {
  const text = String(rawBackstory || "");
  const trimmed = text.trim();
  if (!trimmed.startsWith("{")) return text;
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const town = charData.spawnLocation?.baseTown || charData.spawnLocation?.town || "Knox County";
      const complete = {
        ...parsed,
        fullname: charData.fullname || String(parsed.fullname || "").trim() || "Sobrevivente Desconhecido",
        gender: charData.gender || (String(parsed.gender || "").toLowerCase().startsWith("f") ? "female" : "male"),
        age: Number.isFinite(Number(charData.age)) ? Math.round(Number(charData.age)) : (Number(parsed.age) || 30),
        profession: charData.profession || String(parsed.profession || "").trim() || "Sobrevivente",
        trait: charData.personality?.trait || String(parsed.trait || parsed.personality?.trait || "").trim() || "Sobrevivente pragmático",
        backstory: String(parsed.backstory || parsed.personality?.backstory || "").trim() || `Sobreviveu aos primeiros dias em ${town}.`,
        values: charData.psychology?.values || String(parsed.values || parsed.psychology?.values || "").trim() || "Valoriza lealdade e sobrevivência."
      };
      return JSON.stringify(complete, null, 2);
    }
  } catch (e) {}
  return text;
}

function stripLegacyCharacterFields(char) {
  if (!char || typeof char !== "object") return char;
  const clean = { ...char };
  delete clean.appearance;
  delete clean.quirk;
  delete clean.radioEffect;

  // Campos estruturados de customizacao sao preservados integralmente
  if (Array.isArray(clean.traits)) clean.traits = [...clean.traits];
  if (clean.skills && typeof clean.skills === "object" && !Array.isArray(clean.skills)) {
    clean.skills = { ...clean.skills };
  }
  if (clean.visual && typeof clean.visual === "object" && !Array.isArray(clean.visual)) {
    clean.visual = {
      ...clean.visual,
      ...(Array.isArray(clean.visual.clothing) ? { clothing: clean.visual.clothing.map((c) => (c && typeof c === "object" ? { ...c } : c)) } : {})
    };
  }
  if (Array.isArray(clean.startingInventory)) {
    clean.startingInventory = clean.startingInventory.map((item) => (item && typeof item === "object" ? { ...item } : item));
  }

  const cleanValues = String(clean.psychology?.values || "Sobrevivência em Knox County.").trim();
  clean.psychology = { values: cleanValues };

  if (clean.personality && typeof clean.personality === "object") {
    const cleanTrait = String(clean.personality.trait || "").trim() || "Sobrevivente pragmático";
    const cleanBackstory = normalizeJsonBackstory(clean.personality.backstory, {
      ...clean,
      personality: { ...clean.personality, trait: cleanTrait },
      psychology: clean.psychology
    });
    clean.personality = {
      trait: cleanTrait,
      backstory: cleanBackstory
    };
  }
  return clean;
}

function getGeneratedCharsFilePath() {
  const override = String(process.env.LIVING_GENERATED_CHARS_FILE || "").trim();
  return override ? path.resolve(override) : GENERATED_CHARS_FILE;
}

function loadGeneratedCharacters() {
  const filePath = getGeneratedCharsFilePath();
  try {
    if (fs.existsSync(filePath)) {
      const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
      if (Array.isArray(data)) {
        let identityMigrationNeeded = false;
        const characters = data.map((raw) => {
          if (!raw || typeof raw !== "object") return raw;
          const uuid = normalizeUuid(raw.uuid);
          if (uuid !== raw.uuid) identityMigrationNeeded = true;
          return stripLegacyCharacterFields({ ...raw, uuid });
        });
        if (identityMigrationNeeded) saveGeneratedCharacters(characters);
        return characters;
      }
    }
  } catch (e) {}
  return [];
}

function saveGeneratedCharacters(list) {
  const filePath = getGeneratedCharsFilePath();
  try {
    const sanitized = Array.isArray(list)
      ? list.map((raw) => raw && typeof raw === "object"
        ? stripLegacyCharacterFields({ ...raw, uuid: normalizeUuid(raw.uuid) })
        : raw)
      : [];
    fs.writeFileSync(filePath, JSON.stringify(sanitized, null, 2), "utf8");
  } catch (e) {}
}

function getMemoriesDir() {
  const isolatedChars = process.env.LIVING_GENERATED_CHARS_FILE && String(process.env.LIVING_GENERATED_CHARS_FILE).trim();
  if (isolatedChars) {
    return path.join(path.dirname(path.resolve(isolatedChars)), "memories");
  }
  return CHAR_MEMORIES_DIR;
}

function ensureMemoriesDir() {
  const dir = getMemoriesDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function sanitizeMemoryId(characterId) {
  return String(characterId || "").trim().replace(/[^A-Za-z0-9_-]/g, "_");
}

function getGroupMemoryFile() {
  const explicit = process.env.LIVING_GROUP_MEMORY_FILE && String(process.env.LIVING_GROUP_MEMORY_FILE).trim();
  if (explicit) return path.resolve(explicit);
  const isolatedChars = process.env.LIVING_GENERATED_CHARS_FILE && String(process.env.LIVING_GENERATED_CHARS_FILE).trim();
  if (isolatedChars) {
    return path.join(path.dirname(path.resolve(isolatedChars)), "_group_chat.json");
  }
  return path.join(CHAR_MEMORIES_DIR, "_group_chat.json");
}

function getCharacterMemoryFile(characterId) {
  const safeId = sanitizeMemoryId(characterId);
  if (!safeId) return null;
  return path.join(getMemoriesDir(), `${safeId}.json`);
}

function migrateLegacyCharacterMemories() {
  try {
    ensureMemoriesDir();
    if (!fs.existsSync(CHAR_MEMORIES_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(CHAR_MEMORIES_FILE, "utf8"));
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      for (const [id, entry] of Object.entries(raw)) {
        const file = getCharacterMemoryFile(id);
        if (!file || fs.existsSync(file) || !entry || typeof entry !== "object") continue;
        fs.writeFileSync(file, JSON.stringify({
          id,
          history: Array.isArray(entry.history) ? entry.history : [],
          facts: Array.isArray(entry.facts) ? entry.facts : [],
          updatedAt: entry.updatedAt || null
        }, null, 2), "utf8");
      }
    }
    fs.unlinkSync(CHAR_MEMORIES_FILE);
  } catch (e) {}
}

migrateLegacyCharacterMemories();

function loadCharacterMemories() {
  const out = {};
  try {
    const dir = ensureMemoriesDir();
    for (const name of fs.readdirSync(dir)) {
      if (!name.toLowerCase().endsWith(".json") || name === "_group_chat.json") continue;
      const file = path.join(dir, name);
      try {
        const entry = JSON.parse(fs.readFileSync(file, "utf8"));
        if (!entry || typeof entry !== "object") continue;
        const id = entry.id || path.basename(name, ".json");
        out[id] = {
          history: Array.isArray(entry.history) ? entry.history : [],
          facts: Array.isArray(entry.facts) ? entry.facts : [],
          updatedAt: entry.updatedAt || null
        };
      } catch (e) {}
    }
  } catch (e) {}
  return out;
}

function saveCharacterMemories(memories) {
  try {
    ensureMemoriesDir();
    if (!memories || typeof memories !== "object") return;
    for (const [id, entry] of Object.entries(memories)) {
      const file = getCharacterMemoryFile(id);
      if (!file || !entry || typeof entry !== "object") continue;
      fs.writeFileSync(file, JSON.stringify({
        id,
        history: Array.isArray(entry.history) ? entry.history : [],
        facts: Array.isArray(entry.facts) ? entry.facts : [],
        updatedAt: entry.updatedAt || null
      }, null, 2), "utf8");
    }
  } catch (e) {}
}

function getCharacterMemory(characterId) {
  const file = getCharacterMemoryFile(characterId);
  if (!file) return { history: [], facts: [], updatedAt: null };
  try {
    if (fs.existsSync(file)) {
      const entry = JSON.parse(fs.readFileSync(file, "utf8"));
      if (entry && typeof entry === "object") {
        return {
          history: Array.isArray(entry.history) ? entry.history : [],
          facts: Array.isArray(entry.facts) ? entry.facts : [],
          updatedAt: entry.updatedAt || null
        };
      }
    }
  } catch (e) {}
  return { history: [], facts: [], updatedAt: null };
}

function updateCharacterMemory(characterId, updater) {
  const file = getCharacterMemoryFile(characterId);
  if (!file) return { history: [], facts: [], updatedAt: null };
  ensureMemoriesDir();
  const existing = getCharacterMemory(characterId);
  const cur = {
    history: Array.isArray(existing.history) ? existing.history : [],
    facts: Array.isArray(existing.facts) ? existing.facts : []
  };
  const next = updater(cur) || cur;
  const payload = {
    id: characterId,
    history: Array.isArray(next.history) ? next.history : [],
    facts: Array.isArray(next.facts) ? next.facts : [],
    updatedAt: new Date().toISOString()
  };
  try {
    fs.writeFileSync(file, JSON.stringify(payload, null, 2), "utf8");
  } catch (e) {}
  return {
    history: payload.history,
    facts: payload.facts,
    updatedAt: payload.updatedAt
  };
}

function seedGroupChatFromCharacterFiles(groupFile) {
  try {
    if (process.env.LIVING_GROUP_MEMORY_FILE || process.env.LIVING_GENERATED_CHARS_FILE) return null;
    if (fs.existsSync(groupFile)) return null;
    ensureMemoriesDir();
    const charsById = new Map(loadGeneratedCharacters().map((c) => [c.id, c]));
    const mergedTurns = [];
    const factsSet = new Set();
    for (const name of fs.readdirSync(CHAR_MEMORIES_DIR)) {
      if (!name.toLowerCase().endsWith(".json") || name === "_group_chat.json") continue;
      const file = path.join(CHAR_MEMORIES_DIR, name);
      try {
        const entry = JSON.parse(fs.readFileSync(file, "utf8"));
        if (!entry || typeof entry !== "object") continue;
        const targetId = entry.id || path.basename(name, ".json");
        const targetChar = charsById.get(targetId);
        const targetName = targetChar?.fullname || targetId;
        for (const f of (Array.isArray(entry.facts) ? entry.facts : [])) {
          if (f) factsSet.add(String(f));
        }
        for (const h of (Array.isArray(entry.history) ? entry.history : [])) {
          if (!h || !h.text) continue;
          const isUser = h.role === "user";
          const isNpcSender = h.senderType === "npc";
          const senderId = h.senderId || (isNpcSender ? "" : "player");
          const senderName = h.senderName || (isNpcSender ? "Outro NPC" : "Jogador (Player)");
          mergedTurns.push({
            ...h,
            authorType: h.authorType || (isUser ? (isNpcSender ? "npc" : "player") : "npc"),
            authorId: h.authorId || (isUser ? senderId : targetId),
            authorName: h.authorName || (isUser ? senderName : targetName),
            targetType: h.targetType || (isUser ? "npc" : (isNpcSender ? "npc" : "player")),
            targetId: h.targetId || (isUser ? targetId : senderId),
            targetName: h.targetName || (isUser ? targetName : senderName),
            senderType: h.senderType || (isNpcSender ? "npc" : "player"),
            senderId,
            senderName
          });
        }
      } catch (e) {}
    }
    mergedTurns.sort((a, b) => (Date.parse(a.ts || "") || 0) - (Date.parse(b.ts || "") || 0));
    const seeded = {
      id: "_group_chat",
      history: mergedTurns.slice(-120),
      facts: [...factsSet].slice(-40),
      updatedAt: mergedTurns.length > 0 ? new Date().toISOString() : null
    };
    fs.writeFileSync(groupFile, JSON.stringify(seeded, null, 2), "utf8");
    return seeded;
  } catch (e) {
    return null;
  }
}

function getGroupChatMemory() {
  const file = getGroupMemoryFile();
  if (!file) return { history: [], facts: [], updatedAt: null };
  try {
    if (fs.existsSync(file)) {
      const entry = JSON.parse(fs.readFileSync(file, "utf8"));
      if (entry && typeof entry === "object") {
        return {
          history: Array.isArray(entry.history) ? entry.history : [],
          facts: Array.isArray(entry.facts) ? entry.facts : [],
          updatedAt: entry.updatedAt || null
        };
      }
    } else {
      const seeded = seedGroupChatFromCharacterFiles(file);
      if (seeded) {
        return {
          history: seeded.history,
          facts: seeded.facts,
          updatedAt: seeded.updatedAt
        };
      }
    }
  } catch (e) {}
  return { history: [], facts: [], updatedAt: null };
}

function updateGroupChatMemory(updater) {
  const file = getGroupMemoryFile();
  if (!file) return { history: [], facts: [], updatedAt: null };
  const dir = path.dirname(file);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const existing = getGroupChatMemory();
  const cur = {
    history: Array.isArray(existing.history) ? [...existing.history] : [],
    facts: Array.isArray(existing.facts) ? [...existing.facts] : []
  };
  const next = updater(cur) || cur;
  const dedupFacts = [];
  const seenF = new Set();
  for (const f of (Array.isArray(next.facts) ? next.facts : [])) {
    const clean = String(f || "").trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seenF.has(key)) continue;
    seenF.add(key);
    dedupFacts.push(clean);
  }
  const payload = {
    id: "_group_chat",
    history: Array.isArray(next.history)
      ? next.history.slice(-120).map((item) => (
        item && typeof item === "object"
          ? (item.msgId ? item : { ...item, msgId: crypto.randomUUID() })
          : item
      ))
      : [],
    facts: dedupFacts.slice(-40),
    updatedAt: new Date().toISOString()
  };
  try {
    fs.writeFileSync(file, JSON.stringify(payload, null, 2), "utf8");
  } catch (e) {}
  return {
    history: payload.history,
    facts: payload.facts,
    updatedAt: payload.updatedAt
  };
}

function resolveGroupMessageIndex(history, selector = {}) {
  if (!Array.isArray(history) || history.length === 0) return -1;
  const cleanId = String(selector.msgId || "").trim();
  if (cleanId) {
    const byId = history.findIndex((h) => h && h.msgId === cleanId);
    if (byId >= 0) return byId;
  }
  const numIdx = Number(selector.index);
  const ts = selector.ts ? String(selector.ts) : "";
  const role = selector.role ? String(selector.role) : "";
  if (Number.isInteger(numIdx) && numIdx >= 0 && numIdx < history.length) {
    const cand = history[numIdx];
    if ((!ts || !cand?.ts || cand.ts === ts) && (!role || !cand?.role || cand.role === role)) {
      return numIdx;
    }
  }
  if (ts) {
    const matches = [];
    for (let i = 0; i < history.length; i++) {
      const h = history[i];
      if (h && h.ts === ts && (!role || h.role === role)) matches.push(i);
    }
    if (matches.length === 1) return matches[0];
    if (matches.length > 1 && Number.isInteger(numIdx)) {
      return matches.sort((a, b) => Math.abs(a - numIdx) - Math.abs(b - numIdx))[0];
    }
  }
  return -1;
}

function matchesTurnEntry(entry, target) {
  if (!entry || !target) return false;
  if (entry.msgId && target.msgId) return entry.msgId === target.msgId;
  if (entry.role !== target.role) return false;
  if (entry.ts && target.ts && entry.ts !== target.ts) return false;
  return String(entry.text || "") === String(target.text || "");
}

function updateCharacterMemoryFiles(mutator) {
  try {
    const dir = ensureMemoriesDir();
    for (const name of fs.readdirSync(dir)) {
      if (!name.toLowerCase().endsWith(".json") || name === "_group_chat.json") continue;
      const file = path.join(dir, name);
      try {
        const entry = JSON.parse(fs.readFileSync(file, "utf8"));
        if (!entry || typeof entry !== "object" || !Array.isArray(entry.history)) continue;
        const result = mutator(entry.history);
        if (!result || !result.changed) continue;
        const payload = {
          id: entry.id || path.basename(name, ".json"),
          history: result.history,
          facts: Array.isArray(entry.facts) ? entry.facts : [],
          updatedAt: new Date().toISOString()
        };
        fs.writeFileSync(file, JSON.stringify(payload, null, 2), "utf8");
      } catch (e) {}
    }
  } catch (e) {}
}

function mutateGroupChatMessage(params = {}) {
  const action = String(params.action || "").trim().toLowerCase();
  if (!["edit", "delete", "truncate"].includes(action)) {
    return { ok: false, status: 400, error: "Ação inválida. Use edit, delete ou truncate." };
  }
  const existing = getGroupChatMemory();
  const targetIdx = resolveGroupMessageIndex(existing.history, {
    msgId: params.msgId,
    index: params.index,
    ts: params.ts,
    role: params.role
  });
  if (targetIdx < 0) {
    return { ok: false, status: 404, error: "Mensagem não encontrada no histórico." };
  }

  const targetSnapshot = { ...existing.history[targetIdx] };
  let removedEntries = [];
  let editedEntry = null;
  let editedText = "";
  let editedAt = null;

  if (action === "edit") {
    editedText = String(params.text || "").trim();
    if (!editedText) {
      return { ok: false, status: 400, error: "O texto da mensagem não pode ficar em branco." };
    }
    editedAt = new Date().toISOString();
    const truncateAfter = Boolean(params.truncateAfter);
    const saved = updateGroupChatMemory((cur) => {
      const idx = resolveGroupMessageIndex(cur.history, {
        msgId: targetSnapshot.msgId || params.msgId,
        index: targetIdx,
        ts: targetSnapshot.ts,
        role: targetSnapshot.role
      });
      if (idx < 0) return cur;
      cur.history[idx] = {
        ...cur.history[idx],
        msgId: cur.history[idx].msgId || crypto.randomUUID(),
        text: editedText,
        editedAt
      };
      editedEntry = { ...cur.history[idx] };
      if (truncateAfter) {
        removedEntries = cur.history.slice(idx + 1);
        cur.history = cur.history.slice(0, idx + 1);
      }
      return cur;
    });

    updateCharacterMemoryFiles((hist) => {
      let changed = false;
      let nextHist = hist.map((h) => {
        if (matchesTurnEntry(h, targetSnapshot)) {
          changed = true;
          return { ...h, msgId: h.msgId || editedEntry?.msgId, text: editedText, editedAt };
        }
        return h;
      });
      if (removedEntries.length > 0) {
        const filtered = nextHist.filter((h) => !removedEntries.some((r) => matchesTurnEntry(h, r)));
        if (filtered.length !== nextHist.length) changed = true;
        nextHist = filtered;
      }
      return { changed, history: nextHist };
    });

    return {
      ok: true,
      action,
      editedMessage: editedEntry,
      deletedCount: removedEntries.length,
      history: saved.history,
      facts: saved.facts
    };
  }

  const saved = updateGroupChatMemory((cur) => {
    const idx = resolveGroupMessageIndex(cur.history, {
      msgId: targetSnapshot.msgId || params.msgId,
      index: targetIdx,
      ts: targetSnapshot.ts,
      role: targetSnapshot.role
    });
    if (idx < 0) return cur;
    if (action === "delete") {
      removedEntries = cur.history.splice(idx, 1);
    } else {
      const cutIndex = params.inclusive === false ? idx + 1 : idx;
      removedEntries = cur.history.slice(cutIndex);
      cur.history = cur.history.slice(0, cutIndex);
    }
    return cur;
  });

  if (removedEntries.length > 0) {
    updateCharacterMemoryFiles((hist) => {
      const nextHist = hist.filter((h) => !removedEntries.some((r) => matchesTurnEntry(h, r)));
      return { changed: nextHist.length !== hist.length, history: nextHist };
    });
  }

  return {
    ok: true,
    action,
    deletedCount: removedEntries.length,
    history: saved.history,
    facts: saved.facts
  };
}

function loadConfig() {
  if (fs.existsSync(CONFIG_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf-8"));
      config = { ...config, ...data };
      // Cohere Transcribe 2 Nano runs locally and no longer uses a Cohere API key.
      delete config.cohereKey;
      // Remove legacy config keys for retired TTS engines (Qwen3-TTS and Gemini TTS).
      delete config.qwen3Gpu;
      delete config.qwen3Url;
      if (["qwen3-tts", "gemini"].includes(String(config.ttsProvider || "").toLowerCase())) {
        config.ttsProvider = "kokoro";
      }
      config.ttsLanguage = normalizeTtsLanguage(config.ttsLanguage || "pt-br");
    } catch (e) {
      console.error("[Erro] Falha ao ler config.json:", e.message);
    }
  }
  return config;
}

function saveConfig(newConfig) {
  config = { ...config, ...newConfig };
  if (!fs.existsSync(RESOURCES_DIR)) fs.mkdirSync(RESOURCES_DIR, { recursive: true });
  const serialized = JSON.stringify(config, null, 2);
  const tmpFile = `${CONFIG_FILE}.tmp`;
  try {
    fs.writeFileSync(tmpFile, serialized, "utf-8");
    fs.renameSync(tmpFile, CONFIG_FILE);
  } catch (e) {
    try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch {}
    fs.writeFileSync(CONFIG_FILE, serialized, "utf-8");
  }
  return config;
}

function getConfig() {
  return config;
}

const recentLogs = [];
let nextLogId = 1;
const IS_TEST_ENV = Boolean(process.env.NODE_TEST_CONTEXT);
if (!IS_TEST_ENV) {
  try {
    if (!fs.existsSync(RESOURCES_DIR)) fs.mkdirSync(RESOURCES_DIR, { recursive: true });
    fs.appendFileSync(LOG_FILE, `\n=== Sessão iniciada em ${new Date().toLocaleString("pt-BR")} ===\n`, "utf-8");
  } catch (e) {}
}

function addLog(type, message) {
  const timestamp = new Date().toLocaleTimeString("pt-BR");
  const entry = { id: nextLogId++, timestamp, type, message: String(message ?? "") };
  const line = `[${timestamp}] [${type}] ${entry.message}`;
  recentLogs.unshift(entry);
  if (!IS_TEST_ENV) {
    try {
      fs.appendFileSync(LOG_FILE, line + "\n", "utf-8");
    } catch (e) {}
  }
  console.log(line);
}

loadConfig();

module.exports = {
  getConfig,
  loadConfig,
  saveConfig,
  loadGeneratedCharacters,
  saveGeneratedCharacters,
  stripLegacyCharacterFields,
  normalizeJsonBackstory,
  loadCharacterMemories,
  saveCharacterMemories,
  getCharacterMemory,
  updateCharacterMemory,
  getGroupChatMemory,
  updateGroupChatMemory,
  mutateGroupChatMessage,
  recentLogs,
  addLog,
  LOG_FILE
};
