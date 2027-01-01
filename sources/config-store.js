/**
 * Living Survivors AI - config-store.js
 * Gerencia config.json, generated-survivors.json e o buffer de logs do painel.
 */

const fs = require("fs");
const path = require("path");
const { normalizeUuid } = require("./domain/Character");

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
  geminiKey: "",
  geminiModel: "gemini-2.5-flash-lite",
  sttProvider: "local",
  sttLocalUrl: "http://127.0.0.1:8000/v1/audio/transcriptions",
  sttLocalModel: "small",
  sttGpu: "auto",
  sttVoiceIsolation: "standard",
  groqKey: "",
  openaiKey: "",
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
  qwen3Gpu: "auto",
  ttsProvider: "kokoro",
  kokoroUrl: "http://127.0.0.1:8880",
  chatterboxUrl: "http://127.0.0.1:8881",
  qwen3Url: "http://127.0.0.1:8882",
  neuttsMiniUrl: "http://127.0.0.1:8883",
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

function loadGeneratedCharacters() {
  try {
    if (fs.existsSync(GENERATED_CHARS_FILE)) {
      const data = JSON.parse(fs.readFileSync(GENERATED_CHARS_FILE, "utf8"));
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
  try {
    const sanitized = Array.isArray(list)
      ? list.map((raw) => raw && typeof raw === "object"
        ? stripLegacyCharacterFields({ ...raw, uuid: normalizeUuid(raw.uuid) })
        : raw)
      : [];
    fs.writeFileSync(GENERATED_CHARS_FILE, JSON.stringify(sanitized, null, 2), "utf8");
  } catch (e) {}
}

function ensureMemoriesDir() {
  if (!fs.existsSync(CHAR_MEMORIES_DIR)) {
    fs.mkdirSync(CHAR_MEMORIES_DIR, { recursive: true });
  }
}

function sanitizeMemoryId(characterId) {
  return String(characterId || "").trim().replace(/[^A-Za-z0-9_-]/g, "_");
}

function getCharacterMemoryFile(characterId) {
  const safeId = sanitizeMemoryId(characterId);
  if (!safeId) return null;
  return path.join(CHAR_MEMORIES_DIR, `${safeId}.json`);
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
    ensureMemoriesDir();
    for (const name of fs.readdirSync(CHAR_MEMORIES_DIR)) {
      if (!name.toLowerCase().endsWith(".json")) continue;
      const file = path.join(CHAR_MEMORIES_DIR, name);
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

function loadConfig() {
  if (fs.existsSync(CONFIG_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf-8"));
      config = { ...config, ...data };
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
  recentLogs,
  addLog,
  LOG_FILE
};
