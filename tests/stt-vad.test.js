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

test("transcribeWavBuffer fails explicitly when no STT API key is configured", async () => {
  const dummyWav = Buffer.alloc(3200, 1);
  await assert.rejects(
    () => transcribeWavBuffer({ provider: "lmstudio", geminiKey: "", groqKey: "", openaiKey: "" }, dummyWav),
    /Nenhuma chave de transcrição de voz \(STT\) configurada/i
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
        { provider: "lmstudio", geminiKey: "AIzaTestKeyForUnitTest0000000000000" },
        dummyWav
      );
      assert.equal(res.ok, true);
      assert.equal(res.provider, "gemini-stt");
      assert.equal(res.transcript, "Oi Helena, você está bem?");
    }
  );
});
