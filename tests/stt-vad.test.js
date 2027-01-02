const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { transcribeWavBuffer, cleanTranscript } = require("../sources/stt-engine");
const { parseLocalWhisperTarget } = require("../sources/stt-server");
const sttLive = require("../resources/public/stt-live");

function withMockFetch(mockImpl, fn) {
  const originalFetch = global.fetch;
  global.fetch = mockImpl;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      global.fetch = originalFetch;
    });
}

test("cleanTranscript strips quotes, fences, think blocks and noise markers", () => {
  assert.equal(cleanTranscript('<think>abc</think>"Olá, tudo bem?"'), "Olá, tudo bem?");
  assert.equal(cleanTranscript("[silêncio]"), "");
  assert.equal(cleanTranscript("..."), "");
});

test("transcribeWavBuffer explains local and cloud options when no STT source works", async () => {
  const dummyWav = Buffer.alloc(3200, 1);
  await assert.rejects(
    () => transcribeWavBuffer({ sttProvider: "gemini", geminiKey: "", groqKey: "", openaiKey: "" }, dummyWav),
    /Gemini STT foi selecionado, mas a chave Gemini não está configurada/i
  );
});

test("selected local STT does not fall back to cloud when local service is unavailable", async () => {
  const dummyWav = Buffer.alloc(3200, 1);
  let calls = 0;
  await withMockFetch(
    async () => {
      calls += 1;
      throw new Error("connection refused");
    },
    async () => {
      await assert.rejects(
        () => transcribeWavBuffer({
          sttProvider: "local",
          sttLocalUrl: "http://127.0.0.1:8000/v1/audio/transcriptions",
          geminiKey: "AIzaTestKeyForUnitTest0000000000000",
          groqKey: "gsk_test_key_that_is_long_enough",
          openaiKey: "sk-test_key_that_is_long_enough"
        }, dummyWav),
        /Servidor STT local indisponível/i
      );
      assert.equal(calls, 1);
    }
  );
});

test("transcribeWavBuffer supports a local OpenAI-compatible Whisper endpoint", async () => {
  const dummyWav = Buffer.alloc(3200, 1);
  await withMockFetch(
    async (url, options) => {
      assert.equal(String(url), "http://127.0.0.1:8000/v1/audio/transcriptions");
      assert.equal(options.method, "POST");
      assert.match(options.body.get("file").name, /speech\.wav/);
      return { ok: true, async json() { return { text: "Fala transcrita localmente." }; } };
    },
    async () => {
      const result = await transcribeWavBuffer(
        { sttProvider: "local", sttLocalUrl: "http://127.0.0.1:8000/v1/audio/transcriptions" },
        dummyWav
      );
      assert.equal(result.provider, "local-whisper");
      assert.equal(result.transcript, "Fala transcrita localmente.");
    }
  );
});

test("transcribeWavBuffer uses Gemini STT when geminiKey is configured alongside LM Studio", async () => {
  const dummyWav = Buffer.alloc(3200, 1);
  await withMockFetch(
    async (url) => {
      assert.match(String(url), /generativelanguage\.googleapis\.com/);
      return {
        ok: true,
        async json() {
          return {
            candidates: [
              {
                content: {
                  parts: [{ text: "Oi Helena, você está bem?" }]
                }
              }
            ]
          };
        }
      };
    },
    async () => {
      const res = await transcribeWavBuffer(
        { sttProvider: "gemini", geminiKey: "AIzaTestKeyForUnitTest0000000000000" },
        dummyWav
      );
      assert.equal(res.ok, true);
      assert.equal(res.provider, "gemini-stt");
      assert.equal(res.transcript, "Oi Helena, você está bem?");
    }
  );
});

test("transcribeWavBuffer sends Cohere Transcribe 2 Nano audio to the local server without API credentials", async () => {
  const dummyWav = Buffer.alloc(3200, 1);
  await withMockFetch(
    async (url, options) => {
      assert.equal(String(url), "http://127.0.0.1:8001/v1/audio/transcriptions");
      assert.equal(options.method, "POST");
      assert.equal(options.headers, undefined);
      assert.deepEqual(Array.from(options.body.keys()), ["model", "language", "file"]);
      assert.equal(options.body.get("model"), "cohere-transcribe-2.0-nano");
      assert.equal(options.body.get("language"), "pt");
      assert.match(options.body.get("file").name, /speech\.wav/);
      return { ok: true, async json() { return { text: "Olá, sobrevivente." }; } };
    },
    async () => {
      const result = await transcribeWavBuffer(
        { sttProvider: "cohere" },
        dummyWav
      );
      assert.equal(result.provider, "cohere-transcribe-2.0-nano-local");
      assert.equal(result.transcript, "Olá, sobrevivente.");
    }
  );
});

test("selected local Cohere STT reports local-server failures without trying another provider", async () => {
  const dummyWav = Buffer.alloc(3200, 1);
  let calls = 0;
  await withMockFetch(async () => {
    calls += 1;
    return { ok: false, status: 429, async text() { return "rate limited"; } };
  }, async () => {
    await assert.rejects(
      () => transcribeWavBuffer({
        sttProvider: "cohere",
        groqKey: "gsk_test_key_that_is_long_enough"
      }, dummyWav),
      /Cohere STT local \(429\): rate limited/
    );
  });
  assert.equal(calls, 1);
});

test("stt-live stream resampler preserves continuous sample count across chunk boundaries", () => {
  const resampler = sttLive.createStreamResampler(48000, 16000);
  const block1 = new Float32Array(2048);
  const block2 = new Float32Array(2048);
  const block3 = new Float32Array(2048);
  for (let i = 0; i < 2048; i++) {
    block1[i] = Math.sin(i * 0.05);
    block2[i] = Math.sin((2048 + i) * 0.05);
    block3[i] = Math.sin((4096 + i) * 0.05);
  }
  const out1 = resampler.push(block1);
  const out2 = resampler.push(block2);
  const out3 = resampler.push(block3);
  assert.equal(out1.length + out2.length + out3.length, 2048);

  const resampler44 = sttLive.createStreamResampler(44100, 16000);
  const chunk44 = new Float32Array(4410);
  const out44 = resampler44.push(chunk44);
  assert.ok(out44.length >= 1599 && out44.length <= 1601);
});

test("stt-live encodes valid 16kHz mono PCM WAV and trims trailing silence", () => {
  const samples = new Float32Array(16000);
  for (let i = 0; i < 8000; i++) samples[i] = 0.5;
  const trimmed = sttLive.trimTrailingSilenceSamples(samples, 900, 16000, 250, 4800);
  assert.equal(trimmed.length, 5600);

  const wavBytes = sttLive.encodePcmWavBytes(trimmed, 16000);
  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  assert.equal(Buffer.from(wavBytes.slice(0, 4)).toString("ascii"), "RIFF");
  assert.equal(Buffer.from(wavBytes.slice(8, 12)).toString("ascii"), "WAVE");
  assert.equal(view.getUint32(24, true), 16000);
  assert.equal(view.getUint16(22, true), 1);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(wavBytes.length, 44 + trimmed.length * 2);

  const b64 = sttLive.encodePcmWavBase64(trimmed, 16000);
  assert.equal(Buffer.from(b64, "base64").length, wavBytes.length);
});

test("stt-live composes committed and partial transcripts cleanly", () => {
  let committed = "";
  committed = sttLive.appendCommittedTranscript(committed, "  Olá   pessoal. ");
  assert.equal(committed, "Olá pessoal.");
  assert.equal(sttLive.formatLiveTranscript(committed, " Tudo bem? "), "Olá pessoal. Tudo bem?");
  committed = sttLive.appendCommittedTranscript(committed, "Tudo bem?");
  assert.equal(committed, "Olá pessoal. Tudo bem?");
  assert.equal(sttLive.formatLiveTranscript(committed, ""), "Olá pessoal. Tudo bem?");
});

test("Transcriber UI uses real-time mic, editable text, and clear button without file upload", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "resources", "public", "index.html"), "utf8");
  const appJs = fs.readFileSync(path.join(__dirname, "..", "resources", "public", "app.js"), "utf8");
  const serverJs = fs.readFileSync(path.join(__dirname, "..", "sources", "server.js"), "utf8");

  assert.doesNotMatch(html, /id="sttTestFile"/);
  assert.doesNotMatch(html, /Transcrever arquivo/i);
  assert.doesNotMatch(html, /Configurar método na aba Principal/i);
  assert.match(html, /id="btnSttMicToggle"/);
  assert.match(html, /id="btnSttClear"/);
  assert.match(html, /id="sttTestResult"/);
  assert.match(html, /id="sttTestResult"[^>]*spellcheck="true"/);
  assert.doesNotMatch(html, /<textarea[^>]*id="sttTestResult"[^>]*readonly/i);
  assert.match(html, />Test Transcriber<\/button>/);
  assert.match(appJs, /syncManualSttTranscriptEdit/);
  assert.match(html, /id="sttProviderVerificationLabel"/);
  assert.match(appJs, /Configurado nas Configurações:/);
  assert.match(appJs, /recordSttProviderResult\(data\.provider\)/);
  assert.match(appJs, /diferente do método configurado/);
  assert.match(html, /<option value="local">Whisper - Local<\/option>/);
  assert.doesNotMatch(html, /id="sttProvider"[\s\S]*?<option value="openai"/);
  assert.doesNotMatch(html, /OpenAI Whisper/);
  assert.match(
    html,
    /class="card settings-language-bar"[\s\S]*?id="settingsApiKeysSection"[\s\S]*?id="sttLocalUrlGroup"[\s\S]*?id="sttLocalUrl"[\s\S]*?<\/section>/
  );
  assert.match(appJs, /sttLocalUrlGroup\.style\.display\s*=\s*\(!selectedSttProvider \|\| selectedSttProvider === 'local'\)/);
  assert.match(html, /<option value="cohere">Cohere Transcribe 2 Nano — local \(450M\)<\/option>/);
  assert.match(html, /id="cohereSttGpu"/);
  assert.match(html, /value="cuda:0">GPU NVIDIA — CUDA 0/);
  assert.doesNotMatch(html, /id="cohereKey"/);
  assert.match(html, /src="\/stt-live\.js"/);
  assert.match(serverJs, /"\/stt-live\.js"/);
  assert.match(serverJs, /startWhisperServerIfSelected/);
});

test("parseLocalWhisperTarget identifies loopback endpoints and extracts port/baseUrl", () => {
  assert.deepEqual(parseLocalWhisperTarget("http://127.0.0.1:8000/v1/audio/transcriptions"), {
    isLoopback: true,
    port: 8000,
    baseUrl: "http://127.0.0.1:8000"
  });
  assert.deepEqual(parseLocalWhisperTarget("http://localhost:8123/v1/audio/transcriptions"), {
    isLoopback: true,
    port: 8123,
    baseUrl: "http://localhost:8123"
  });
  assert.equal(parseLocalWhisperTarget("http://192.168.1.50:8000/v1/audio/transcriptions").isLoopback, false);
});
