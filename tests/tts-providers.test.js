const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  TTS_MODELS,
  TtsLanguageEnum,
  getTtsModelInfo,
  getAllTtsModels,
  getTtsPromptHint,
  isLanguageSupportedByModel,
  normalizeTtsLanguage
} = require("../sources/tts-models");
const { BaseTtsProvider } = require("../sources/providers/tts/base-tts");
const { speakElenaReply, cleanTextForSpeech } = require("../sources/voice-engine");
const { waitForHealth } = require("../sources/tts-servers");

const EXPECTED_TTS_IDS = ["kokoro", "chatterbox-turbo", "chatterbox-multilingual", "neutts-mini", "zonos3-mini", "sapi"];

test("ZONOS3-Mini uses its own port, language and voice preset", async () => {
  const originalFetch = global.fetch;
  let calls = 0;
  global.fetch = async (url, options) => {
    calls++;
    assert.equal(url, "http://127.0.0.1:8885/tts");
    const payload = JSON.parse(options.body);
    assert.equal(payload.lang, "pt-br");
    assert.equal(payload.voice, "Leonor");
    return new Response(Buffer.alloc(4800), { headers: { "X-TTS-Voice": "Leonor" } });
  };
  try {
    const result = await speakElenaReply({ ttsProvider: "zonos3-mini" },
      "Bom dia!", { communicationMode: "FACE_TO_FACE", selectedLanguage: "PT" }, () => {},
      { kokoroVoice: "Leonor" }, null, { browserPlayback: true });
    assert.equal(result.ok, true);
    assert.equal(calls, 1);
    assert.match(result.ttsSource, /ZONOS3-Mini:Leonor/);
  } finally {
    global.fetch = originalFetch;
  }
});

test("ZONOS3-Mini fails explicitly when its own endpoint is unavailable", async () => {
  const originalFetch = global.fetch;
  let calls = 0;
  global.fetch = async () => {
    calls++;
    return new Response('{"error":"zonos indisponível"}', { status: 503 });
  };
  try {
    const result = await speakElenaReply({ ttsProvider: "zonos3-mini", geminiKey: "test-key" },
      "Bom dia!", { communicationMode: "FACE_TO_FACE" }, () => {});
    assert.equal(result.ok, false);
    assert.equal(result.reason, "zonos3-mini_error");
    assert.match(result.error, /zonos indisponível/);
    assert.equal(calls, 1);
  } finally {
    global.fetch = originalFetch;
  }
});

test("Chatterbox Multilingual uses its own port, language and voice preset", async () => {
  const originalFetch = global.fetch;
  let calls = 0;
  global.fetch = async (url, options) => {
    calls++;
    assert.equal(url, "http://127.0.0.1:8884/tts");
    const payload = JSON.parse(options.body);
    assert.equal(payload.lang, "pt-br");
    assert.equal(payload.voice, "pf_dora");
    return new Response(Buffer.alloc(4800), { headers: { "X-TTS-Voice": "pf_dora-kokoro" } });
  };
  try {
    const result = await speakElenaReply({ ttsProvider: "chatterbox-multilingual" },
      "Bom dia!", { communicationMode: "FACE_TO_FACE", selectedLanguage: "PT" }, () => {},
      { kokoroVoice: "pf_dora" }, null, { browserPlayback: true });
    assert.equal(result.ok, true);
    assert.equal(calls, 1);
    assert.match(result.ttsSource, /Multilingual 500M:pf_dora-kokoro/);
  } finally {
    global.fetch = originalFetch;
  }
});

test("Chatterbox Multilingual fails explicitly when its own endpoint is unavailable", async () => {
  const originalFetch = global.fetch;
  let calls = 0;
  global.fetch = async () => {
    calls++;
    return new Response('{"error":"modelo indisponível"}', { status: 503 });
  };
  try {
    const result = await speakElenaReply({ ttsProvider: "chatterbox-multilingual", geminiKey: "test-key" },
      "Bom dia!", { communicationMode: "FACE_TO_FACE" }, () => {});
    assert.equal(result.ok, false);
    assert.equal(result.reason, "chatterbox-multilingual_error");
    assert.match(result.error, /modelo indisponível/);
    assert.equal(calls, 1);
  } finally {
    global.fetch = originalFetch;
  }
});

function withMockFetch(mockImpl, fn) {
  const originalFetch = global.fetch;
  global.fetch = mockImpl;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      global.fetch = originalFetch;
    });
}

test("TTS registry exposes all expected engines and excludes retired ones", () => {
  const all = getAllTtsModels();
  const ids = all.map((m) => m.id).sort();
  assert.deepEqual(ids, [...EXPECTED_TTS_IDS].sort());
  assert.equal(TTS_MODELS["qwen3-tts"], undefined);
  assert.equal(TTS_MODELS.gemini, undefined);
  for (const id of EXPECTED_TTS_IDS) {
    assert.ok(TTS_MODELS[id], `missing TTS model ${id}`);
    assert.equal(getTtsModelInfo(id).id, id);
  }
});

test("Every TTS model satisfies BaseTtsProvider and AGENTS.md §5.1 contract", () => {
  const validCodes = new Set(Object.values(TtsLanguageEnum).map((entry) => entry.code));
  for (const model of getAllTtsModels()) {
    assert.ok(model instanceof BaseTtsProvider, `${model.id} must extend BaseTtsProvider`);
    assert.equal(typeof model.id, "string");
    assert.equal(typeof model.label, "string");
    assert.ok(model.label.length > 0);
    assert.match(model.label, / - Local$/);
    assert.doesNotMatch(model.label, /[()]/);
    assert.equal(typeof model.description, "string");
    assert.equal(typeof model.defaultUrl, "string");
    assert.equal(typeof model.supportsGpu, "boolean");
    assert.equal(typeof model.autoSetup, "boolean");
    assert.ok(Array.isArray(model.languages) && model.languages.length > 0, `${model.id} must declare languages`);
    for (const langCode of model.languages) {
      assert.ok(validCodes.has(langCode), `${model.id} language ${langCode} must come from TtsLanguageEnum`);
    }
    const voices = model.getSupportedVoices();
    assert.ok(Array.isArray(voices) && voices.length > 0, `${model.id} must expose supported voices`);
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

test("TtsLanguageEnum blocks incompatible models and allows compatible ones", () => {
  assert.equal(normalizeTtsLanguage("pt"), TtsLanguageEnum.PT_BR.code);
  assert.equal(isLanguageSupportedByModel(getTtsModelInfo("chatterbox-turbo"), TtsLanguageEnum.PT_BR.code), false);
  assert.equal(isLanguageSupportedByModel(getTtsModelInfo("chatterbox-turbo"), TtsLanguageEnum.EN_US.code), true);
  assert.equal(isLanguageSupportedByModel(getTtsModelInfo("neutts-mini"), TtsLanguageEnum.PT_BR.code), true);
  assert.equal(isLanguageSupportedByModel(getTtsModelInfo("zonos3-mini"), TtsLanguageEnum.PT_BR.code), true);
});

test("ZONOS3-Mini ignores legacy Kokoro voice IDs and uses its own native default voice", async () => {
  const originalFetch = global.fetch;
  let capturedPayload = null;
  global.fetch = async (_url, options) => {
    capturedPayload = JSON.parse(options.body);
    return new Response(Buffer.alloc(4800), { headers: { "X-TTS-Voice": capturedPayload.voice } });
  };
  try {
    const result = await speakElenaReply(
      { ttsProvider: "zonos3-mini", ttsLanguage: "pt-br" },
      "Olá sobrevivente!",
      { communicationMode: "FACE_TO_FACE" },
      () => {},
      { kokoroVoice: "pf_dora" },
      { id: "gen_1", fullname: "Ana", gender: "female", kokoroVoice: "pf_dora" },
      { browserPlayback: true }
    );
    assert.equal(result.ok, true);
    assert.equal(capturedPayload.voice, "Leonor");
    assert.equal(capturedPayload.lang, "pt-br");
    assert.match(result.ttsSource, /ZONOS3-Mini:Leonor/);
  } finally {
    global.fetch = originalFetch;
  }
});

test("getTtsPromptHint returns engine-specific instructions", () => {
  assert.match(getTtsPromptHint("chatterbox-turbo"), /\[laugh\]/);
  assert.match(getTtsPromptHint("kokoro"), /\[pausa\]/);
  assert.match(getTtsPromptHint("neutts-mini"), /NeuTTS Mini/i);
  assert.match(getTtsPromptHint("zonos3-mini"), /ZONOS3-Mini/i);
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

test("TTS UI exposes preferred language selector, locked incompatible models, and test voice dropdown", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "resources", "public", "index.html"), "utf8");
  const app = fs.readFileSync(path.join(__dirname, "..", "resources", "public", "app.js"), "utf8");

  assert.match(html, /id="tabBtnTtsTest"[^>]*>Test TTS<\/button>/);
  assert.ok(
    html.indexOf('id="ttsLanguageSelect"') < html.indexOf('class="settings-grid"'),
    "preferred language dropdown must be placed above the settings cards"
  );
  assert.match(html, /id="ttsTestVoiceSelect"/);
  assert.equal((html.match(/data-tts-sample="[0-2]"/g) || []).length, 3);
  assert.match(html, /Olá! Hoje é dia 15 de outubro de 2026/);
  assert.match(html, /A aranha arranha a rã/);
  assert.match(html, /Nossa, você não vai acreditar no que aconteceu hoje cedo/);
  assert.match(app, /opt\.disabled = !compatible/);
  assert.match(app, /loadTtsTestVoices/);
  assert.match(app, /fetch\('\/api\/test-voice'/);
  assert.match(app, /getSelectedTtsShortName\(savedTtsProvider\)/);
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

test("auto TTS uses Kokoro without calling Gemini TTS even when geminiKey is configured", async () => {
  const calledUrls = [];
  await withMockFetch(
    async (url) => {
      calledUrls.push(String(url));
      return new Response(Buffer.alloc(4800));
    },
    async () => {
      const res = await speakElenaReply(
        {
          ttsProvider: "auto",
          kokoroUrl: "http://127.0.0.1:8880",
          geminiKey: "should-not-be-used-for-tts"
        },
        "Teste modo auto",
        { communicationMode: "FACE_TO_FACE", selectedLanguage: "PT" },
        () => {},
        { kokoroVoice: "pf_dora" },
        { id: "custom_test", fullname: "pf_dora", gender: "female", age: 30 },
        { browserPlayback: true }
      );
      assert.equal(res.ok, true);
      assert.match(res.ttsSource, /Kokoro:pf_dora/);
      assert.deepEqual(calledUrls, ["http://127.0.0.1:8880/tts"]);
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

test("zero-shot voice cloning flag, persistence store, uniqueness check, and Test TTS UI controls work cleanly", () => {
  const os = require("node:os");
  const { saveCustomZeroShotVoice, VoiceStoreError } = require("../sources/tts-voices-store");

  assert.equal(getTtsModelInfo("chatterbox-turbo").supportsZeroShotCloning, true);
  assert.equal(getTtsModelInfo("chatterbox-multilingual").supportsZeroShotCloning, true);
  assert.equal(getTtsModelInfo("zonos3-mini").supportsZeroShotCloning, true);
  assert.equal(getTtsModelInfo("kokoro").supportsZeroShotCloning, false);
  assert.equal(getTtsModelInfo("neutts-mini").supportsZeroShotCloning, false);
  assert.equal(getTtsModelInfo("sapi").supportsZeroShotCloning, false);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ls-voice-clone-"));
  try {
    const validWav = Buffer.alloc(44 + 4800, 0);
    validWav.write("RIFF", 0);
    validWav.writeUInt32LE(36 + 4800, 4);
    validWav.write("WAVEfmt ", 8);

    const saved = saveCustomZeroShotVoice({
      name: "Minha Voz Teste",
      wavBuffer: validWav,
      targetDir: tmpDir,
      dirs: [tmpDir],
      builtinVoices: ["Leonor", "pf_dora"]
    });
    assert.equal(saved.id, "Minha_Voz_Teste");
    assert.equal(saved.file, "Minha_Voz_Teste.wav");
    assert.ok(fs.existsSync(path.join(tmpDir, "Minha_Voz_Teste.wav")));

    assert.throws(
      () => saveCustomZeroShotVoice({
        name: "minha_voz_teste",
        wavBuffer: validWav,
        targetDir: tmpDir,
        dirs: [tmpDir],
        builtinVoices: ["Leonor", "pf_dora"]
      }),
      (err) => err instanceof VoiceStoreError && err.statusCode === 409
    );

    assert.throws(
      () => saveCustomZeroShotVoice({
        name: "Leonor",
        wavBuffer: validWav,
        targetDir: tmpDir,
        dirs: [tmpDir],
        builtinVoices: ["Leonor", "pf_dora"]
      }),
      (err) => err instanceof VoiceStoreError && err.statusCode === 409
    );

    assert.throws(
      () => saveCustomZeroShotVoice({
        name: "voz_invalida",
        wavBuffer: Buffer.from("not-a-wav-buffer-at-all"),
        targetDir: tmpDir,
        dirs: [tmpDir],
        builtinVoices: []
      }),
      (err) => err instanceof VoiceStoreError && err.statusCode === 400
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const html = fs.readFileSync(path.join(__dirname, "..", "resources", "public", "index.html"), "utf8");
  const app = fs.readFileSync(path.join(__dirname, "..", "resources", "public", "app.js"), "utf8");
  assert.match(html, /id="ttsZeroShotPanel"/);
  assert.match(html, /id="ttsCloneVoiceName"/);
  assert.match(html, /id="ttsCloneVoiceFile"/);
  assert.match(html, /id="ttsCloneSaveBtn"/);
  assert.match(html, /id="ttsCloneProgressFill"/);
  assert.match(app, /\/api\/voices\/clone/);
  assert.match(app, /loadTtsTestVoices\(createdId\)/);
  assert.match(app, /m\.supportsZeroShotCloning \? `\$\{m\.label\} · Zero-Shot` : m\.label/);
});
