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

test("sanitizeConfigUpdates preserves only boolean values for the LLM action switches", () => {
  const current = { llmActionSwitches: { CUT_TREES: true, FISH: true, GATHER: true, EAT: true, DRINK: true } };
  const { updates } = sanitizeConfigUpdates({
    llmActionSwitches: { CUT_TREES: false, FISH: "true", UNKNOWN_ACTION: true, EAT: false, DRINK: "false" }
  }, current);

  assert.deepEqual(updates.llmActionSwitches, { CUT_TREES: false, FISH: true, GATHER: true, EAT: false, DRINK: true });
});
