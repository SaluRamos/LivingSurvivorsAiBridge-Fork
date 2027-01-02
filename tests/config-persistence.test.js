const test = require("node:test");
const assert = require("node:assert/strict");

const handleSystemRoutes = require("../sources/routes/system");

const { maskSecret, sanitizeConfigUpdates } = handleSystemRoutes;

test("maskSecret masks non-empty keys without exposing full secret", () => {
  assert.equal(maskSecret(""), "");
  assert.equal(maskSecret("short"), "...");
  assert.equal(maskSecret("AIzaSyTestKey1234567890_slQ"), "AIzaSy..._slQ");
});

test("sanitizeConfigUpdates preserves existing API keys when UI sends empty or masked values", () => {
  const current = {
    geminiKey: "AIzaSySavedKey1234567890_slQ",
    groqKey: "gsk_saved_key_1234567890_abcd",
    openaiKey: "sk-saved-key-1234567890-wxyz",
    hfToken: "hf_saved_token_1234567890",
    sttLocalUrl: "http://127.0.0.1:8000/v1/audio/transcriptions"
  };

  const { updates, hfTokenChanged, sttUrlChanged } = sanitizeConfigUpdates(
    {
      provider: "lmstudio",
      geminiKey: "",
      groqKey: "gsk_sa...abcd",
      openaiKey: "   ",
      hfToken: "hf_sav...7890",
      sttProvider: "local",
      sttLocalUrl: "http://127.0.0.1:8000/v1/audio/transcriptions"
    },
    current
  );

  assert.equal("geminiKey" in updates, false);
  assert.equal("groqKey" in updates, false);
  assert.equal("openaiKey" in updates, false);
  assert.equal("hfToken" in updates, false);
  assert.equal(hfTokenChanged, false);
  assert.equal(sttUrlChanged, false);
  assert.equal(updates.provider, "lmstudio");
});

test("sanitizeConfigUpdates saves trimmed new key and allows explicit clear flag", () => {
  const current = { geminiKey: "AIzaSyOldKey", hfToken: "hf_old" };
  const replaced = sanitizeConfigUpdates(
    { geminiKey: "  AIzaSyNewKey9999999999  ", hfToken: "hf_new_token" },
    current
  );
  assert.equal(replaced.updates.geminiKey, "AIzaSyNewKey9999999999");
  assert.equal(replaced.hfTokenChanged, true);

  const cleared = sanitizeConfigUpdates({ clear_geminiKey: true, geminiKey: "" }, current);
  assert.equal(cleared.updates.geminiKey, "");
  assert.equal("clear_geminiKey" in cleared.updates, false);
});

test("sanitizeConfigUpdates keeps character provider keys and parameter settings separate", () => {
  const current = {
    characterGeminiKey: "AIzaSyOldCharacterKey",
    characterGroqKey: "gsk_old_character_key"
  };
  const replaced = sanitizeConfigUpdates({
    characterProvider: "gemini",
    characterGeminiKey: " AIzaSyNewCharacterKey123456 ",
    characterGroqKey: "gsk_old...key",
    characterGeminiModel: "gemini-2.5-flash",
    characterLlmMaxTokens: 2400,
    characterLlmTemperature: 1.35,
    characterLlmTimeoutSec: 120
  }, current);

  assert.equal(replaced.updates.characterGeminiKey, "AIzaSyNewCharacterKey123456");
  assert.equal("characterGroqKey" in replaced.updates, false);
  assert.equal(replaced.updates.characterGeminiModel, "gemini-2.5-flash");
  assert.equal(replaced.updates.characterLlmMaxTokens, 2400);
  assert.equal(replaced.updates.characterLlmTemperature, 1.35);
  assert.equal(replaced.updates.characterLlmTimeoutSec, 120);

  const cleared = sanitizeConfigUpdates({ clear_characterGeminiKey: true }, current);
  assert.equal(cleared.updates.characterGeminiKey, "");
  assert.equal("clear_characterGeminiKey" in cleared.updates, false);
});

test("sanitizeConfigUpdates permits local Cohere STT without requiring a cloud key", () => {
  const { updates } = sanitizeConfigUpdates({
    sttProvider: "cohere"
  }, {});
  assert.equal(updates.sttProvider, "cohere");
  assert.equal("cohereKey" in updates, false);
});

test("sanitizeConfigUpdates validates Cohere STT CUDA device selection", () => {
  const cuda = sanitizeConfigUpdates({ cohereSttGpu: "cuda:0" }, { cohereSttGpu: "auto" });
  assert.equal(cuda.updates.cohereSttGpu, "cuda:0");
  assert.equal(cuda.cohereSttDeviceChanged, true);

  const shorthand = sanitizeConfigUpdates({ cohereSttGpu: "cuda" }, { cohereSttGpu: "auto" });
  assert.equal(shorthand.updates.cohereSttGpu, "cuda:0");

  const invalid = sanitizeConfigUpdates({ cohereSttGpu: "gpu-99" }, { cohereSttGpu: "cuda:0" });
  assert.equal(invalid.updates.cohereSttGpu, "auto");
});

test("sanitizeConfigUpdates validates zonos3MiniGpu device selection", () => {
  const valid = sanitizeConfigUpdates({ zonos3MiniGpu: "CUDA:0" }, {});
  assert.equal(valid.updates.zonos3MiniGpu, "cuda:0");

  assert.throws(() => sanitizeConfigUpdates({ zonos3MiniGpu: "tpu:0" }, {}), /Dispositivo inválido para ZONOS3-Mini/);
});

test("sanitizeConfigUpdates preserves only boolean values for the LLM action switches", () => {
  const current = { llmActionSwitches: { CUT_TREES: true, FISH: true, GATHER: true, EAT: true, DRINK: true } };
  const { updates } = sanitizeConfigUpdates({
    llmActionSwitches: { CUT_TREES: false, FISH: "true", UNKNOWN_ACTION: true, EAT: false, DRINK: "false" }
  }, current);

  assert.deepEqual(updates.llmActionSwitches, { CUT_TREES: false, FISH: true, GATHER: true, EAT: false, DRINK: true });
});

test("sanitizeConfigUpdates validates ttsLanguage and rejects incompatible ttsProvider", () => {
  const valid = sanitizeConfigUpdates({ ttsLanguage: "pt", ttsProvider: "kokoro" }, {});
  assert.equal(valid.updates.ttsLanguage, "pt-br");
  assert.equal(valid.updates.ttsProvider, "kokoro");

  assert.throws(
    () => sanitizeConfigUpdates({ ttsLanguage: "pt-br", ttsProvider: "chatterbox-turbo" }, {}),
    /não suporta o idioma/
  );

  const autoSwitched = sanitizeConfigUpdates(
    { ttsLanguage: "pt-br" },
    { ttsLanguage: "en-us", ttsProvider: "chatterbox-turbo" }
  );
  assert.equal(autoSwitched.updates.ttsLanguage, "pt-br");
  assert.equal(autoSwitched.updates.ttsProvider, "kokoro");
});
