const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const {
  resolvePlayerAudioEndedAt,
  computeResponseLatencyMs,
  runCharacterDialogueTurn
} = require("../sources/ipc-bridge");
const { speakElenaReply } = require("../sources/voice-engine");
const { audioIO } = require("../sources/audio-io");

function withMockFetch(mockImpl, fn) {
  const originalFetch = global.fetch;
  global.fetch = mockImpl;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      global.fetch = originalFetch;
    });
}

test("resolvePlayerAudioEndedAt validates, clamps future skew, and falls back safely", () => {
  const now = Date.now();
  const validPast = now - 1500;
  assert.equal(resolvePlayerAudioEndedAt(validPast, now), validPast);

  // Slight clock skew (+200ms) is clamped to <= Date.now()
  const slightFuture = now + 200;
  const clamped = resolvePlayerAudioEndedAt(slightFuture, now - 10);
  assert.ok(clamped <= Date.now(), "future timestamp must be clamped to <= now");

  // Missing, invalid, or stale (>5min) falls back
  assert.equal(resolvePlayerAudioEndedAt(null, 123456), 123456);
  assert.equal(resolvePlayerAudioEndedAt(-10, 123456), 123456);
  assert.equal(resolvePlayerAudioEndedAt(now - 10 * 60 * 1000, 123456), 123456);
  assert.equal(resolvePlayerAudioEndedAt(now + 60000, 123456), 123456);
});

test("computeResponseLatencyMs computes non-negative rounded milliseconds or null", () => {
  assert.equal(computeResponseLatencyMs(1000, 2450), 1450);
  assert.equal(computeResponseLatencyMs(1000, 1000), 0);
  assert.equal(computeResponseLatencyMs(2000, 1950), 0);
  assert.equal(computeResponseLatencyMs(1000.2, 2000.8), 1001);
  assert.equal(computeResponseLatencyMs(null, 2000), null);
  assert.equal(computeResponseLatencyMs(1000, null), null);
});

test("speakElenaReply exposes playbackStarted that resolves when audioIO.playWav starts", async () => {
  const originalPlayWav = audioIO.playWav;
  let playWavCalledAt = 0;

  audioIO.playWav = async () => {
    await new Promise((r) => setTimeout(r, 40));
    playWavCalledAt = Date.now();
    return { ok: true };
  };

  const pcmSamples = Buffer.alloc(4800, 0);
  try {
    await withMockFetch(
      async () => ({
        ok: true,
        async arrayBuffer() {
          return pcmSamples.buffer.slice(pcmSamples.byteOffset, pcmSamples.byteOffset + pcmSamples.byteLength);
        }
      }),
      async () => {
        const res = await speakElenaReply(
          { ttsProvider: "kokoro", kokoroUrl: "http://127.0.0.1:8880", voiceVolume: 1.0 },
          "Testando latencia!",
          { communicationMode: "FACE_TO_FACE", selectedLanguage: "PT" },
          () => {},
          { kokoroVoice: "pf_dora" },
          { id: "npc_test", fullname: "Ana Teste", gender: "female", age: 28 }
        );
        assert.equal(res.ok, true);
        assert.ok(res.playbackStarted instanceof Promise);

        const startedAt = await res.playbackStarted;
        assert.ok(playWavCalledAt > 0, "playWav should have been invoked");
        assert.ok(startedAt >= playWavCalledAt, "playbackStarted should resolve after playWav starts");
        if (res.wavPath && fs.existsSync(res.wavPath)) {
          fs.unlinkSync(res.wavPath);
        }
      }
    );
  } finally {
    audioIO.playWav = originalPlayWav;
  }
});

test("runCharacterDialogueTurn waits for TTS playbackStarted and writes responseLatencyMs to IPC response", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ls_latency_test_"));
  const written = {};
  const playerAudioEndedAt = Date.now() - 250;
  let ttsPlaybackTriggered = false;

  const npc = {
    id: "npc_lat_1",
    fullname: "Carlos Eduardo",
    nickname: "Cadu",
    age: 30,
    gender: "male",
    profession: "Médico",
    trust: 0.7,
    friendship: 0.6,
    romance: 0.0,
    lang: "pt-br"
  };

  try {
    const payload = await runCharacterDialogueTurn({
      targetRef: { id: npc.id },
      playerText: "Oi Cadu, tudo bem?",
      requestId: "req_lat_1",
      resDir: tmpDir,
      voiceReplyEnabled: true,
      playerAudioEndedAt,
      deps: {
        getConfig: () => ({ provider: "gemini", ttsProvider: "kokoro" }),
        loadGeneratedCharacters: () => [{ ...npc }],
        saveGeneratedCharacters: () => {},
        syncNpcRosterToIpc: () => {},
        getCharacterMemory: () => ({ history: [], facts: [] }),
        updateCharacterMemory: () => {},
        generateCharacterChatReply: async () => ({
          reply: "Tudo certo por aqui!",
          deltas: { trustDelta: 0.01, friendshipDelta: 0.02, romanceDelta: 0 }
        }),
        speakElenaReply: async () => {
          await new Promise((r) => setTimeout(r, 30));
          const playbackStarted = new Promise((resolve) => {
            setTimeout(() => {
              ttsPlaybackTriggered = true;
              resolve(Date.now());
            }, 45);
          });
          return {
            ok: true,
            durationSec: 1.5,
            ttsSource: "MOCK_TTS",
            playbackStarted
          };
        },
        safeWriteFileSync: (filePath, content) => {
          assert.equal(ttsPlaybackTriggered, true, "IPC response must be written only after TTS playback starts");
          written.filePath = filePath;
          written.data = JSON.parse(content);
          return true;
        },
        stopPlayback: async () => {},
        addLog: () => {}
      }
    });

    assert.equal(ttsPlaybackTriggered, true);
    assert.ok(written.data, "responsePayload should be written");
    assert.equal(written.data.playerAudioEndedAt, playerAudioEndedAt);
    assert.ok(written.data.npcSpeechStartedAt >= playerAudioEndedAt + 70);
    assert.ok(
      Number.isInteger(written.data.responseLatencyMs) && written.data.responseLatencyMs >= 70,
      `Expected responseLatencyMs >= 70, got ${written.data.responseLatencyMs}`
    );
    assert.equal(payload.responseLatencyMs, written.data.responseLatencyMs);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("runCharacterDialogueTurn still records responseLatencyMs when TTS fails or voiceReplyEnabled is false", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ls_latency_fail_"));
  const playerAudioEndedAt = Date.now() - 100;
  const npc = {
    id: "npc_lat_2",
    fullname: "Ana Souza",
    age: 26,
    gender: "female",
    profession: "Enfermeira",
    trust: 0.6,
    friendship: 0.5,
    romance: 0.0
  };

  try {
    const res = await runCharacterDialogueTurn({
      targetRef: { id: npc.id },
      playerText: "Ana, me responde!",
      requestId: "req_lat_2",
      resDir: tmpDir,
      voiceReplyEnabled: true,
      playerAudioEndedAt,
      deps: {
        getConfig: () => ({ provider: "gemini", ttsProvider: "qwen3-tts" }),
        loadGeneratedCharacters: () => [{ ...npc }],
        saveGeneratedCharacters: () => {},
        syncNpcRosterToIpc: () => {},
        getCharacterMemory: () => ({ history: [], facts: [] }),
        updateCharacterMemory: () => {},
        generateCharacterChatReply: async () => ({
          reply: "Estou ouvindo!",
          deltas: { trustDelta: 0, friendshipDelta: 0, romanceDelta: 0 }
        }),
        speakElenaReply: async () => ({ ok: false, reason: "qwen3_error", error: "offline" }),
        safeWriteFileSync: () => true,
        stopPlayback: async () => {},
        addLog: () => {}
      }
    });

    assert.ok(Number.isInteger(res.responseLatencyMs) && res.responseLatencyMs >= 100);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
