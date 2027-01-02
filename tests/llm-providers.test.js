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
const { PZ_B42_PROFESSIONS, buildRandomCharacterPrompt, generateCharacterChatReply, generateRandomCharacter } = require("../sources/character-generator");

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

test("buildRandomCharacterPrompt uses description as base for caricatures, respects locks, and removes 3-5 sentence limit", () => {
  const loc = { x: 1000, y: 1000, z: 0, town: "Muldraugh", baseTown: "Muldraugh", street: "Main Street", type: "Residential" };
  const builtFree = buildRandomCharacterPrompt({
    description: "Velho conspiracionista de chapéu de alumínio que acha que zumbis são agentes do governo",
    gender: "random",
    ageRange: "random",
    fixedLocation: loc
  });
  assert.equal(builtFree.hasCustomDescription, true);
  assert.match(builtFree.systemPrompt, /CARICATURA PERMITIDA/i);
  assert.doesNotMatch(builtFree.systemPrompt, /PESSOAS COMUNS:/);
  assert.doesNotMatch(builtFree.systemPrompt, /3 a 5 frases/i);
  assert.match(builtFree.userPrompt, /Velho conspiracionista de chapéu de alumínio/);
  assert.match(builtFree.systemPrompt, /"fullname":/);
  assert.match(builtFree.systemPrompt, /"gender":/);
  assert.match(builtFree.systemPrompt, /"age":/);
  assert.match(builtFree.systemPrompt, /"trait":/);

  const builtLocked = buildRandomCharacterPrompt({
    fullname: "Madalena Verdi",
    description: "Cantora dramática de ópera",
    gender: "female",
    ageRange: "25-35",
    fixedLocation: loc
  });
  assert.match(builtLocked.userPrompt, /Nome: Madalena Verdi \(FIXO/);
  assert.match(builtLocked.userPrompt, /Feminino \(FIXO/);
  assert.match(builtLocked.userPrompt, /FIXA — não alterar/);
  assert.doesNotMatch(builtLocked.userPrompt, /- Personalidade:/);
  assert.doesNotMatch(builtLocked.systemPrompt, /"fullname":/);
  assert.doesNotMatch(builtLocked.systemPrompt, /"gender":/);
  assert.doesNotMatch(builtLocked.systemPrompt, /"age":/);
  assert.match(builtLocked.systemPrompt, /"trait":/);

  const builtDefaultNoName = buildRandomCharacterPrompt({
    gender: "male",
    ageRange: "35-50",
    fixedLocation: loc
  });
  assert.match(builtDefaultNoName.systemPrompt, /"fullname":/);
  assert.doesNotMatch(builtDefaultNoName.systemPrompt, /3 a 5 frases/i);
  assert.doesNotMatch(builtDefaultNoName.userPrompt, /- Personalidade:/);

  const builtDefaultWithName = buildRandomCharacterPrompt({
    fullname: "João Ferreira",
    gender: "male",
    ageRange: "35-50",
    fixedLocation: loc
  });
  assert.doesNotMatch(builtDefaultWithName.systemPrompt, /"fullname":/);
  assert.match(builtDefaultWithName.userPrompt, /Nome: João Ferreira \(FIXO/);
  assert.doesNotMatch(builtDefaultWithName.systemPrompt, /3 a 5 frases/i);
});

test("generateRandomCharacter uses description and adopts inferred age, gender, and trait when random", async () => {
  const loc = { x: 1000, y: 1000, z: 0, town: "Rosewood", baseTown: "Rosewood", street: "Oak St", type: "Residential" };
  await withMockFetch(
    async (_url, opts) => {
      const body = JSON.parse(opts.body);
      const userMsg = body.messages.find(m => m.role === "user")?.content || "";
      assert.match(userMsg, /Vovó caçadora de monstros/);
      return {
        ok: true,
        async json() {
          return {
            message: {
              content: JSON.stringify({
                fullname: "Dona Gertrudes 'Bala de Prata' Soares",
                gender: "female",
                age: 74,
                trait: "Excêntrica e destemida",
                profession: "Ex-atiradora de feira de rodeio",
                backstory: "Passou décadas acertando latas no interior e recebeu o apocalipse de rifle na varanda.",
                values: "Nunca abandona seu chapéu de feltro nem deixa um alvo escapar."
              })
            }
          };
        }
      };
    },
    async () => {
      const character = await generateRandomCharacter(
        { provider: "ollama", ollamaUrl: "http://127.0.0.1:11434", ollamaModel: "qwen3" },
        {
          description: "Vovó caçadora de monstros excêntrica",
          gender: "random",
          ageRange: "random",
          fixedLocation: loc
        }
      );
      assert.equal(character.fullname, "Dona Gertrudes 'Bala de Prata' Soares");
      assert.equal(character.gender, "female");
      assert.equal(character.age, 74);
      assert.equal(character.personality.trait, "Excêntrica e destemida");
      assert.equal(character.kokoroVoice, "pf_dora");
    }
  );
});

test("generateRandomCharacter keeps explicit fullname when JSON omits fullname", async () => {
  const loc = { x: 1000, y: 1000, z: 0, town: "Rosewood", baseTown: "Rosewood", street: "Oak St", type: "Residential" };
  await withMockFetch(
    async (_url, opts) => {
      const body = JSON.parse(opts.body);
      const sysMsg = body.messages.find(m => m.role === "system")?.content || "";
      assert.doesNotMatch(sysMsg, /"fullname":/);
      return {
        ok: true,
        async json() {
          return {
            message: {
              content: JSON.stringify({
                trait: "Focado e metódico",
                profession: "Carpinteiro",
                backstory: "Construiu móveis em Rosewood por vinte anos antes da queda.",
                values: "Protege quem trabalha duro."
              })
            }
          };
        }
      };
    },
    async () => {
      const character = await generateRandomCharacter(
        { provider: "ollama", ollamaUrl: "http://127.0.0.1:11434", ollamaModel: "qwen3" },
        {
          fullname: "Marcos Silva",
          gender: "male",
          ageRange: "35-50",
          fixedLocation: loc
        }
      );
      assert.equal(character.fullname, "Marcos Silva");
      assert.equal(character.profession, "Carpinteiro");
      assert.equal(character.personality.trait, "Focado e metódico");
    }
  );
});

test("NPC UI consolidates into NPC's tab (#tabBtnNpcStudio), includes all 25 PZ B42 professions, and supports identity/profile editing", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const html = fs.readFileSync(path.join(__dirname, "..", "resources", "public", "index.html"), "utf8");
  const appJs = fs.readFileSync(path.join(__dirname, "..", "resources", "public", "app.js"), "utf8");
  const studioJs = fs.readFileSync(path.join(__dirname, "..", "resources", "public", "npc-studio.js"), "utf8");
  const charactersRoute = fs.readFileSync(path.join(__dirname, "..", "sources", "routes", "characters.js"), "utf8");

  assert.doesNotMatch(html, /genPersonality/);
  assert.doesNotMatch(appJs, /genPersonality/);
  assert.doesNotMatch(html, /id="tabBtnVoices"/);
  assert.doesNotMatch(html, /id="tabVoices"/);
  assert.doesNotMatch(appJs, /tabVoices|tabBtnVoices|genProfession/);
  assert.match(html, /id="tabBtnNpcStudio"[^>]*>NPC's<\/button>/);
  assert.doesNotMatch(html, /Edição de NPC's/);
  assert.doesNotMatch(studioJs, /Edição Avançada de NPCs/);
  assert.equal(PZ_B42_PROFESSIONS.length, 25);
  for (const prof of PZ_B42_PROFESSIONS) {
    assert.ok(studioJs.includes(`legacyValue: "${prof.value}"`), `missing profession ${prof.value} in npc-studio.js`);
  }
  assert.match(studioJs, /id="nsStep1Name"/);
  assert.match(studioJs, /id="nsStep1ExactAge"/);
  assert.match(studioJs, /id="nsStep1Gender"/);
  assert.match(studioJs, /id="nsStep1Desc"/);
  assert.match(studioJs, /\/api\/characters\/save/);
  assert.match(charactersRoute, /\/api\/characters\/profile/);
});

test("buildRandomCharacterPrompt and generateRandomCharacter honor explicit profession", async () => {
  const loc = { x: 1000, y: 1000, z: 0, town: "Muldraugh", baseTown: "Muldraugh", street: "Main Street", type: "Residential" };
  const built = buildRandomCharacterPrompt({
    profession: "Bombeiro",
    gender: "male",
    ageRange: "25-35",
    fixedLocation: loc
  });
  assert.doesNotMatch(built.systemPrompt, /"profession":/);
  assert.match(built.userPrompt, /Profissão: Bombeiro \(FIXA/);

  await withMockFetch(
    async (_url, opts) => {
      const body = JSON.parse(opts.body);
      const sysMsg = body.messages.find(m => m.role === "system")?.content || "";
      assert.doesNotMatch(sysMsg, /"profession":/);
      return {
        ok: true,
        async json() {
          return {
            message: {
              content: JSON.stringify({
                fullname: "Rafael Duarte",
                trait: "Corajoso e calmo",
                backstory: "Atendeu incêndios em Muldraugh durante anos.",
                values: "Nunca deixa ninguém para trás."
              })
            }
          };
        }
      };
    },
    async () => {
      const character = await generateRandomCharacter(
        { provider: "ollama", ollamaUrl: "http://127.0.0.1:11434", ollamaModel: "qwen3" },
        {
          profession: "Bombeiro",
          gender: "male",
          ageRange: "25-35",
          fixedLocation: loc
        }
      );
      assert.equal(character.profession, "Bombeiro");
      assert.equal(character.fullname, "Rafael Duarte");
    }
  );
});

test("POST /api/characters/profile updates fullname, age, and gender, locks minor romance, and syncs JSON backstory", async () => {
  const { EventEmitter } = require("node:events");
  const configStore = require("../sources/config-store");
  const handleCharacterRoutes = require("../sources/routes/characters");

  const originalChars = configStore.loadGeneratedCharacters();
  const tempId = `test_rename_${Date.now()}`;
  const seeded = [
    {
      id: tempId,
      fullname: "Arthur 'O Exterminador' Miller",
      age: 45,
      gender: "male",
      romance: 0.7,
      profession: "Ex-Militar",
      personality: {
        trait: "Implacável",
        backstory: JSON.stringify({
          fullname: "Arthur 'O Exterminador' Miller",
          gender: "male",
          age: 45,
          profession: "Ex-Militar",
          backstory: "História teste."
        }, null, 2)
      },
      llmJson: { fullname: "Arthur 'O Exterminador' Miller", gender: "male", age: 45, profession: "Ex-Militar" },
      kokoroVoice: "rafael",
      pitchFactor: 1
    },
    ...originalChars
  ];

  async function callProfileRoute(urlPath, bodyObj) {
    const req = new EventEmitter();
    req.method = "POST";
    const resState = { status: 0, body: "" };
    const res = {
      writeHead(status) { resState.status = status; },
      end(chunk) { resState.body += chunk || ""; }
    };
    const handled = await handleCharacterRoutes(req, res, new URL(`http://localhost${urlPath}`));
    assert.equal(handled, true);
    req.emit("data", JSON.stringify(bodyObj));
    req.emit("end");
    return { status: resState.status, data: JSON.parse(resState.body) };
  }

  try {
    configStore.saveGeneratedCharacters(seeded);

    const renameRes = await callProfileRoute("/api/characters/name", {
      characterId: tempId,
      fullname: "Arnold 'O Exterminador' Miller"
    });
    assert.equal(renameRes.status, 200);
    assert.equal(renameRes.data.character.fullname, "Arnold 'O Exterminador' Miller");

    const profileRes = await callProfileRoute("/api/characters/profile", {
      characterId: tempId,
      age: 16,
      gender: "female"
    });
    assert.equal(profileRes.status, 200);
    assert.equal(profileRes.data.character.age, 16);
    assert.equal(profileRes.data.character.gender, "female");
    assert.equal(profileRes.data.character.romance, 0);
    assert.equal(profileRes.data.character.llmJson.fullname, "Arnold 'O Exterminador' Miller");
    assert.equal(profileRes.data.character.llmJson.age, 16);
    assert.equal(profileRes.data.character.llmJson.gender, "female");

    const parsedBackstory = JSON.parse(profileRes.data.character.personality.backstory);
    assert.equal(parsedBackstory.fullname, "Arnold 'O Exterminador' Miller");
    assert.equal(parsedBackstory.age, 16);
    assert.equal(parsedBackstory.gender, "female");

    const backstoryRes = await callProfileRoute("/api/characters/profile", {
      characterId: tempId,
      backstory: "Nova história editada manualmente pelo usuário."
    });
    assert.equal(backstoryRes.status, 200);
    assert.equal(backstoryRes.data.character.personality.backstory, "Nova história editada manualmente pelo usuário.");

    const savedOnDisk = configStore.loadGeneratedCharacters().find(c => c.id === tempId);
    assert.equal(savedOnDisk.radioEffect, undefined);
    assert.equal(savedOnDisk.appearance, undefined);
    assert.equal(savedOnDisk.quirk, undefined);
    assert.equal(savedOnDisk.psychology.stubbornness, undefined);
    assert.equal(savedOnDisk.psychology.empathy, undefined);
    assert.equal(savedOnDisk.psychology.courage, undefined);
    assert.equal(savedOnDisk.psychology.independence, undefined);
  } finally {
    configStore.saveGeneratedCharacters(originalChars);
    require("../sources/ipc-bridge").syncNpcRosterToIpc(originalChars);
  }
});

test("generateRandomCharacter fills missing fields into llmJson and configStore strips legacy fields", async () => {
  const loc = { x: 1000, y: 1000, z: 0, town: "Louisville", baseTown: "Louisville", street: "Ulster St", type: "Residential" };
  await withMockFetch(
    async () => ({
      ok: true,
      async json() {
        return {
          message: {
            content: JSON.stringify({
              fullname: "Sara Akemi",
              gender: "female",
              age: 26,
              profession: "Engenheira Eletricista"
            })
          }
        };
      }
    }),
    async () => {
      const character = await generateRandomCharacter(
        { provider: "ollama", ollamaUrl: "http://127.0.0.1:11434", ollamaModel: "qwen3" },
        { gender: "female", ageRange: "25-35", fixedLocation: loc }
      );
      assert.equal(character.llmJson.fullname, "Sara Akemi");
      assert.equal(character.llmJson.gender, "female");
      assert.equal(character.llmJson.age, character.age);
      assert.equal(character.llmJson.profession, "Engenheira Eletricista");
      assert.ok(character.llmJson.trait.length > 0);
      assert.ok(character.llmJson.backstory.length > 0);
      assert.ok(character.llmJson.values.length > 0);
    }
  );

  const { stripLegacyCharacterFields } = require("../sources/config-store");
  const cleaned = stripLegacyCharacterFields({
    id: "x1",
    fullname: "Teste",
    age: 30,
    gender: "male",
    profession: "Médico",
    radioEffect: true,
    appearance: "alto",
    quirk: "pisca",
    psychology: { values: "Lealdade", stubbornness: 70, empathy: 80, courage: 60, independence: 50 },
    personality: { trait: "Calmo", backstory: JSON.stringify({ fullname: "Outro" }) }
  });
  assert.equal("radioEffect" in cleaned, false);
  assert.equal("appearance" in cleaned, false);
  assert.equal("quirk" in cleaned, false);
  assert.deepEqual(cleaned.psychology, { values: "Lealdade" });
  const parsedBs = JSON.parse(cleaned.personality.backstory);
  assert.equal(parsedBs.fullname, "Teste");
  assert.equal(parsedBs.gender, "male");
  assert.equal(parsedBs.age, 30);
  assert.equal(parsedBs.profession, "Médico");
  assert.equal(parsedBs.trait, "Calmo");
  assert.ok(parsedBs.backstory.length > 0);
  assert.equal(parsedBs.values, "Lealdade");
});

test("listLlmProviderModels returns fallback defaults without a key and live filtered chat models with a key", async () => {
  const { listLlmProviderModels } = require("../sources/providers/llm/registry");

  const groqFallback = await listLlmProviderModels({}, { provider: "groq", scope: "conversation" });
  assert.equal(groqFallback.ok, true);
  assert.equal(groqFallback.source, "fallback");
  assert.ok(groqFallback.models.some((m) => m.id === "llama-3.3-70b-versatile"));

  const openaiFallback = await listLlmProviderModels({}, { provider: "openai", scope: "character" });
  assert.equal(openaiFallback.ok, true);
  assert.equal(openaiFallback.source, "fallback");
  assert.ok(openaiFallback.models.some((m) => m.id === "gpt-4o-mini"));

  await withMockFetch(
    async (url, opts) => {
      if (String(url).includes("groq.com")) {
        assert.equal(opts.headers.Authorization, "Bearer gsk_char_key");
        return {
          ok: true,
          async json() {
            return {
              data: [
                { id: "whisper-large-v3-turbo", active: true },
                { id: "llama-3.1-8b-instant", active: true },
                { id: "llama-3.3-70b-versatile", active: true }
              ]
            };
          }
        };
      }
      assert.equal(opts.headers.Authorization, "Bearer sk-conv-key");
      return {
        ok: true,
        async json() {
          return {
            data: [
              { id: "gpt-4o-realtime-preview" },
              { id: "whisper-1" },
              { id: "gpt-4.1-mini" },
              { id: "gpt-4o-mini" }
            ]
          };
        }
      };
    },
    async () => {
      const groqLive = await listLlmProviderModels(
        { groqKey: "gsk_conv_key", characterGroqKey: "gsk_char_key" },
        { provider: "groq", scope: "character" }
      );
      assert.equal(groqLive.source, "live");
      assert.deepEqual(
        groqLive.models.map((m) => m.id),
        ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"]
      );

      const openaiLive = await listLlmProviderModels(
        { openaiKey: "sk-conv-key" },
        { provider: "openai", scope: "conversation" }
      );
      assert.equal(openaiLive.source, "live");
      assert.deepEqual(
        openaiLive.models.map((m) => m.id),
        ["gpt-4o-mini", "gpt-4.1-mini"]
      );
    }
  );
});

test("Groq and OpenAI model controls are dropdown selects and parameter number inputs remove clipping", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const html = fs.readFileSync(path.join(__dirname, "..", "resources", "public", "index.html"), "utf8");
  const css = fs.readFileSync(path.join(__dirname, "..", "resources", "public", "styles.css"), "utf8");

  for (const selectId of ["groqModel", "openaiModel", "characterGroqModel", "characterOpenaiModel"]) {
    assert.match(html, new RegExp(`<select[^>]*id="${selectId}"`));
  }
  assert.match(css, /\.llm-parameter-grid\s+input\[type="number"\][\s\S]*?-webkit-appearance:\s*none/);
  assert.equal((css.match(/\.llm-parameter-grid\s*\{\s*display:\s*grid;/g) || []).length, 1);
});
