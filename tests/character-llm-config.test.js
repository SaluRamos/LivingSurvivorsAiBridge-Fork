const test = require("node:test");
const assert = require("node:assert/strict");

const {
  initializeCharacterLlmConfig,
  resolveCharacterLlmConfig
} = require("../sources/providers/llm/character-config");

test("initializing a separate character provider copies current settings once", () => {
  const current = {
    provider: "groq",
    characterProvider: "same",
    groqKey: "groq-conversation-key",
    groqModel: "llama-dialogue",
    geminiKey: "gemini-conversation-key",
    geminiModel: "gemini-2.5-flash",
    llmMaxTokens: 1200,
    llmTemperature: 0.7,
    llmTimeoutSec: 45
  };
  const updates = initializeCharacterLlmConfig({ characterProvider: "gemini" }, current);

  assert.equal(updates.characterLlmConfigInitialized, true);
  assert.equal(updates.characterGeminiKey, current.geminiKey);
  assert.equal(updates.characterGeminiModel, current.geminiModel);
  assert.equal(updates.characterGroqKey, current.groqKey);
  assert.equal(updates.characterLlmMaxTokens, 1200);
  assert.equal(updates.characterLlmTemperature, 0.7);
  assert.equal(updates.characterLlmTimeoutSec, 45);
  assert.equal(updates.characterOpenaiKey, "");
});

test("explicit character settings override conversation settings for character generation", () => {
  const resolved = resolveCharacterLlmConfig({
    provider: "groq",
    characterProvider: "gemini",
    characterLlmConfigInitialized: true,
    geminiKey: "conversation-gemini-key",
    characterGeminiKey: "character-gemini-key",
    geminiModel: "gemini-2.5-flash-lite",
    characterGeminiModel: "gemini-2.5-flash",
    llmMaxTokens: 800,
    characterLlmMaxTokens: 2400
  }, "gemini");

  assert.equal(resolved.provider, "gemini");
  assert.equal(resolved.geminiKey, "character-gemini-key");
  assert.equal(resolved.geminiModel, "gemini-2.5-flash");
  assert.equal(resolved.llmMaxTokens, 2400);
});

test("same-provider character generation continues inheriting conversation settings", () => {
  const resolved = resolveCharacterLlmConfig({
    provider: "groq",
    characterProvider: "same",
    characterLlmConfigInitialized: true,
    groqKey: "conversation-key",
    characterGroqKey: "character-key"
  }, "groq");

  assert.equal(resolved.groqKey, "conversation-key");
});
