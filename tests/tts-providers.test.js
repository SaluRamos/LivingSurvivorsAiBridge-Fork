const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  TTS_MODELS,
  getTtsModelInfo,
  getAllTtsModels,
  getTtsPromptHint
} = require("../sources/tts-models");
const { speakElenaReply, cleanTextForSpeech } = require("../sources/voice-engine");
const { waitForHealth } = require("../sources/tts-servers");

const EXPECTED_TTS_IDS = ["kokoro", "chatterbox-turbo", "qwen3-tts", "neutts-mini", "gemini", "sapi"];

function withMockFetch(mockImpl, fn) {
  const originalFetch = global.fetch;
  global.fetch = mockImpl;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      global.fetch = originalFetch;
    });
}

test("TTS registry exposes all expected engines", () => {
  const all = getAllTtsModels();
  const ids = all.map((m) => m.id).sort();
  assert.deepEqual(ids, [...EXPECTED_TTS_IDS].sort());
  for (const id of EXPECTED_TTS_IDS) {
    assert.ok(TTS_MODELS[id], `missing TTS model ${id}`);
    assert.equal(getTtsModelInfo(id).id, id);
  }
});

test("Every TTS model satisfies the AGENTS.md §5.1 contract", () => {
  for (const model of getAllTtsModels()) {
    assert.equal(typeof model.id, "string");
    assert.equal(typeof model.label, "string");
    assert.ok(model.label.length > 0);
    assert.equal(typeof model.description, "string");
    assert.equal(typeof model.defaultUrl, "string");
    assert.equal(typeof model.supportsGpu, "boolean");
    assert.equal(typeof model.autoSetup, "boolean");
    assert.ok(Array.isArray(model.languages) && model.languages.length > 0, `${model.id} must declare languages`);
    assert.ok(Array.isArray(model.tags), `${model.id} must declare tags array`);
    assert.equal(typeof model.llmTagInstructions, "string");
    assert.ok(model.llmTagInstructions.trim().length > 0, `${model.id} must declare llmTagInstructions`);

    if (!model.defaultUrl) {
      assert.ok(Array.isArray(model.voices) && model.voices.length > 0, `${model.id} must declare static voices`);
    }
    if (model.supportsGpu) {
      assert.equal(typeof model.configGpuKey, "string");
      assert.ok(model.configGpuKey.length > 0);
    }
  }
});

test("getTtsPromptHint returns engine-specific instructions", () => {
  assert.match(getTtsPromptHint("chatterbox-turbo"), /\[laugh\]/);
  assert.match(getTtsPromptHint("kokoro"), /\[pausa\]/);
  assert.match(getTtsPromptHint("qwen3-tts"), /Qwen3-TTS/i);
  assert.match(getTtsPromptHint("neutts-mini"), /NeuTTS Mini/i);
  assert.match(getTtsPromptHint("gemini"), /Gemini/i);
  assert.match(getTtsPromptHint("sapi"), /SAPI/i);
});

test("cleanTextForSpeech strips bracket/asterisk markers and expands frequencies", () => {
  const cleaned = cleanTextForSpeech("*suspiro* [laugh] Alô na 102.2 MHz!", { selectedLanguage: "PT" });
  assert.ok(!cleaned.includes("*suspiro*"));
  assert.ok(!cleaned.includes("[laugh]"));
  assert.match(cleaned, /cento e dois ponto dois megahertz/i);
});

test("voice-engine.js does not reintroduce ttsPcmCache", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "sources", "voice-engine.js"), "utf8");
  assert.ok(!src.includes("ttsPcmCache"), "ttsPcmCache must remain removed");
});

test("chatterbox-turbo strict mode returns error without falling back", async () => {
  const calledUrls = [];
  await withMockFetch(
    async (url) => {
      calledUrls.push(String(url));
      throw new Error("connection refused");
    },
    async () => {
      const res = await speakElenaReply(
        {
          ttsProvider: "chatterbox-turbo",
          chatterboxUrl: "http://127.0.0.1:8881",
          kokoroUrl: "http://127.0.0.1:8880",
          geminiKey: "should-not-be-used"
        },
        "Teste estrito",
        { communicationMode: "FACE_TO_FACE", selectedLanguage: "PT" },
        () => {},
        { kokoroVoice: "pf_dora" },
        { id: "custom_test", fullname: "pf_dora", gender: "female", age: 30 }
      );
      assert.equal(res.ok, false);
      assert.equal(res.reason, "chatterbox_error");
      assert.deepEqual(calledUrls, ["http://127.0.0.1:8881/tts"]);
    }
  );
});

test("qwen3-tts strict mode returns error without falling back", async () => {
  const calledUrls = [];
  await withMockFetch(
    async (url) => {
      calledUrls.push(String(url));
      throw new Error("connection refused");
    },
    async () => {
      const res = await speakElenaReply(
        {
          ttsProvider: "qwen3-tts",
          qwen3Url: "http://127.0.0.1:8882",
          kokoroUrl: "http://127.0.0.1:8880",
          geminiKey: "should-not-be-used"
        },
        "Teste estrito qwen3",
        { communicationMode: "FACE_TO_FACE", selectedLanguage: "PT" },
        () => {},
        { kokoroVoice: "pf_dora" },
        { id: "custom_test", fullname: "pf_dora", gender: "female", age: 30 }
      );
      assert.equal(res.ok, false);
      assert.equal(res.reason, "qwen3_error");
      assert.deepEqual(calledUrls, ["http://127.0.0.1:8882/tts"]);
    }
  );
});

test("neutts-mini strict mode returns error without falling back", async () => {
  const calledUrls = [];
  await withMockFetch(
    async (url) => {
      calledUrls.push(String(url));
      throw new Error("connection refused");
    },
    async () => {
      const res = await speakElenaReply(
        {
          ttsProvider: "neutts-mini",
          neuttsMiniUrl: "http://127.0.0.1:8883",
          kokoroUrl: "http://127.0.0.1:8880",
          geminiKey: "should-not-be-used"
        },
        "Teste estrito neutts mini",
        { communicationMode: "FACE_TO_FACE", selectedLanguage: "PT" },
        () => {},
        { kokoroVoice: "beatriz" },
        { id: "custom_test", fullname: "beatriz", gender: "female", age: 30 }
      );
      assert.equal(res.ok, false);
      assert.equal(res.reason, "neutts_mini_error");
      assert.deepEqual(calledUrls, ["http://127.0.0.1:8883/tts"]);
    }
  );
});

test("waitForHealth aborts immediately when spawned child process exits prematurely", async () => {
  await withMockFetch(
    async () => {
      throw new Error("connection refused");
    },
    async () => {
      const t0 = Date.now();
      const ok = await waitForHealth("http://127.0.0.1:18883", "NeuTTS Mini 1 (Mock)", 30000, () => false);
      const elapsed = Date.now() - t0;
      assert.equal(ok, false);
      assert.ok(elapsed < 1500, `Expected immediate abort (<1500ms), got ${elapsed}ms`);
    }
  );
});
