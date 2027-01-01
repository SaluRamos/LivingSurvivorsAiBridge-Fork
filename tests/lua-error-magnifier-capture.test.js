const test = require("node:test");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const FORK_CLIENT_DIR = "C:\\Users\\SaluC\\Zomboid\\mods\\LivingSurvivorsAI-Fork\\42\\media\\lua\\client";
const LUA_SPEC = path.join(__dirname, "lua-error-magnifier-capture.spec.lua");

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

test("ErrorMagnifier captures, preserves, and persists Lua debugger errors", (t) => {
  const luaPath = resolveLuaPath();
  if (!luaPath) {
    t.skip("Lua 5.1 interpreter not installed");
    return;
  }

  execFileSync(luaPath, [
    LUA_SPEC,
    path.join(FORK_CLIENT_DIR, "LivingErrorMagnifierFix.lua")
  ], { stdio: "pipe" });
});
