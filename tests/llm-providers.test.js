const test = require("node:test");
const assert = require("node:assert/strict");

const {
  LLM_PROVIDERS,
  getLlmProvider,
  getAllLlmProviders,
  callLlmComplete
} = require("../sources/providers/llm/registry");
const {
  stripThinkBlocks,
  extractJsonObject,
  extractJsonStringField
} = require("../sources/providers/llm/utils");
const { generateDialogue } = require("../sources/ai-providers");
const { generateCharacterChatReply, generateRandomCharacter } = require("../sources/character-generator");

const EXPECTED_LLM_IDS = ["gemini", "groq", "ollama", "lmstudio", "openai"];

function withMockFetch(mockImpl, fn) {
  const originalFetch = global.fetch;
  global.fetch = mockImpl;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      global.fetch = originalFetch;
    });
}

test("LLM registry exposes all expected providers", () => {
  const all = getAllLlmProviders();
  const ids = all.map((p) => p.id).sort();
  assert.deepEqual(ids, [...EXPECTED_LLM_IDS].sort());
  for (const id of EXPECTED_LLM_IDS) {
    assert.ok(LLM_PROVIDERS[id], `missing adapter for ${id}`);
    assert.equal(getLlmProvider(id).id, id);
  }
});

test("Every LLM adapter satisfies the metadata and method contract", () => {
  for (const id of EXPECTED_LLM_IDS) {
    const adapter = getLlmProvider(id);
    assert.equal(typeof adapter.id, "string");
    assert.equal(typeof adapter.label, "string");
    assert.ok(adapter.label.length > 0);
    assert.equal(typeof adapter.requiresKey, "boolean");
    assert.equal(typeof adapter.supportsJsonMode, "boolean");
    assert.equal(typeof adapter.supportsVision, "boolean");
    assert.equal(typeof adapter.supportsGpu, "boolean");
    assert.equal(typeof adapter.complete, "function");
  }
});

test("callLlmComplete throws explicit error for unknown provider", async () => {
  await assert.rejects(
    () => callLlmComplete({ provider: "nao-existe" }, { systemPrompt: "s", userPrompt: "u" }),
    /Provedor LLM desconhecido: nao-existe/i
  );
});

test("Cloud LLM adapters fail explicitly when API key is missing", async () => {
  for (const id of ["gemini", "groq", "openai"]) {
    await assert.rejects(
      () => callLlmComplete({ provider: id }, { systemPrompt: "s", userPrompt: "u" }),
      /Chave .* não configurada/i
    );
  }
});

test("Gemini adapter parses response and strips <think> blocks", async () => {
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
                  parts: [
                    { text: "<think>raciocinio</think>Olá sobrevivente!" }
                  ]
                }
              }
            ]
          };
        }
      };
    },
    async () => {
      const out = await callLlmComplete(
        { provider: "gemini", geminiKey: "test-key" },
        { systemPrompt: "sys", userPrompt: "usr", expectJson: false }
      );
      assert.equal(out, "Olá sobrevivente!");
    }
  );
});

test("Groq adapter sends bearer auth and returns content", async () => {
  await withMockFetch(
    async (url, opts) => {
      assert.equal(String(url), "https://api.groq.com/openai/v1/chat/completions");
      assert.equal(opts.headers.Authorization, "Bearer groq-test");
      return {
        ok: true,
        async json() {
          return { choices: [{ message: { content: '{"reply":"ok"}' } }] };
        }
      };
    },
    async () => {
      const out = await callLlmComplete(
        { provider: "groq", groqKey: "groq-test" },
        { systemPrompt: "sys", userPrompt: "usr", expectJson: true }
      );
      assert.equal(out, '{"reply":"ok"}');
    }
  );
});

test("OpenAI adapter sends bearer auth and returns content", async () => {
  await withMockFetch(
    async (url, opts) => {
      assert.equal(String(url), "https://api.openai.com/v1/chat/completions");
      assert.equal(opts.headers.Authorization, "Bearer oai-test");
      return {
        ok: true,
        async json() {
          return { choices: [{ message: { content: "Resposta OpenAI" } }] };
        }
      };
    },
    async () => {
      const out = await callLlmComplete(
        { provider: "openai", openaiKey: "oai-test" },
        { systemPrompt: "sys", userPrompt: "usr", expectJson: false }
      );
      assert.equal(out, "Resposta OpenAI");
    }
  );
});

test("Ollama adapter calls /api/chat and parses message content", async () => {
  await withMockFetch(
    async (url, opts) => {
      assert.equal(String(url), "http://127.0.0.1:11434/api/chat");
      assert.equal(JSON.parse(opts.body).think, false);
      return {
        ok: true,
        async json() {
          return { message: { content: "<think>x</think>Resposta Ollama" } };
        }
      };
    },
    async () => {
      const out = await callLlmComplete(
        { provider: "ollama", ollamaUrl: "http://127.0.0.1:11434", ollamaModel: "llama3" },
        { systemPrompt: "sys", userPrompt: "usr", expectJson: true }
      );
      assert.equal(out, "Resposta Ollama");
    }
  );
});

test("Ollama adapter enables native thinking only when requested", async () => {
  await withMockFetch(
    async (_url, opts) => {
      assert.equal(JSON.parse(opts.body).think, true);
      return { ok: true, async json() { return { message: { content: "Resposta" } }; } };
    },
    async () => {
      await callLlmComplete(
        { provider: "ollama", ollamaUrl: "http://127.0.0.1:11434", ollamaModel: "qwen3" },
        { systemPrompt: "sys", userPrompt: "usr", thinking: true }
      );
    }
  );
});

test("random character generation forwards its thinking option to the selected LLM", async () => {
  await withMockFetch(
    async (_url, opts) => {
      assert.equal(JSON.parse(opts.body).think, true);
      return {
        ok: true,
        async json() {
          return { message: { content: JSON.stringify({ fullname: "Marina Costa", profession: "Professora", backstory: "Viveu em Knox antes do surto.", values: "Lealdade e prudência." }) } };
        }
      };
    },
    async () => {
      const character = await generateRandomCharacter(
        { provider: "ollama", ollamaUrl: "http://127.0.0.1:11434", ollamaModel: "qwen3" },
        {
          thinking: true,
          ageRange: "18-25",
          fixedLocation: { x: 1000, y: 1000, z: 0, town: "Muldraugh", baseTown: "Muldraugh", street: "Main Street", type: "Residential" }
        }
      );
      assert.equal(character.fullname, "Marina Costa");
    }
  );
});

test("Gemini generation toggles thinking budget and conversation mode sends a zero budget", async () => {
  const seen = [];
  await withMockFetch(
    async (url, opts) => {
      const model = String(url).match(/models\/([^:]+)/)?.[1] || "";
      const body = JSON.parse(opts.body);
      seen.push({ model, generationConfig: body.generationConfig });
      return {
        ok: true,
        async json() {
          return { candidates: [{ content: { parts: [{ text: "Resposta Gemini" }] } }] };
        }
      };
    },
    async () => {
      await callLlmComplete(
        { provider: "gemini", geminiKey: "test-key", geminiModel: "gemini-2.5-flash-lite" },
        { systemPrompt: "sys", userPrompt: "usr", thinking: true }
      );
      assert.equal(seen[0].model, "gemini-2.5-flash-lite");
      assert.equal(seen[0].generationConfig.thinkingConfig.thinkingBudget, 1024);

      seen.length = 0;
      await callLlmComplete(
        { provider: "gemini", geminiKey: "test-key", geminiModel: "gemini-2.5-flash-lite" },
        { systemPrompt: "sys", userPrompt: "usr", thinking: false }
      );
      assert.equal(seen[0].model, "gemini-2.5-flash-lite");
      assert.equal(seen[0].generationConfig.thinkingConfig.thinkingBudget, 0);

      seen.length = 0;
      await callLlmComplete(
        { provider: "gemini", geminiKey: "test-key", geminiModel: "gemini-2.5-flash" },
        { systemPrompt: "sys", userPrompt: "usr", thinking: false }
      );
      assert.equal(seen[0].model, "gemini-2.5-flash");
      assert.equal(seen[0].generationConfig.thinkingConfig.thinkingBudget, 0);

      seen.length = 0;
      await callLlmComplete(
        { provider: "gemini", geminiKey: "test-key", geminiModel: "gemini-3.5-flash" },
        { systemPrompt: "sys", userPrompt: "usr", thinking: false }
      );
      assert.equal(seen[0].model, "gemini-3.5-flash");
      assert.equal(seen[0].generationConfig.thinkingConfig.thinkingLevel, "MINIMAL");

      seen.length = 0;
      await callLlmComplete(
        { provider: "gemini", geminiKey: "test-key", geminiModel: "gemini-3.5-flash" },
        { systemPrompt: "sys", userPrompt: "usr", thinking: true }
      );
      assert.equal(seen[0].model, "gemini-3.5-flash");
      assert.equal(seen[0].generationConfig.thinkingConfig.thinkingLevel, "HIGH");
    }
  );
});

test("LM Studio adapter resolves model and calls /v1/chat/completions", async () => {
  const seenUrls = [];
  await withMockFetch(
    async (url) => {
      seenUrls.push(String(url));
      if (String(url).endsWith("/v1/models")) {
        return {
          ok: true,
          async json() {
            return { data: [{ id: "qwen-local" }] };
          }
        };
      }
      assert.equal(String(url), "http://127.0.0.1:1234/v1/chat/completions");
      return {
        ok: true,
        async json() {
          return { choices: [{ message: { content: "Resposta LM Studio" } }] };
        }
      };
    },
    async () => {
      const out = await callLlmComplete(
        { provider: "lmstudio", lmstudioUrl: "http://127.0.0.1:1234", lmstudioModel: "auto" },
        { systemPrompt: "sys", userPrompt: "usr" }
      );
      assert.equal(out, "Resposta LM Studio");
      assert.ok(seenUrls.some((u) => u.endsWith("/v1/models")));
    }
  );
});

test("LM Studio Qwen adapter forwards the requested thinking mode", async () => {
  await withMockFetch(
    async (_url, opts) => {
      const body = JSON.parse(opts.body);
      assert.equal(body.chat_template_kwargs.enable_thinking, true);
      return { ok: true, async json() { return { choices: [{ message: { content: "Resposta" } }] }; } };
    },
    async () => {
      await callLlmComplete(
        { provider: "lmstudio", lmstudioUrl: "http://127.0.0.1:1234", lmstudioModel: "qwen3-test" },
        { systemPrompt: "sys", userPrompt: "usr", thinking: true }
      );
    }
  );
});

test("character conversations force native Qwen thinking off", async () => {
  await withMockFetch(
    async (_url, opts) => {
      const body = JSON.parse(opts.body);
      assert.equal(body.chat_template_kwargs.enable_thinking, false);
      return {
        ok: true,
        async json() {
          return { choices: [{ message: { content: '{"reply":"Estou ouvindo.","trustDelta":0,"friendshipDelta":0,"romanceDelta":0}' } }] };
        }
      };
    },
    async () => {
      const reply = await generateCharacterChatReply(
        { provider: "lmstudio", lmstudioUrl: "http://127.0.0.1:1234", lmstudioModel: "qwen3-test", ttsProvider: "kokoro" },
        { id: "npc_qwen", fullname: "Teste", age: 30, gender: "female", trust: 0.5, friendship: 0.5, romance: 0 },
        "Você me escuta?"
      );
      assert.equal(reply.reply, "Estou ouvindo.");
    }
  );
});

test("Non-2xx response from LLM adapter propagates error explicitly", async () => {
  await withMockFetch(
    async () => ({
      ok: false,
      status: 500,
      async text() {
        return "internal error";
      }
    }),
    async () => {
      await assert.rejects(
        () => callLlmComplete({ provider: "groq", groqKey: "k" }, { systemPrompt: "s", userPrompt: "u" }),
        /Groq \(500\)/
      );
    }
  );
});

test("generateDialogue does NOT silently fall back from Gemini to Groq or offline mock", async () => {
  const calledUrls = [];
  await withMockFetch(
    async (url) => {
      calledUrls.push(String(url));
      return {
        ok: false,
        status: 429,
        async text() {
          return "quota exceeded";
        }
      };
    },
    async () => {
      await assert.rejects(
        () =>
          generateDialogue(
            { provider: "gemini", geminiKey: "AIzaTestKeyForUnitTest0000000000000", groqKey: "should-not-be-called" },
            { id: "custom_1", fullname: "Teste", age: 30, trust: 0.5 },
            "Oi",
            [],
            { communicationMode: "FACE_TO_FACE" }
          ),
        /Falha no provedor LLM \[gemini\]/i
      );
      assert.ok(calledUrls.length > 0);
      assert.ok(calledUrls.every((u) => !u.includes("api.groq.com")), "must never fall back to Groq");
    }
  );
});

test("stripThinkBlocks handles closed, prompt-opened, and truncated think blocks", () => {
  assert.equal(stripThinkBlocks("<think>pensando</think>{\"reply\":\"Oi\"}"), "{\"reply\":\"Oi\"}");
  assert.equal(stripThinkBlocks("pensando sem tag inicial</think>\n{\"reply\":\"Oi\"}"), "{\"reply\":\"Oi\"}");
  assert.equal(stripThinkBlocks("<think>pensamento truncado sem fechar"), "");
  assert.equal(stripThinkBlocks("{\"reply\":\"Oi\"}<think>lixo"), "{\"reply\":\"Oi\"}");
});

test("extractJsonObject recovers truncated JSON responses like LM Studio Muse Glimmer", () => {
  const broken = '```json { "reply": "Não estou muito bem. E você? Ou é só para saber se vou morrer solitária?", "trust';
  const parsed = extractJsonObject(broken);
  assert.ok(parsed, "must parse truncated JSON");
  assert.equal(parsed.reply, "Não estou muito bem. E você? Ou é só para saber se vou morrer solitária?");

  const midReply = '```json\n{\n  "reply": "Calma, tem zumbi na esquina';
  const parsedMid = extractJsonObject(midReply);
  assert.ok(parsedMid, "must repair JSON truncated inside reply string");
  assert.equal(parsedMid.reply, "Calma, tem zumbi na esquina");

  const withThinkAndComma = '<think>analisando</think>\n```json\n{"reply": "Fica atrás de mim.", "trustDelta": 0.04,}\n```';
  const parsedComma = extractJsonObject(withThinkAndComma);
  assert.equal(parsedComma.reply, "Fica atrás de mim.");
  assert.equal(parsedComma.trustDelta, 0.04);
  assert.equal(extractJsonStringField('{"reply": "Texto sem fechar', ["reply"]), "Texto sem fechar");
});

test("LM Studio adapter honors manual llmMaxTokens and llmTemperature from config", async () => {
  let sentBody = null;
  await withMockFetch(
    async (url, opts) => {
      if (String(url).endsWith("/v1/models")) {
        return { ok: true, async json() { return { data: [{ id: "muse-glimmer-1.5-30b" }] }; } };
      }
      sentBody = JSON.parse(opts.body);
      return {
        ok: true,
        async json() {
          return { choices: [{ message: { content: '{"reply":"Ok"}' } }] };
        }
      };
    },
    async () => {
      await callLlmComplete(
        {
          provider: "lmstudio",
          lmstudioUrl: "http://127.0.0.1:1234",
          lmstudioModel: "auto",
          llmMaxTokens: 2400,
          llmTemperature: 0.65,
          llmTimeoutSec: 90
        },
        { systemPrompt: "s", userPrompt: "u", maxTokens: 460, expectJson: true }
      );
      assert.equal(sentBody.max_tokens, 2400);
      assert.equal(sentBody.temperature, 0.65);

      await callLlmComplete(
        {
          provider: "lmstudio",
          lmstudioUrl: "http://127.0.0.1:1234",
          lmstudioModel: "auto",
          llmMaxTokens: 600
        },
        { systemPrompt: "s", userPrompt: "u", maxTokens: 460, expectJson: true }
      );
      assert.equal(sentBody.max_tokens, 600, "manual llmMaxTokens below 1800 must be respected");
    }
  );
});

test("generateCharacterChatReply never leaks raw JSON fence when LM Studio truncates output", async () => {
  await withMockFetch(
    async (url) => {
      if (String(url).endsWith("/v1/models")) {
        return { ok: true, async json() { return { data: [{ id: "muse-glimmer-1.5-30b" }] }; } };
      }
      return {
        ok: true,
        async json() {
          return {
            choices: [
              {
                finish_reason: "length",
                message: {
                  content: '<think>Raciocínio longo...</think>```json { "reply": "Não estou muito bem. E você? Ou é só para saber se vou morrer solitária?", "trust'
                }
              }
            ]
          };
        }
      };
    },
    async () => {
      const res = await generateCharacterChatReply(
        { provider: "lmstudio", lmstudioUrl: "http://127.0.0.1:1234", lmstudioModel: "auto", ttsProvider: "kokoro" },
        { id: "gen_helena", fullname: "Helena Vianna", age: 29, gender: "female", trust: 0.13, friendship: 0.43, romance: 0 },
        "Bom dia, como você está?"
      );
      assert.equal(res.reply, "Não estou muito bem. E você? Ou é só para saber se vou morrer solitária?");
      assert.ok(!res.reply.includes("```"));
      assert.ok(!res.reply.includes('"reply"'));
      assert.equal(res.deltas.trustDelta, 0);
    }
  );
});
