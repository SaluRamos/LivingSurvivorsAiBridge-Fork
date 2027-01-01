const crypto = require("crypto");
const {
  getTrustLevelInfo,
  getFriendshipLevelInfo,
  getRomanceLevelInfo,
  clampStatusDelta
} = require("../relationships");
const { generateNpcSocialExchange, decideNpcSocialContinuation } = require("../ai-providers");

const DEFAULT_NPC_SOCIAL_CONFIG = Object.freeze({
  enabled: true,
  minIntervalMinutes: 8,
  maxIntervalMinutes: 20,
  chancePerAttempt: 0.35,
  maxRounds: 3,
  pauseBetweenTurnsSeconds: 0.5
});

function normalizeNpcSocialConfig(input = {}) {
  const minIntervalMinutes = clampNumber(input.minIntervalMinutes, DEFAULT_NPC_SOCIAL_CONFIG.minIntervalMinutes, 1, 1440);
  const maxIntervalMinutes = Math.max(minIntervalMinutes, clampNumber(input.maxIntervalMinutes, DEFAULT_NPC_SOCIAL_CONFIG.maxIntervalMinutes, 1, 1440));
  return {
    enabled: input.enabled !== false,
    minIntervalMinutes,
    maxIntervalMinutes,
    chancePerAttempt: clampNumber(input.chancePerAttempt, DEFAULT_NPC_SOCIAL_CONFIG.chancePerAttempt, 0, 1),
    maxRounds: Math.round(clampNumber(input.maxRounds, DEFAULT_NPC_SOCIAL_CONFIG.maxRounds, 1, 4)),
    pauseBetweenTurnsSeconds: Math.round(clampNumber(input.pauseBetweenTurnsSeconds, DEFAULT_NPC_SOCIAL_CONFIG.pauseBetweenTurnsSeconds, 0, 5) * 10) / 10
  };
}

function clampNumber(value, fallback, minimum, maximum) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(minimum, Math.min(maximum, number));
}

function scheduleNextAttempt(settings, now = Date.now(), random = Math.random) {
  const minMs = settings.minIntervalMinutes * 60 * 1000;
  const maxMs = settings.maxIntervalMinutes * 60 * 1000;
  return Math.round(now + minMs + Math.floor(random() * (maxMs - minMs + 1)));
}

function findRelationship(character, otherUuid) {
  if (!character || !Array.isArray(character.relationships)) return null;
  return character.relationships.find((entry) => entry && typeof entry === "object"
    && (entry.type === "npc" || entry.targetUuid)
    && String(entry.targetUuid || "") === String(otherUuid)) || null;
}

function ensureRelationship(character, otherCharacter) {
  if (!Array.isArray(character.relationships)) character.relationships = [];
  const targetUuid = String(otherCharacter.uuid || "");
  let entry = findRelationship(character, targetUuid);
  if (!entry) {
    entry = {
      type: "npc",
      targetUuid,
      targetId: String(otherCharacter.id || ""),
      targetName: String(otherCharacter.fullname || "Sobrevivente"),
      trust: 0.5,
      friendship: 0.5,
      romance: 0,
      conversationCount: 0,
      lastConversationAt: null,
      lastTopics: [],
      history: []
    };
    character.relationships.push(entry);
  }
  entry.type = "npc";
  entry.targetUuid = targetUuid;
  entry.targetId = String(otherCharacter.id || entry.targetId || "");
  entry.targetName = String(otherCharacter.fullname || entry.targetName || "Sobrevivente");
  entry.targetAge = Number(otherCharacter.age) || 30;
  entry.trust = getTrustLevelInfo(entry.trust ?? 0.5).score;
  entry.friendship = getFriendshipLevelInfo(entry.friendship ?? 0.5).score;
  entry.romance = Number(character.age) < 18 || Number(otherCharacter.age) < 18
    ? 0
    : getRomanceLevelInfo(entry.romance ?? 0, character.age).score;
  entry.conversationCount = Math.max(0, Math.round(Number(entry.conversationCount) || 0));
  entry.lastTopics = Array.isArray(entry.lastTopics) ? entry.lastTopics.slice(-8) : [];
  entry.history = Array.isArray(entry.history) ? entry.history.slice(-20) : [];
  return entry;
}

function ensureNpcPairRelationship(characterA, characterB) {
  const relA = ensureRelationship(characterA, characterB);
  const relB = ensureRelationship(characterB, characterA);
  // Both sides represent a shared pair bar. Reconcile old asymmetric records conservatively.
  const trust = getTrustLevelInfo((relA.trust + relB.trust) / 2).score;
  const friendship = getFriendshipLevelInfo((relA.friendship + relB.friendship) / 2).score;
  const romance = Number(characterA.age) < 18 || Number(characterB.age) < 18
    ? 0
    : getRomanceLevelInfo((relA.romance + relB.romance) / 2, characterA.age).score;
  for (const rel of [relA, relB]) Object.assign(rel, { trust, friendship, romance });
  return { a: relA, b: relB, trust, friendship, romance };
}

function applyPairDeltas(characterA, characterB, deltaInput = {}) {
  const pair = ensureNpcPairRelationship(characterA, characterB);
  const deltas = {
    trustDelta: clampStatusDelta(deltaInput.trustDelta),
    friendshipDelta: clampStatusDelta(deltaInput.friendshipDelta),
    romanceDelta: Number(characterA.age) < 18 || Number(characterB.age) < 18
      ? 0
      : clampStatusDelta(deltaInput.romanceDelta)
  };
  const next = {
    trust: getTrustLevelInfo(pair.trust + deltas.trustDelta).score,
    friendship: getFriendshipLevelInfo(pair.friendship + deltas.friendshipDelta).score,
    romance: Number(characterA.age) < 18 || Number(characterB.age) < 18
      ? 0
      : getRomanceLevelInfo(pair.romance + deltas.romanceDelta, characterA.age).score
  };
  Object.assign(pair.a, next);
  Object.assign(pair.b, next);
  return { ...next, deltas };
}

function toNpcPromptParticipant(character) {
  return {
    uuid: String(character.uuid || ""),
    id: String(character.id || ""),
    name: String(character.nickname || character.fullname || "Sobrevivente"),
    age: Number(character.age) || 30,
    profession: String(character.profession || "Sobrevivente"),
    personality: String(character.personality?.trait || character.personality?.backstory || ""),
    values: String(character.psychology?.values || ""),
    lang: String(character.lang || "pt-br")
  };
}

async function generateNpcConversation(config, initiator, target, options = {}) {
  if (!initiator || !target || String(initiator.uuid) === String(target.uuid)) {
    throw new Error("A conversa exige dois NPCs distintos com uuid.");
  }
  if (!initiator.uuid || !target.uuid) throw new Error("Os dois NPCs precisam possuir uuid estável.");

  const settings = normalizeNpcSocialConfig(options.settings || {});
  const pair = ensureNpcPairRelationship(initiator, target);
  const conversationId = crypto.randomUUID();
  const turns = [];
  const continueDecisions = [];
  let finalTopic = "conversa entre NPCs";
  let finalSummary = "Os dois NPCs conversaram brevemente.";
  let pairStatus = { trust: pair.trust, friendship: pair.friendship, romance: pair.romance };
  const exchangeGenerator = options.generateExchange || generateNpcSocialExchange;
  const continuationDecider = options.decideContinuation || decideNpcSocialContinuation;

  for (let round = 1; round <= settings.maxRounds; round += 1) {
    const firstSpeakerUuid = round === 1
      ? String(initiator.uuid)
      : (turns[turns.length - 1].speakerUuid === String(initiator.uuid) ? String(target.uuid) : String(initiator.uuid));
    const exchange = await exchangeGenerator(config, {
      participantA: toNpcPromptParticipant(initiator),
      participantB: toNpcPromptParticipant(target),
      initiatorUuid: String(initiator.uuid),
      firstSpeakerUuid,
      relationship: pairStatus,
      history: pair.a.history,
      worldSummary: options.worldSummary || "",
      language: initiator.lang || "pt-br"
    });
    if (!Array.isArray(exchange?.turns) || exchange.turns.length !== 2) {
      throw new Error("O intercâmbio NPC-NPC precisa conter exatamente duas falas.");
    }
    finalTopic = String(exchange.topic || finalTopic).slice(0, 48);
    finalSummary = String(exchange.memorySummary || finalSummary).slice(0, 220);
    for (const turn of exchange.turns) {
      if (![String(initiator.uuid), String(target.uuid)].includes(String(turn.speakerUuid))) {
        throw new Error("A conversa retornou uma fala de um NPC que não participa do par.");
      }
      const participant = String(turn.speakerUuid) === String(initiator.uuid) ? initiator : target;
      turns.push({
        speakerUuid: String(participant.uuid),
        speakerId: String(participant.id || ""),
        speakerName: String(participant.nickname || participant.fullname || "Sobrevivente"),
        text: String(turn.text || "").slice(0, 220),
        mood: String(turn.mood || "NEUTRAL").slice(0, 24)
      });
    }

    pairStatus = applyPairDeltas(initiator, target, exchange.deltas || {});
    const decision = round >= settings.maxRounds
      ? { shouldContinue: false, reason: "limite configurado de intercâmbios atingido" }
      : await continuationDecider(config, {
        round,
        maxRounds: settings.maxRounds,
        turns: turns.slice(-4),
        worldSummary: options.worldSummary || "",
        nearbyThreat: options.nearbyThreat === true,
        playerInCombat: options.playerInCombat === true
      });
    continueDecisions.push({ round, shouldContinue: decision.shouldContinue === true, reason: String(decision.reason || "") });
    if (!decision.shouldContinue) break;
  }

  const timestamp = new Date().toISOString();
  const summaries = [];
  for (const character of [initiator, target]) {
    const entry = findRelationship(character, character === initiator ? target.uuid : initiator.uuid);
    entry.conversationCount += 1;
    entry.lastConversationAt = timestamp;
    entry.lastTopics = [...entry.lastTopics, finalTopic].slice(-8);
    const historyItem = {
      conversationId,
      at: timestamp,
      topic: finalTopic,
      summary: String(finalSummary || `${initiator.fullname} e ${target.fullname} conversaram.`).slice(0, 220),
      turns: turns.map(({ speakerUuid, text }) => ({ speakerUuid, text }))
    };
    entry.history = [...entry.history, historyItem].slice(-20);
    summaries.push({ targetUuid: entry.targetUuid, trust: entry.trust, friendship: entry.friendship, romance: entry.romance });
  }

  return {
    id: conversationId,
    topic: finalTopic,
    memorySummary: finalSummary,
    initiatorUuid: String(initiator.uuid),
    initiatorId: String(initiator.id || ""),
    targetId: String(target.id || ""),
    participantUuids: [String(initiator.uuid), String(target.uuid)],
    turns,
    continueDecisions,
    relationship: {
      trust: pairStatus.trust,
      friendship: pairStatus.friendship,
      romance: pairStatus.romance,
      trustInfo: getTrustLevelInfo(pairStatus.trust),
      friendshipInfo: getFriendshipLevelInfo(pairStatus.friendship),
      romanceInfo: getRomanceLevelInfo(pairStatus.romance, Math.min(Number(initiator.age) || 30, Number(target.age) || 30))
    },
    summaries
  };
}

async function attemptNpcConversation({
  config = {},
  characters = [],
  initiator,
  target,
  context = {},
  saveCharacters = async () => {},
  log = () => {},
  now = Date.now(),
  random = Math.random,
  generateConversation = generateNpcConversation,
  force = false
} = {}) {
  const settings = normalizeNpcSocialConfig(config.npcSocial || {});
  const forced = force === true;
  if (!settings.enabled && !forced) return { ok: true, started: false, reason: "disabled" };
  if (!initiator || !target || String(initiator.uuid || "") === String(target.uuid || "")) {
    return { ok: false, started: false, reason: "invalid_pair" };
  }
  if (context.inRange === false) return { ok: true, started: false, reason: "out_of_range" };
  if (context.nearbyThreat === true || context.playerInCombat === true) {
    return { ok: true, started: false, reason: "unsafe_context" };
  }

  const socialState = initiator.npcSocial && typeof initiator.npcSocial === "object" ? initiator.npcSocial : {};
  const intervalKey = context.intervalKey || null;
  let nextAttemptAt = forced
    ? (settings.enabled ? scheduleNextAttempt(settings, now, random) : 0)
    : (Number(socialState.nextAttemptAt) || 0);
  if (!forced && (!nextAttemptAt || (intervalKey && socialState.intervalKey !== intervalKey))) {
    nextAttemptAt = scheduleNextAttempt(settings, now, random);
    initiator.npcSocial = { ...socialState, intervalKey, nextAttemptAt };
    await saveCharacters(characters);
    return { ok: true, started: false, reason: "scheduled", nextAttemptAt };
  }
  if (!forced && now < nextAttemptAt) return { ok: true, started: false, reason: "not_due", nextAttemptAt };

  initiator.npcSocial = {
    ...socialState,
    nextAttemptAt,
    lastAttemptAt: new Date(now).toISOString(),
    attempts: Math.max(0, Number(socialState.attempts) || 0) + 1
  };
  if (!forced) nextAttemptAt = scheduleNextAttempt(settings, now, random);
  initiator.npcSocial.nextAttemptAt = nextAttemptAt;
  if (!forced && random() >= settings.chancePerAttempt) {
    await saveCharacters(characters);
    return { ok: true, started: false, reason: "chance_miss", nextAttemptAt };
  }

  // Persist the next deadline before LLM work so restarts and parallel IPC checks cannot spam.
  await saveCharacters(characters);
  const conversation = await generateConversation(config, initiator, target, {
    settings,
    worldSummary: String(context.worldSummary || "").slice(0, 1200),
    nearbyThreat: context.nearbyThreat === true,
    playerInCombat: context.playerInCombat === true
  });
  if (nextAttemptAt > 0) conversation.nextAttemptAt = nextAttemptAt;
  await saveCharacters(characters);
  log("SOCIAL", `[NPC-NPC] ${initiator.fullname} e ${target.fullname} conversaram (${conversation.turns.length} falas, ${conversation.topic}).`);
  return { ok: true, started: true, conversation };
}

module.exports = {
  DEFAULT_NPC_SOCIAL_CONFIG,
  normalizeNpcSocialConfig,
  scheduleNextAttempt,
  findRelationship,
  ensureRelationship,
  ensureNpcPairRelationship,
  applyPairDeltas,
  generateNpcConversation,
  attemptNpcConversation
};
