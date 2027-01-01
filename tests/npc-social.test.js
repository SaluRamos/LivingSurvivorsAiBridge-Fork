const test = require("node:test");
const assert = require("node:assert/strict");
const { Character } = require("../sources/domain/Character");
const { generateNpcSocialExchange, decideNpcSocialContinuation } = require("../sources/ai-providers");
const {
  normalizeNpcSocialConfig,
  scheduleNextAttempt,
  ensureNpcPairRelationship,
  applyPairDeltas,
  generateNpcConversation,
  attemptNpcConversation
} = require("../sources/domain/npc-social");

test("Character exposes stable UUID v4 in JSON and roster while preserving legacy id", () => {
  const character = Character.create({ id: "legacy-character-id", fullname: "Ana" });
  const uuid = character.uuid;
  assert.match(uuid, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.equal(character.toJSON().uuid, uuid);
  assert.equal(character.toRosterEntry().uuid, uuid);
  assert.equal(character.toJSON().id, "legacy-character-id");

  const restored = Character.fromJSON({ ...character.toJSON(), fullname: "Ana Silva" });
  assert.equal(restored.uuid, uuid);
});

test("NPC pair relationship is reciprocal and romance stays locked if either NPC is a minor", () => {
  const adult = Character.create({ id: "adult", fullname: "Marta", age: 30, romance: 0.4 });
  const minor = Character.create({ id: "minor", fullname: "Leo", age: 16, romance: 0.8 });
  const pair = ensureNpcPairRelationship(adult, minor);
  assert.equal(pair.romance, 0);

  const result = applyPairDeltas(adult, minor, {
    trustDelta: 0.05,
    friendshipDelta: 0.07,
    romanceDelta: 0.1
  });
  assert.equal(result.trust, 0.55);
  assert.equal(result.friendship, 0.57);
  assert.equal(result.romance, 0);
  assert.equal(adult.relationships[0].trust, minor.relationships[0].trust);
  assert.equal(adult.relationships[0].friendship, minor.relationships[0].friendship);
  assert.equal(adult.relationships[0].romance, 0);
});

test("social schedule clamps configuration and samples a delay within the configured interval", () => {
  const settings = normalizeNpcSocialConfig({
    minIntervalMinutes: 5,
    maxIntervalMinutes: 15,
    chancePerAttempt: 0.75,
    maxRounds: 99
  });
  assert.equal(settings.minIntervalMinutes, 5);
  assert.equal(settings.maxIntervalMinutes, 15);
  assert.equal(settings.chancePerAttempt, 0.75);
  assert.equal(settings.maxRounds, 4);
  assert.equal(scheduleNextAttempt(settings, 1000, () => 0.5), 1000 + 10 * 60 * 1000);
});

test("NPC conversation uses a separate continuation decision and respects configured round cap", async () => {
  const first = Character.create({ id: "a", fullname: "Nina", age: 27 });
  const second = Character.create({ id: "b", fullname: "Ivo", age: 31 });
  let generationCalls = 0;
  let continuationCalls = 0;
  const conversation = await generateNpcConversation({}, first, second, {
    settings: { maxRounds: 3 },
    generateExchange: async (_config, payload) => {
      generationCalls += 1;
      const otherUuid = payload.firstSpeakerUuid === first.uuid ? second.uuid : first.uuid;
      return {
        topic: "plano de sobrevivência",
        turns: [
          { speakerUuid: payload.firstSpeakerUuid, text: "Precisamos guardar água.", mood: "CALM" },
          { speakerUuid: otherUuid, text: "Vou conferir o poço.", mood: "FOCUSED" }
        ],
        deltas: { trustDelta: 0.03, friendshipDelta: 0.02, romanceDelta: 0.04 },
        memorySummary: "Conversaram sobre água."
      };
    },
    decideContinuation: async () => {
      continuationCalls += 1;
      return { shouldContinue: continuationCalls === 1, reason: "ainda há um assunto curto" };
    }
  });

  assert.equal(generationCalls, 2);
  assert.equal(continuationCalls, 2);
  assert.equal(conversation.turns.length, 4);
  assert.equal(conversation.continueDecisions[0].shouldContinue, true);
  assert.equal(conversation.continueDecisions[1].shouldContinue, false);
  assert.equal(conversation.relationship.trust, 0.56);
  assert.equal(conversation.relationship.friendship, 0.54);
  assert.equal(conversation.relationship.romance, 0.08);
  assert.equal(first.relationships[0].history.length, 1);
  assert.equal(second.relationships[0].history.length, 1);
  assert.equal(first.relationships[0].history[0].topic, "plano de sobrevivência");
});

test("scheduler-facing attempt service persists randomized deadline and starts due NPC conversation", async () => {
  const initiator = Character.create({ id: "start", fullname: "Rita", age: 29 });
  const target = Character.create({ id: "target", fullname: "Caio", age: 32 });
  const characters = [initiator, target];
  const config = {
    npcSocial: {
      enabled: true,
      minIntervalMinutes: 1,
      maxIntervalMinutes: 1,
      chancePerAttempt: 1,
      maxRounds: 2
    }
  };
  let saves = 0;
  let starts = 0;
  const options = {
    config,
    characters,
    initiator,
    target,
    random: () => 0,
    saveCharacters: async () => { saves += 1; },
    generateConversation: async () => {
      starts += 1;
      return { id: "conversation-1", topic: "conhecer o outro", turns: [{ speakerUuid: initiator.uuid, text: "Olá." }] };
    }
  };

  const scheduled = await attemptNpcConversation({ ...options, now: 1000 });
  assert.equal(scheduled.reason, "scheduled");
  assert.equal(starts, 0);
  assert.ok(initiator.npcSocial.nextAttemptAt > 1000);

  const due = await attemptNpcConversation({ ...options, now: initiator.npcSocial.nextAttemptAt });
  assert.equal(due.started, true);
  assert.equal(due.conversation.nextAttemptAt, initiator.npcSocial.nextAttemptAt);
  assert.equal(starts, 1);
  assert.equal(saves, 3);
});

test("forced NPC conversation bypasses auto settings and chance while keeping safety checks", async () => {
  const initiator = Character.create({ id: "forced-a", fullname: "Lia", age: 27 });
  const target = Character.create({ id: "forced-b", fullname: "Rui", age: 30 });
  let starts = 0;
  const result = await attemptNpcConversation({
    config: { npcSocial: { enabled: false, chancePerAttempt: 0, maxRounds: 1 } },
    characters: [initiator, target],
    initiator,
    target,
    context: { inRange: true },
    force: true,
    generateConversation: async () => {
      starts += 1;
      return { id: "forced-conversation", topic: "conversa espontânea", turns: [] };
    }
  });

  assert.equal(result.started, true);
  assert.equal(starts, 1);

  const blocked = await attemptNpcConversation({
    config: { npcSocial: { enabled: false } },
    characters: [initiator, target],
    initiator,
    target,
    context: { inRange: true, nearbyThreat: true },
    force: true,
    generateConversation: async () => { throw new Error("não deve gerar em contexto perigoso"); }
  });
  assert.equal(blocked.started, false);
  assert.equal(blocked.reason, "unsafe_context");
});

test("automatic NPC conversations do not depend on the in-game clock", async () => {
  const initiator = Character.create({ id: "window-a", fullname: "Lia", age: 27 });
  const target = Character.create({ id: "window-b", fullname: "Rui", age: 30 });
  let starts = 0;
  const result = await attemptNpcConversation({
    config: { npcSocial: { enabled: true } },
    characters: [initiator, target],
    initiator,
    target,
    context: { gameTime: "23:15" },
    force: true,
    generateConversation: async () => { starts += 1; return { id: "late", turns: [] }; }
  });
  assert.equal(result.started, true);
  assert.equal(starts, 1);
});

test("social exchange and continuation use the selected LLM adapter with strict JSON responses", async () => {
  const originalFetch = global.fetch;
  const requests = [];
  const a = Character.create({ id: "a", fullname: "Lia", age: 25 });
  const b = Character.create({ id: "b", fullname: "Tom", age: 28 });
  const config = { provider: "openai", openaiKey: "test-key", openaiModel: "gpt-test" };
  const replies = [
    JSON.stringify({
      topic: "conhecer o outro",
      turns: [
        { speakerUuid: a.uuid, text: "O que você fazia antes?", mood: "CURIOUS" },
        { speakerUuid: b.uuid, text: "Eu trabalhava numa oficina.", mood: "CALM" }
      ],
      trustDelta: 0.03,
      friendshipDelta: 0.05,
      romanceDelta: 0,
      memorySummary: "Contaram sobre o passado."
    }),
    JSON.stringify({ continue: false, reason: "o assunto terminou" })
  ];
  global.fetch = async (url, options) => {
    requests.push({ url, body: JSON.parse(options.body) });
    return {
      ok: true,
      json: async () => ({ choices: [{ message: { content: replies.shift() } }] })
    };
  };
  try {
    const exchange = await generateNpcSocialExchange(config, {
      participantA: { uuid: a.uuid, id: a.id, name: a.fullname, age: a.age },
      participantB: { uuid: b.uuid, id: b.id, name: b.fullname, age: b.age },
      initiatorUuid: a.uuid,
      firstSpeakerUuid: a.uuid
    });
    const decision = await decideNpcSocialContinuation(config, { round: 1, maxRounds: 3, turns: exchange.turns });
    assert.equal(exchange.turns[0].speakerUuid, a.uuid);
    assert.equal(exchange.deltas.trustDelta, 0.03);
    assert.equal(decision.shouldContinue, false);
    assert.equal(requests.length, 2);
    assert.equal(requests[0].body.response_format.type, "json_object");
    assert.equal(requests[1].body.response_format.type, "json_object");
  } finally {
    global.fetch = originalFetch;
  }
});
