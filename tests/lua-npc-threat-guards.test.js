const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");

const FORK_LUA_DIR = "C:\\Users\\SaluC\\Zomboid\\mods\\LivingSurvivorsAI-Fork\\42\\media\\lua";
const LUA_SPEC = path.join(__dirname, "lua-npc-threat-guards.spec.lua");
const VIEWPOINT_QOL = "G:\\Steam\\steamapps\\workshop\\content\\108600\\3811256204\\mods\\ProjectViewpointQOL\\42\\media\\lua\\client\\ProjectViewpointQOL.lua";

function resolveLuaPath() {
  const candidates = [
    "lua",
    "lua.exe",
    "C:\\Program Files (x86)\\Lua\\5.1\\lua.exe",
    "C:\\Program Files\\Lua\\5.1\\lua.exe"
  ];
  for (const candidate of candidates) {
    try {
      execFileSync(candidate, ["-v"], { stdio: "ignore" });
      return candidate;
    } catch {
      // try next candidate
    }
  }
  return null;
}

test("NPC zombie shells are filtered from visible/chasing and scavenge threat checks", (t) => {
  const luaPath = resolveLuaPath();
  if (!luaPath) {
    t.skip("Lua 5.1 interpreter not installed");
    return;
  }

  execFileSync(luaPath, [
    LUA_SPEC,
    path.join(FORK_LUA_DIR, "client", "npc", "LivingNpcCombat.lua"),
    path.join(FORK_LUA_DIR, "client", "npc", "LivingNpcActivities.lua")
  ], { stdio: "pipe" });
});

test("NPC load-time and tick paths avoid the captured nil errors", () => {
  const detailsUi = fs.readFileSync(path.join(FORK_LUA_DIR, "client", "LivingNpcDetailsUI.lua"), "utf8");
  const worldNpc = fs.readFileSync(path.join(FORK_LUA_DIR, "client", "LivingWorldNPC.lua"), "utf8");
  const combat = fs.readFileSync(path.join(FORK_LUA_DIR, "client", "npc", "LivingNpcCombat.lua"), "utf8");

  assert.match(detailsUi, /local C_e_acute\s*=\s*string\.char\(233\)/);
  assert.doesNotMatch(detailsUi, /require\s+["']LivingBridgeClient["']/);

  const onTickStart = worldNpc.indexOf("function LivingWorldNPC.onTick()");
  const stateInit = worldNpc.indexOf("local st = LivingWorldNPC.getAiState(npc.id)", onTickStart);
  const metabolismCall = worldNpc.indexOf("LivingWorldNPC.updateNpcMetabolism", onTickStart);
  assert.ok(onTickStart >= 0 && stateInit >= 0 && metabolismCall >= 0 && stateInit < metabolismCall,
    "NPC AI state must be initialized before the metabolism refresh counter is accessed");

  assert.doesNotMatch(combat, /stats\.lastVeryCloseZombies\s*=/,
    "the B42 Stats object has no Lua setter for lastVeryCloseZombies");

  assert.match(detailsUi, /self\.infoScrollList\s*=\s*ISScrollingListBox:new/);
  assert.match(detailsUi, /self\.infoScrollList\.useStencilForChildren\s*=\s*true/);
  assert.match(detailsUi, /self\.infoScrollList:onMouseWheel\(del\)/);
  assert.match(detailsUi, /INFO_VARIABLE_TOOLTIPS/);
});

test("Viewpoint QOL keeps fast-forward near allied NPCs and blocks it near threats", (t) => {
  const luaPath = resolveLuaPath();
  if (!luaPath || !fs.existsSync(VIEWPOINT_QOL)) {
    t.skip("Lua 5.1 or Project Viewpoint QOL is unavailable");
    return;
  }

  execFileSync(luaPath, [
    path.join(__dirname, "lua-npc-fast-forward.spec.lua"),
    VIEWPOINT_QOL,
    path.join(FORK_LUA_DIR, "client", "LivingViewpointQOLCompatibility.lua")
  ], { stdio: "pipe" });
});

test("NPC nutrition spends and persists negative balances", (t) => {
  const luaPath = resolveLuaPath();
  if (!luaPath) {
    t.skip("Lua 5.1 interpreter not installed");
    return;
  }
  execFileSync(luaPath, [path.join(__dirname, "lua-npc-nutrition.spec.lua"), FORK_LUA_DIR], { stdio: "pipe" });
});

test("NPC settings migrate once per save and disabled actions are rejected by the mod", (t) => {
  const luaPath = resolveLuaPath();
  if (!luaPath) {
    t.skip("Lua 5.1 interpreter not installed");
    return;
  }
  execFileSync(luaPath, [path.join(__dirname, "lua-npc-settings.spec.lua"), FORK_LUA_DIR], { stdio: "pipe" });
});
