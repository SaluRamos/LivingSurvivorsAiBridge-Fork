const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "resources/public/index.html"), "utf8");
const app = fs.readFileSync(path.join(root, "resources/public/app.js"), "utf8");

test("character provider controls render in their own settings card", () => {
  assert.match(html, /id="settingsCharacterTitle"/);
  assert.match(html, /id="characterGroupGemini"[\s\S]*?id="characterGeminiKey"/);
  assert.match(html, /id="characterGroupGroq"[\s\S]*?id="characterGroqKey"/);
  assert.match(html, /id="characterGroupOpenai"[\s\S]*?id="characterOpenaiKey"/);
  assert.match(html, /id="characterGroupOllama"[\s\S]*?id="characterOllamaUrl"/);
  assert.match(html, /id="characterGroupLmstudio"[\s\S]*?id="characterLmstudioUrl"/);
  assert.match(html, /id="characterLlmParamsGroup"/);
});

test("conversation and character provider visibility are evaluated separately", () => {
  const visibilityFunction = app.match(/function updateProviderGroupsVisibility\(\) \{([\s\S]*?)\n    \}\n\n    function selectProvider/);
  assert.ok(visibilityFunction, "provider visibility function is present");
  const source = visibilityFunction[1];
  const characterGroupsIndex = source.indexOf("const characterGroups");
  assert.ok(characterGroupsIndex >= 0, "character groups have their own visibility map");
  const conversationVisibility = source.slice(0, characterGroupsIndex);
  assert.match(conversationVisibility, /new Set\(\[currentProvider\]\)/);
  assert.doesNotMatch(conversationVisibility, /currentCharacterProvider/);
  assert.match(source.slice(characterGroupsIndex), /currentCharacterProvider === provider/);
});
