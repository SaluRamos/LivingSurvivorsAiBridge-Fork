const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const DETAILS_UI = "C:\\Users\\SaluC\\Zomboid\\mods\\LivingSurvivorsAI-Fork\\42\\media\\lua\\client\\LivingNpcDetailsUI.lua";

test("NPC details info scrollbar geometry is defined before prerender uses it", () => {
  const source = fs.readFileSync(DETAILS_UI, "utf8");
  const definition = source.indexOf("function DetailsWindow:getInfoScrollGeometry()");
  const call = source.indexOf("self:getInfoScrollGeometry()", definition);

  assert.ok(definition >= 0, "DetailsWindow must define getInfoScrollGeometry");
  assert.ok(call > definition, "prerender must call the defined scrollbar geometry method");
  assert.match(source.slice(definition, call), /list:getYScroll\(\)/);
  assert.match(source.slice(definition, call), /contentH <= viewH/);
});
