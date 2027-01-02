/**
 * Living Survivors AI - sources/domain/Character.js
 * Entidade de domínio Character: encapsula dados, validação, normalização (> 2),
 * trava de romance para menores (age < 18), enums de relacionamento, deltas da LLM
 * e serialização para persistência (generated-survivors.json) e IPC (living_npc_roster.json).
 */

const crypto = require("crypto");
const {
  getTrustLevelInfo,
  getFriendshipLevelInfo,
  getRomanceLevelInfo,
  clampStatusDelta
} = require("../relationships");
const { TrustEnum, FriendshipEnum, RomanceEnum } = require("./relationship-enums");

const CALL_TRUST_THRESHOLD = 0.55;
const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function normalizeUuid(value) {
  const uuid = String(value || "").trim();
  return UUID_V4_PATTERN.test(uuid) ? uuid.toLowerCase() : crypto.randomUUID();
}

function normalizeUnitScore(val, fallback = 0.5) {
  let num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  // Regra crítica: usar > 2 (nunca > 1) para não transformar 1.05 em 0.01!
  if (num > 2) num = num / 100;
  return Math.max(0, Math.min(1, Number(num.toFixed(2))));
}

function normalizeOptionalString(val, maxLen = 120) {
  if (val === undefined || val === null) return undefined;
  const trimmed = String(val).trim().slice(0, maxLen);
  return trimmed || undefined;
}

function normalizeTraits(val) {
  if (!Array.isArray(val)) return undefined;
  const seen = new Set();
  const out = [];
  for (const item of val) {
    const clean = String(item || "").trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

function normalizeSkills(val) {
  if (!val || typeof val !== "object" || Array.isArray(val)) return undefined;
  const out = {};
  for (const [rawKey, rawLvl] of Object.entries(val)) {
    const key = String(rawKey || "").trim();
    if (!key) continue;
    const num = Number(rawLvl);
    if (!Number.isFinite(num)) continue;
    out[key] = Math.max(0, Math.min(10, Math.round(num)));
  }
  return out;
}

function normalizeColorRgb(val) {
  if (!val) return null;
  let r;
  let g;
  let b;
  if (typeof val === "string") {
    const hex = val.trim().replace(/^#/, "");
    if (/^[0-9a-f]{6}$/i.test(hex)) {
      r = parseInt(hex.slice(0, 2), 16) / 255;
      g = parseInt(hex.slice(2, 4), 16) / 255;
      b = parseInt(hex.slice(4, 6), 16) / 255;
    } else {
      return null;
    }
  } else if (Array.isArray(val) && val.length >= 3) {
    r = Number(val[0]);
    g = Number(val[1]);
    b = Number(val[2]);
  } else if (typeof val === "object") {
    r = Number(val.r);
    g = Number(val.g);
    b = Number(val.b);
  } else {
    return null;
  }
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return null;
  if (r > 1 || g > 1 || b > 1) {
    r /= 255;
    g /= 255;
    b /= 255;
  }
  const round4 = (n) => Math.max(0, Math.min(1, Math.round(n * 10000) / 10000));
  return { r: round4(r), g: round4(g), b: round4(b) };
}

function normalizeClothingVisualEntry(entry) {
  if (!entry || typeof entry !== "object") return null;
  const fullType = String(entry.fullType || "").trim();
  if (!fullType) return null;
  const out = { fullType };
  if (entry.slot !== undefined && entry.slot !== null) {
    const slot = String(entry.slot).trim();
    if (slot) out.slot = slot;
  }
  const tint = normalizeColorRgb(entry.tint);
  if (tint) out.tint = tint;
  if (entry.textureChoice !== undefined && entry.textureChoice !== null && Number.isFinite(Number(entry.textureChoice))) {
    out.textureChoice = Math.max(0, Math.floor(Number(entry.textureChoice)));
  }
  if (entry.baseTexture !== undefined && entry.baseTexture !== null && Number.isFinite(Number(entry.baseTexture))) {
    out.baseTexture = Math.max(0, Math.floor(Number(entry.baseTexture)));
  }
  return out;
}

function cloneClothingVisualEntry(entry) {
  const out = { fullType: entry.fullType };
  if (entry.slot) out.slot = entry.slot;
  if (entry.tint) out.tint = { ...entry.tint };
  if (entry.textureChoice !== undefined) out.textureChoice = entry.textureChoice;
  if (entry.baseTexture !== undefined) out.baseTexture = entry.baseTexture;
  return out;
}

function normalizeVisual(val) {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val !== "object" || Array.isArray(val)) return undefined;

  const rawSkin = Number(val.skinIndex);
  const skinIndex = Number.isFinite(rawSkin) ? Math.max(0, Math.min(4, Math.round(rawSkin))) : 0;
  const rawPitch = Number(val.pzVoicePitch);
  const pzVoicePitch = Number.isFinite(rawPitch)
    ? Math.max(0.5, Math.min(2.0, Math.round(rawPitch * 1000) / 1000))
    : 1.0;

  return {
    skinIndex,
    chestHair: Boolean(val.chestHair),
    hairModel: String(val.hairModel ?? "").trim(),
    hairColor: normalizeColorRgb(val.hairColor),
    hairStubble: Boolean(val.hairStubble),
    beardModel: String(val.beardModel ?? "").trim(),
    beardColor: normalizeColorRgb(val.beardColor),
    beardStubble: Boolean(val.beardStubble),
    pzVoice: String(val.pzVoice ?? "").trim(),
    pzVoicePitch,
    clothing: Array.isArray(val.clothing)
      ? val.clothing.map(normalizeClothingVisualEntry).filter(Boolean)
      : []
  };
}

function cloneVisual(visual) {
  if (!visual) return visual;
  return {
    skinIndex: visual.skinIndex,
    chestHair: visual.chestHair,
    hairModel: visual.hairModel,
    hairColor: visual.hairColor ? { ...visual.hairColor } : null,
    hairStubble: visual.hairStubble,
    beardModel: visual.beardModel,
    beardColor: visual.beardColor ? { ...visual.beardColor } : null,
    beardStubble: visual.beardStubble,
    pzVoice: visual.pzVoice,
    pzVoicePitch: visual.pzVoicePitch,
    clothing: Array.isArray(visual.clothing) ? visual.clothing.map(cloneClothingVisualEntry) : []
  };
}

function normalizeStartingInventory(val) {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (!Array.isArray(val)) return undefined;
  const out = [];
  for (const item of val) {
    if (!item || typeof item !== "object") continue;
    const fullType = String(item.fullType || "").trim();
    if (!fullType) continue;
    const rawQty = Number(item.quantity);
    const quantity = Number.isFinite(rawQty) ? Math.max(1, Math.min(999, Math.round(rawQty))) : 1;
    const hasCond = item.condition !== undefined && item.condition !== null && Number.isFinite(Number(item.condition));
    const entry = {
      fullType,
      quantity,
      condition: hasCond ? Math.max(0, Number(item.condition)) : null,
      equipped: Boolean(item.equipped),
      slot: item.slot !== undefined && item.slot !== null ? String(item.slot).trim() : ""
    };
    const tint = normalizeColorRgb(item.tint);
    if (tint) entry.tint = tint;
    if (item.textureChoice !== undefined && item.textureChoice !== null && Number.isFinite(Number(item.textureChoice))) {
      entry.textureChoice = Math.max(0, Math.floor(Number(item.textureChoice)));
    }
    if (item.baseTexture !== undefined && item.baseTexture !== null && Number.isFinite(Number(item.baseTexture))) {
      entry.baseTexture = Math.max(0, Math.floor(Number(item.baseTexture)));
    }
    out.push(entry);
  }
  return out;
}

function cloneStartingInventory(list) {
  if (!Array.isArray(list)) return list;
  return list.map((item) => {
    const out = {
      fullType: item.fullType,
      quantity: item.quantity,
      condition: item.condition,
      equipped: item.equipped,
      slot: item.slot
    };
    if (item.tint) out.tint = { ...item.tint };
    if (item.textureChoice !== undefined) out.textureChoice = item.textureChoice;
    if (item.baseTexture !== undefined) out.baseTexture = item.baseTexture;
    return out;
  });
}

class Character {
  static sanitizeNickname(raw) {
    if (raw === null || raw === undefined) return "";
    let clean = String(raw).replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
    clean = clean.replace(/^["'`«»]+|["'`«»]+$/g, "").trim();
    if (!clean || /^(null|undefined|nenhum|nenhuma|none|sem apelido)$/i.test(clean)) return "";
    return clean.slice(0, 32).trim();
  }

  constructor(data = {}) {
    const rawId = data.id && String(data.id).trim();
    this.id = rawId || `gen_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    // id remains as a compatibility key for existing IPC and memory files.
    // uuid is the stable identity used by social relationships when a name changes.
    this.uuid = normalizeUuid(data.uuid);
    this.fullname = String(data.fullname || "").trim() || "Sobrevivente Sem Nome";
    this.nickname = Character.sanitizeNickname(data.nickname);
    this.age = Math.max(5, Math.min(90, Math.round(Number(data.age) || 30)));
    this.gender = String(data.gender || "").toLowerCase().startsWith("f") ? "female" : "male";
    this.profession = String(data.profession || "Sobrevivente").trim();

    const desc = String(data.description || data.personality?.backstory || "").trim();
    this.personality = {
      trait: String(data.personality?.trait || "Personalizado").trim(),
      backstory: desc || "Sobrevivente criado no editor."
    };
    this.psychology = {
      values: String(data.psychology?.values || "Sobrevivência em Knox County.").trim()
    };
    this.spawnLocation = data.spawnLocation || null;
    this.relationships = Array.isArray(data.relationships)
      ? data.relationships.map((relationship) => relationship && typeof relationship === "object" ? { ...relationship } : relationship)
      : [];
    this.npcSocial = data.npcSocial && typeof data.npcSocial === "object" ? { ...data.npcSocial } : {};

    this.voice = String(data.voice || data.kokoroVoice || (this.isFemale() ? "pf_dora" : "pm_alex")).trim();
    this.pitchFactor = Number(data.pitchFactor) || 1.0;
    this.speed = Number(data.speed) || 1.0;
    this.lang = String(data.lang || "pt-br").trim();
    this.mode = data.mode === "RADIO" ? "RADIO" : "FACE_TO_FACE";
    this.greeting = String(data.greeting || "").trim();

    this.needs = data.needs && typeof data.needs === "object"
      ? { ...data.needs }
      : { hunger: 30, thirst: 28, fatigue: 35, health: 95 };
    this.state = data.state && typeof data.state === "object"
      ? { ...data.state }
      : { currentOrder: "Aguardando" };

    this.trust = normalizeUnitScore(data.trust, 0.5);
    this.friendship = normalizeUnitScore(data.friendship, 0.5);
    this.romance = this.isMinor() ? 0 : normalizeUnitScore(data.romance, 0);

    this.frequency = Number.isFinite(Number(data.frequency)) ? Math.round(Number(data.frequency)) : null;
    this.createdAt = data.createdAt || new Date().toISOString();

    this.professionId = normalizeOptionalString(data.professionId, 80);
    this.traits = normalizeTraits(data.traits);
    this.skills = normalizeSkills(data.skills);
    this.visual = normalizeVisual(data.visual);
    this.startingInventory = normalizeStartingInventory(data.startingInventory);
  }

  get kokoroVoice() {
    return this.voice;
  }

  set kokoroVoice(value) {
    this.voice = String(value || "").trim();
  }

  isMinor() {
    return this.age < 18;
  }

  isFemale() {
    return this.gender === "female";
  }

  canAnswerCalls() {
    return this.trust >= CALL_TRUST_THRESHOLD;
  }

  getTrustInfo() {
    return getTrustLevelInfo(this.trust);
  }

  getFriendshipInfo() {
    return getFriendshipLevelInfo(this.friendship);
  }

  getRomanceInfo() {
    return getRomanceLevelInfo(this.romance, this.age);
  }

  setTrust(value) {
    this.trust = getTrustLevelInfo(value).score;
    return this.getTrustInfo();
  }

  setFriendship(value) {
    this.friendship = getFriendshipLevelInfo(value).score;
    return this.getFriendshipInfo();
  }

  setRomance(value) {
    this.romance = this.isMinor() ? 0 : getRomanceLevelInfo(value, this.age).score;
    return this.getRomanceInfo();
  }

  setNickname(value) {
    this.nickname = Character.sanitizeNickname(value);
    return this.nickname;
  }

  applyDeltas({ trustDelta = 0, friendshipDelta = 0, romanceDelta = 0 } = {}) {
    const td = clampStatusDelta(trustDelta);
    const fd = clampStatusDelta(friendshipDelta);
    const rd = this.isMinor() ? 0 : clampStatusDelta(romanceDelta);

    this.trust = normalizeUnitScore(this.trust + td, this.trust);
    this.friendship = normalizeUnitScore(this.friendship + fd, this.friendship);
    this.romance = this.isMinor() ? 0 : normalizeUnitScore(this.romance + rd, this.romance);

    return {
      deltas: { trustDelta: td, friendshipDelta: fd, romanceDelta: rd },
      trustInfo: this.getTrustInfo(),
      friendshipInfo: this.getFriendshipInfo(),
      romanceInfo: this.getRomanceInfo()
    };
  }

  appendCustomizationFields(target, includeNulls = false) {
    if (this.professionId !== undefined) {
      target.professionId = this.professionId;
    }
    if (this.traits !== undefined) {
      target.traits = [...this.traits];
    }
    if (this.skills !== undefined) {
      target.skills = { ...this.skills };
    }
    if (this.visual !== undefined) {
      if (this.visual !== null) {
        target.visual = cloneVisual(this.visual);
      } else if (includeNulls) {
        target.visual = null;
      }
    }
    if (this.startingInventory !== undefined) {
      if (Array.isArray(this.startingInventory)) {
        target.startingInventory = cloneStartingInventory(this.startingInventory);
      } else if (includeNulls) {
        target.startingInventory = null;
      }
    }
    return target;
  }

  toRosterEntry(index = 0) {
    const loc = this.spawnLocation || {};
    const defaultFreq = 100100 + index * 200;
    const freq = this.frequency && this.frequency >= 88000 && this.frequency <= 108000
      ? this.frequency
      : defaultFreq;
    const trustInfo = this.getTrustInfo();
    const friendshipInfo = this.getFriendshipInfo();
    const romanceInfo = this.getRomanceInfo();
    const npcRelationships = this.relationships
      .filter((entry) => entry && typeof entry === "object" && entry.targetUuid)
      .map((entry) => {
        const relationshipTrust = getTrustLevelInfo(entry.trust);
        const relationshipFriendship = getFriendshipLevelInfo(entry.friendship);
        const relationshipRomance = getRomanceLevelInfo(entry.romance, Math.min(this.age, Number(entry.targetAge) || 30));
        return {
          uuid: String(entry.targetUuid),
          id: String(entry.targetId || ""),
          fullname: String(entry.targetName || "Sobrevivente"),
          age: Number(entry.targetAge) || 30,
          trust: relationshipTrust.score,
          friendship: relationshipFriendship.score,
          romance: relationshipRomance.score,
          trustLabel: relationshipTrust.label,
          friendshipLabel: relationshipFriendship.label,
          romanceLabel: relationshipRomance.disabled ? "" : relationshipRomance.label
        };
      });
    return this.appendCustomizationFields({
      id: this.id,
      uuid: this.uuid,
      fullname: this.fullname,
      nickname: this.nickname || "",
      gender: this.gender,
      age: this.age,
      profession: this.profession,
      town: String(loc.town || "Knox Country"),
      street: String(loc.street || ""),
      x: Math.round(Number(loc.x) || 0),
      y: Math.round(Number(loc.y) || 0),
      z: Math.round(Number(loc.z) || 0),
      freq,
      freqText: `${(freq / 1000).toFixed(1)} MHz`,
      trust: this.trust,
      friendship: this.friendship,
      romance: this.isMinor() ? 0 : this.romance,
      npcRelationships,
      trustLabel: trustInfo.label,
      friendshipLabel: friendshipInfo.label,
      romanceLabel: romanceInfo.disabled ? "" : romanceInfo.label
    }, false);
  }

  toJSON() {
    return this.appendCustomizationFields({
      id: this.id,
      uuid: this.uuid,
      fullname: this.fullname,
      nickname: this.nickname || "",
      age: this.age,
      gender: this.gender,
      profession: this.profession,
      personality: { ...this.personality },
      psychology: { ...this.psychology },
      spawnLocation: this.spawnLocation ? { ...this.spawnLocation } : null,
      relationships: [...this.relationships],
      npcSocial: { ...this.npcSocial },
      voice: this.voice,
      kokoroVoice: this.voice,
      pitchFactor: this.pitchFactor,
      speed: this.speed,
      lang: this.lang,
      mode: this.mode,
      greeting: this.greeting,
      needs: { ...this.needs },
      trust: this.trust,
      friendship: this.friendship,
      romance: this.isMinor() ? 0 : this.romance,
      state: { ...this.state },
      createdAt: this.createdAt
    }, true);
  }

  static fromJSON(data) {
    return new Character(data);
  }

  static create(payload) {
    return new Character(payload);
  }
}

module.exports = {
  Character,
  CALL_TRUST_THRESHOLD,
  normalizeUnitScore,
  normalizeUuid,
  TrustEnum,
  FriendshipEnum,
  RomanceEnum
};
