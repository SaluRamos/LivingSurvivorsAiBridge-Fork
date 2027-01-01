const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const STUDIO_JS = path.join(__dirname, "..", "resources", "public", "npc-studio.js");

test("profession and trait selection preserve the NPC studio list scroll positions", () => {
  const source = fs.readFileSync(STUDIO_JS, "utf8");

  assert.match(source, /function renderScreenProfession\(container, preserveListScroll = false\)/);
  assert.match(source, /Array\.from\(container\.querySelectorAll\("\.ns-pz-listbox"\), \(list\) => list\.scrollTop\)/);
  assert.match(source, /list\.scrollTop = savedListScrollTops\[index\] \?\? 0/);

  for (const selectedField of [
    "step2SelectedAvailPos",
    "step2SelectedAvailNeg",
    "step2SelectedChosen",
  ]) {
    assert.match(
      source,
      new RegExp(`state\\.${selectedField} = tid;[\\s\\S]{0,220}?renderScreenProfession\\(container, true\\)`),
      `${selectedField} selection should rerender without losing scroll position`
    );
  }
});
