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

    this.kokoroVoice = String(data.kokoroVoice || (this.isFemale() ? "pf_dora" : "pm_alex")).trim();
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
    return {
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
    };
  }

  toJSON() {
    return {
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
      kokoroVoice: this.kokoroVoice,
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
    };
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
