const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { speakElenaReply } = require("../sources/voice-engine");
const { audioIO } = require("../sources/audio-io");

test("browser TTS returns WAV and generation time without server playback", async () => {
  const originalFetch = global.fetch;
  const originalPlay = audioIO.playWav;
  let played = false;
  audioIO.playWav = async () => { played = true; };
  global.fetch = async () => {
    await new Promise(resolve => setTimeout(resolve, 35));
    return { ok: true, arrayBuffer: async () => new ArrayBuffer(48000) };
  };
  try {
    const result = await speakElenaReply(
      { ttsProvider: "kokoro", kokoroUrl: "http://localhost:8880" },
      "Teste de voz.", { communicationMode: "FACE_TO_FACE", selectedLanguage: "PT" },
      () => {}, {}, null, { browserPlayback: true }
    );
    assert.equal(result.ok, true);
    assert.ok(result.generationMs >= 30);
    assert.ok(result.durationSec > 0);
    assert.equal(Buffer.from(result.audioBase64, "base64").toString("ascii", 0, 4), "RIFF");
    assert.equal(played, false);
    assert.equal(result.wavPath, undefined);
  } finally {
    global.fetch = originalFetch;
    audioIO.playWav = originalPlay;
  }
});

test("TTS sample toggles pause and resume without generating again", async () => {
  const app = fs.readFileSync(path.join(__dirname, "../resources/public/app.js"), "utf8");
  const source = app.slice(app.indexOf("    let ttsSamplePlayback"), app.indexOf("    function selectTtsProvider"));
  const button = { textContent: "" };
  const status = { style: {} };
  const phrase = { textContent: "Olá" };
  const card = { querySelector: selector => ({
    "[data-tts-phrase]": phrase, "[data-tts-status]": status, "[data-tts-test-button]": button
  })[selector] };
  let requests = 0;
  class FakeAudio {
    constructor() { this.paused = true; this.events = {}; this.ended = false; }
    addEventListener(name, fn) { this.events[name] = fn; }
    async play() { this.paused = false; this.events.play?.(); }
    pause() { this.paused = true; this.events.pause?.(); }
    removeAttribute() {}
    load() {}
  }
  const context = vm.createContext({
    configLoaded: true, ttsTestInProgress: false, savedTtsProvider: "kokoro",
    getSelectedTtsShortName: () => "Kokoro", Audio: FakeAudio,
    document: { querySelector: () => card, querySelectorAll: () => [button] },
    fetch: async () => {
      requests++;
      return { ok: true, json: async () => ({
        success: true, voice: { generationMs: 1250, durationSec: 4, audioBase64: "UklGRg==" }
      }) };
    }
  });
  vm.runInContext(source, context);
  await vm.runInContext("testTtsSample(0)", context);
  assert.equal(button.textContent, "Pausar voz");
  assert.match(status.textContent, /geração: 1\.25 s/);
  assert.match(status.textContent, /áudio: 4\.0 s/);
  await vm.runInContext("testTtsSample(0)", context);
  assert.equal(button.textContent, "Retomar voz");
  await vm.runInContext("testTtsSample(0)", context);
  assert.equal(button.textContent, "Pausar voz");
  assert.equal(requests, 1);
});

test("resetTtsSample stops current audio, clears status, and uses newly configured voice on next Falar", async () => {
  const app = fs.readFileSync(path.join(__dirname, "../resources/public/app.js"), "utf8");
  const source = app.slice(app.indexOf("    let ttsSamplePlayback"), app.indexOf("    function selectTtsProvider"));
  const button = { textContent: "Falar" };
  const status = { textContent: "", style: {} };
  const phrase = { textContent: "Olá" };
  const voiceSelect = { value: "pf_dora" };
  const card = { querySelector: selector => ({
    "[data-tts-phrase]": phrase, "[data-tts-status]": status, "[data-tts-test-button]": button
  })[selector] };
  const sentPayloads = [];
  class FakeAudio {
    constructor() { this.paused = true; this.events = {}; this.ended = false; }
    addEventListener(name, fn) { this.events[name] = fn; }
    async play() { this.paused = false; this.events.play?.(); }
    pause() { this.paused = true; this.events.pause?.(); }
    removeAttribute() {}
    load() {}
  }
  const context = vm.createContext({
    configLoaded: true, ttsTestInProgress: false, savedTtsProvider: "kokoro", savedTtsLanguage: "pt-br",
    getSelectedTtsShortName: (id) => id, Audio: FakeAudio,
    document: {
      querySelector: () => card,
      querySelectorAll: () => [button],
      getElementById: (id) => (id === "ttsTestVoiceSelect" ? voiceSelect : null)
    },
    fetch: async (_url, opts) => {
      sentPayloads.push(JSON.parse(opts.body));
      return { ok: true, json: async () => ({
        success: true, voice: { generationMs: 500, durationSec: 2, audioBase64: "UklGRg==" }
      }) };
    }
  });
  vm.runInContext(source, context);
  await vm.runInContext("testTtsSample(0)", context);
  await vm.runInContext("testTtsSample(0)", context);
  assert.equal(button.textContent, "Retomar voz");

  vm.runInContext("resetTtsSample(0)", context);
  assert.equal(button.textContent, "Falar");
  assert.equal(status.textContent, "");

  context.savedTtsProvider = "zonos3-mini";
  voiceSelect.value = "Leonor";
  await vm.runInContext("testTtsSample(0)", context);
  assert.equal(sentPayloads.length, 2);
  assert.equal(sentPayloads[0].voice, "pf_dora");
  assert.equal(sentPayloads[1].voice, "Leonor");
});
