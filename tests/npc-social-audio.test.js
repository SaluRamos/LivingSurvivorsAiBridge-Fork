const test = require("node:test");
const assert = require("node:assert/strict");
const { playNpcSocialVoiceCommand } = require("../sources/domain/npc-social-audio");

test("NPC social speech reports start and finish only after serial TTS playback duration", async () => {
  const character = { id: "npc-a", uuid: "uuid-a", fullname: "Ana", voice: { id: "voice-a" } };
  const statuses = [];
  const events = [];
  let spokenArgs = null;
  const result = await playNpcSocialVoiceCommand({
    command: {
      id: "conversation-1_1",
      conversationId: "conversation-1",
      turnIndex: 1,
      command: "SPEAK",
      speakerId: "npc-a",
      text: "Vamos conferir a entrada.",
      mood: "FOCUSED"
    },
    config: { npcSocial: { pauseBetweenTurnsSeconds: 0.5 } },
    characters: [character],
    speak: async (...args) => {
      spokenArgs = args;
      events.push("synthesized");
      return { ok: true, durationSec: 1.25, playbackStarted: Promise.resolve() };
    },
    publishStatus: (status) => statuses.push(status),
    wait: async (ms) => { events.push(`wait:${ms}`); },
    log: () => {}
  });

  assert.equal(spokenArgs[1], "Vamos conferir a entrada.");
  assert.equal(spokenArgs[5], character);
  assert.deepEqual(events, ["synthesized", "wait:1750"]);
  assert.deepEqual(statuses.map((status) => status.status), ["started", "finished"]);
  assert.equal(result.ok, true);
  assert.equal(result.durationMs, 1250);
});

test("NPC social voice command rejects unknown speakers and reports provider failures to caller", async () => {
  await assert.rejects(() => playNpcSocialVoiceCommand({
    command: { id: "bad", conversationId: "conv", command: "SPEAK", speakerId: "missing", text: "Olá" },
    characters: [],
    speak: async () => ({ ok: true })
  }), /NPC emissor não encontrado/);

  await assert.rejects(() => playNpcSocialVoiceCommand({
    command: { id: "err", conversationId: "conv", command: "SPEAK", speakerId: "npc-a", text: "Olá" },
    characters: [{ id: "npc-a", fullname: "Ana" }],
    speak: async () => ({ ok: false, error: "TTS local indisponível" })
  }), /TTS local indisponível/);
});
