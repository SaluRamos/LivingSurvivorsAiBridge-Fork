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
  assert.equal(spokenArgs[2].communicationMode, "FACE_TO_FACE");
  assert.equal(spokenArgs[5], character);
  assert.deepEqual(spokenArgs[6], { streaming: true });
  assert.deepEqual(events, ["synthesized", "wait:1750"]);
  assert.deepEqual(statuses.map((status) => status.status), ["started", "finished"]);
  assert.equal(result.ok, true);
  assert.equal(result.durationMs, 1250);
});

test("NPC social speech streams face-to-face audio and emits started at TTFA before playback ends", async () => {
  const character = {
    id: "npc-b",
    uuid: "uuid-b",
    fullname: "Carlos",
    lang: "en-us",
    kokoroVoice: "am_michael",
    pitchFactor: 0.95,
    speed: 1.1
  };
  const statuses = [];
  const events = [];
  let spokenArgs = null;
  let resolveFinish;
  const playbackFinished = new Promise((resolve) => {
    resolveFinish = resolve;
  });

  const pending = playNpcSocialVoiceCommand({
    command: {
      id: "conversation-2_0",
      conversationId: "conversation-2",
      turnIndex: 0,
      command: "SPEAK",
      speakerId: "npc-b",
      text: "Check the perimeter.",
      mood: "ALERT"
    },
    config: { npcSocial: { pauseBetweenTurnsSeconds: 0.4 } },
    characters: [character],
    speak: async (...args) => {
      spokenArgs = args;
      return {
        ok: true,
        streaming: "native",
        playbackStarted: Promise.resolve(Date.now()),
        playbackFinished
      };
    },
    publishStatus: (status) => {
      statuses.push(status);
      events.push(`status:${status.status}`);
    },
    wait: async (ms) => {
      events.push(`wait:${ms}`);
    },
    log: () => {}
  });

  // Give microtasks a tick: "started" must already be published while playbackFinished is still pending
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(statuses.map((status) => status.status), ["started"]);
  assert.equal(spokenArgs[2].communicationMode, "FACE_TO_FACE");
  assert.equal(spokenArgs[2].selectedLanguage, "EN");
  assert.equal(spokenArgs[4].kokoroVoice, "am_michael");
  assert.equal(spokenArgs[4].kokoroLang, "en-us");
  assert.equal(spokenArgs[4].pitchFactor, 0.95);
  assert.equal(spokenArgs[4].kokoroSpeed, 1.1);
  assert.deepEqual(spokenArgs[6], { streaming: true });

  resolveFinish({ ok: true, durationSec: 2.3 });
  const result = await pending;
  assert.deepEqual(events, ["status:started", "wait:400", "status:finished"]);
  assert.equal(result.ok, true);
  assert.equal(result.durationMs, 2300);
});

test("NPC social speech propagates streaming errors before first audio without publishing started", async () => {
  const statuses = [];
  await assert.rejects(() => playNpcSocialVoiceCommand({
    command: { id: "conv-err", conversationId: "conv", turnIndex: 0, command: "SPEAK", speakerId: "npc-a", text: "Olá" },
    characters: [{ id: "npc-a", fullname: "Ana" }],
    speak: async () => ({
      ok: true,
      streaming: "native",
      playbackStarted: Promise.resolve(null),
      playbackFinished: Promise.resolve({ ok: false, error: "Kokoro offline" })
    }),
    publishStatus: (status) => statuses.push(status)
  }), /Kokoro offline/);
  assert.deepEqual(statuses, []);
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
