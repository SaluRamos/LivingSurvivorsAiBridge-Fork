const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const FORK_LUA_DIR = "C:\\Users\\SaluC\\Zomboid\\mods\\LivingSurvivorsAI-Fork\\42\\media\\lua";

function resolveLuacPath() {
  const candidates = [
    "luac",
    "C:\\Program Files (x86)\\Lua\\5.1\\luac.exe",
    "C:\\Program Files\\Lua\\5.1\\luac.exe"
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

function collectLuaFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectLuaFiles(fullPath));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".lua")) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

test("all LivingSurvivorsAI-Fork Lua files pass luac -p syntax check", (t) => {
  const luacPath = resolveLuacPath();
  if (!luacPath) {
    t.skip("luac not installed (install Lua 5.1 via: choco install lua -y)");
    return;
  }
  if (!fs.existsSync(FORK_LUA_DIR)) {
    t.skip(`Fork Lua directory not found: ${FORK_LUA_DIR}`);
    return;
  }

  const luaFiles = collectLuaFiles(FORK_LUA_DIR);
  assert.ok(luaFiles.length > 0, "Expected at least one .lua file in LivingSurvivorsAI-Fork");

  const errors = [];
  for (const file of luaFiles) {
    try {
      execFileSync(luacPath, ["-p", file], { stdio: "pipe" });
    } catch (err) {
      const stderr = err && err.stderr ? String(err.stderr).trim() : err.message;
      errors.push(`${path.relative(FORK_LUA_DIR, file)}: ${stderr}`);
    }
  }

  assert.equal(errors.length, 0, `Lua syntax errors found:\n${errors.join("\n")}`);
});
