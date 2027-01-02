const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { decodePcmEvents, splitTtsSentences } = require("../sources/tts-stream");
const { speakElenaReply, streamElenaReply, getVoiceStreamingMode } = require("../sources/voice-engine");
const { audioIO } = require("../sources/audio-io");

test("native TTS emits the first chunk while generation is still open", async () => {
  let controller;
  const encoder = new TextEncoder();
  const stream = new ReadableStream({ start(value) { controller = value; } });
  const pcm = Buffer.alloc(4800, 0).toString("base64");
  const event = JSON.stringify({ type: "audio", pcm }) + "\n";
  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    assert.equal(JSON.parse(options.body).stream, true);
    controller.enqueue(encoder.encode(event.slice(0, 12)));
    controller.enqueue(encoder.encode(event.slice(12)));
    return new Response(stream, { headers: { "Content-Type": "application/x-ndjson", "X-TTS-Device": "cuda:0" } });
  };
  const audio = streamElenaReply({ ttsProvider: "kokoro", kokoroGpu: "cuda:0" }, "Olá. Tudo bem?",
    { communicationMode: "FACE_TO_FACE" }, () => {});
  try {
    const first = await audio.next();
    assert.equal(first.value.type, "audio");
    assert.equal(first.value.mode, "native");
    assert.match(first.value.ttsSource, /cuda:0/);
    controller.enqueue(encoder.encode('{"type":"done"}\n'));
    controller.close();
    const done = (await audio.next()).value;
    assert.equal(done.type, "done");
    assert.equal(done.firstAudioMs, first.value.firstAudioMs);
    assert.equal(done.durationSec, 0.1);
  } finally {
    await audio.return();
    global.fetch = originalFetch;
  }
});

test("native TTS rejects a connection closed without an end event", async () => {
  const response = new Response('{"type":"audio","pcm":"AAAAAA=="}\n',
    { headers: { "Content-Type": "application/x-ndjson" } });
  const stream = decodePcmEvents(response);
  assert.equal((await stream.next()).value.length, 4);
  await assert.rejects(stream.next(), /interrompido/);
});

test("streaming modes retain radio processing and split long local synthesis at text boundaries", () => {
  assert.equal(getVoiceStreamingMode({ ttsProvider: "chatterbox-turbo" }, { communicationMode: "FACE_TO_FACE" }), "segmented");
  assert.equal(getVoiceStreamingMode({ ttsProvider: "zonos3-mini" }, { communicationMode: "FACE_TO_FACE" }), "segmented");
  assert.equal(getVoiceStreamingMode({ ttsProvider: "zonos3-mini" }, { communicationMode: "RADIO" }), "buffered");
  assert.equal(getVoiceStreamingMode({ ttsProvider: "neutts-mini" }, { communicationMode: "RADIO" }), "buffered");
  assert.equal(getVoiceStreamingMode({ ttsProvider: "kokoro" }, { communicationMode: "FACE_TO_FACE" }), "native");
  const text = "As compras da cidade ficaram em R$ 3.489,90, " + "na próxima semana vamos verificar a despensa e separar tudo o que ainda falta para a viagem de volta. Tudo pronto?";
  const chunks = splitTtsSentences(text, "pt-br");
  assert.equal(chunks.join(" "), text);
  assert.ok(chunks[0].length <= 120);
  assert.ok(chunks[0].includes("3.489,90"));
});

test("the voice test schedules its first PCM chunk before the stream ends", async () => {
  const app = fs.readFileSync(path.join(__dirname, "../resources/public/app.js"), "utf8");
  const code = app.slice(app.indexOf("    let ttsSamplePlayback"), app.indexOf("    function selectTtsProvider"));
  const button = { textContent: "" };
  const status = { style: {} };
  const card = { querySelector: selector => ({
    "[data-tts-phrase]": { textContent: "Olá! Tudo bem?" }, "[data-tts-status]": status,
    "[data-tts-test-button]": button
  })[selector] };
  let controller;
  const encoder = new TextEncoder();
  let reportScheduled;
  const scheduled = new Promise(resolve => { reportScheduled = resolve; });
  class AudioContext {
    currentTime = 1;
    state = "suspended";
    async resume() { this.state = "running"; }
    async suspend() { this.state = "suspended"; }
    async close() { this.state = "closed"; }
    createBuffer(_, count, rate) { return { duration: count / rate, getChannelData: () => new Float32Array(count) }; }
    createBufferSource() { return { connect() {}, start() { reportScheduled(); } }; }
  }
  const context = vm.createContext({
    configLoaded: true, ttsTestInProgress: false, savedTtsProvider: "kokoro",
    getSelectedTtsShortName: () => "Kokoro", document: { querySelector: () => card, querySelectorAll: () => [button] },
    AudioContext, AbortController, TextDecoder, atob, performance,
    fetch: async () => new Response(new ReadableStream({ start(value) {
      controller = value;
      controller.enqueue(encoder.encode('{"type":"audio","pcm":"AAAAAA==","firstAudioMs":123,"mode":"native","ttsSource":"Kokoro"}\n'));
    } }), { headers: { "Content-Type": "application/x-ndjson" } })
  });
  vm.runInContext(code, context);
  const finished = vm.runInContext("testTtsSample(0)", context);
  await scheduled;
  assert.match(status.textContent, /TTFA no Bridge: 123 ms/);
  await vm.runInContext("testTtsSample(0)", context);
  assert.equal(button.textContent, "Retomar voz");
  controller.enqueue(encoder.encode('{"type":"done","firstAudioMs":123,"mode":"native","ttsSource":"Kokoro","generationMs":456,"durationSec":2}\n'));
  controller.close();
  await finished;
  assert.match(status.textContent, /geração: 0.46 s/);
});

test("speakElenaReply streaming exposes playbackStarted at first chunk and playbackFinished after drain", async () => {
  const originalPlayPcmStream = audioIO.playPcmStream;
  const originalFetch = global.fetch;
  const encoder = new TextEncoder();
  const pcm = Buffer.alloc(4800, 0).toString("base64");
  const event = JSON.stringify({ type: "audio", pcm }) + "\n";
  let releaseDrain;
  const drainGate = new Promise((resolve) => { releaseDrain = resolve; });

  global.fetch = async () => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(event));
      controller.enqueue(encoder.encode('{"type":"done"}\n'));
      controller.close();
    }
  }), { headers: { "Content-Type": "application/x-ndjson", "X-TTS-Device": "cpu" } });

  audioIO.playPcmStream = async (createStream, onFirstAudio) => {
    for await (const item of createStream(new AbortController().signal)) {
      if (item.type === "audio") onFirstAudio(item);
    }
    await drainGate;
  };

  try {
    const res = await speakElenaReply(
      { ttsProvider: "kokoro", kokoroUrl: "http://127.0.0.1:8880" },
      "Olá!",
      { communicationMode: "FACE_TO_FACE", selectedLanguage: "PT" },
      () => {},
      { kokoroVoice: "pf_dora" },
      { id: "npc_stream", fullname: "Ana", gender: "female", age: 28 },
      { streaming: true }
    );
    assert.equal(res.ok, true);
    assert.equal(res.streaming, "native");
    const startedAt = await res.playbackStarted;
    assert.ok(typeof startedAt === "number" && startedAt > 0);
    let settled = false;
    res.playbackFinished.then(() => { settled = true; });
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(settled, false);
    releaseDrain();
    const done = await res.playbackFinished;
    assert.equal(done.ok, true);
    assert.equal(done.durationSec, 0.1);
  } finally {
    audioIO.playPcmStream = originalPlayPcmStream;
    global.fetch = originalFetch;
  }
});
