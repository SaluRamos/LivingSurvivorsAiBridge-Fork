const test = require("node:test");
const assert = require("node:assert/strict");

const { transcribeWavBuffer, cleanTranscript } = require("../sources/stt-engine");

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
