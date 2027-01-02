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


test('settings layout places API keys below language dropdown, omits redundant TTS GPU apply buttons, and renders one tag per line', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'resources', 'public', 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(__dirname, '..', 'resources', 'public', 'app.js'), 'utf8');

  assert.match(
    html,
    /class="card settings-language-bar"[\s\S]*?id="ttsLanguageSelect"[\s\S]*?id="settingsApiKeysSection"[\s\S]*?id="geminiKey"[\s\S]*?id="groqKey"[\s\S]*?id="openaiKey"[\s\S]*?id="characterGeminiKey"[\s\S]*?id="characterGroqKey"[\s\S]*?id="characterOpenaiKey"[\s\S]*?<\/section>/
  );

  for (const gpuId of ['kokoroGpu', 'chatterboxGpu', 'chatterboxMultilingualGpu', 'zonos3MiniGpu']) {
    assert.match(html, new RegExp(`id="${gpuId}"`));
  }
  assert.doesNotMatch(html, /Aplicar GPU/);
  assert.match(html, /id="groupOpenai"[\s\S]*?https:\/\/platform\.openai\.com\/api-keys/);
  assert.match(html, /id="characterGroupOpenai"[\s\S]*?https:\/\/platform\.openai\.com\/api-keys/);
  assert.match(appJs, /class="tts-tag-list"[\s\S]*?class="tts-tag-item"/);

  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  const counts = new Map();
  for (const id of ids) counts.set(id, (counts.get(id) || 0) + 1);
  const duplicates = [...counts.entries()].filter(([, count]) => count > 1);
  assert.deepEqual(duplicates, []);
});
