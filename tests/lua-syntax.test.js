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

function findNonAsciiStringLiterals(source) {
  const hits = [];
  let line = 1;
  let i = 0;

  const matchLongBracket = (pos) => {
    if (source[pos] !== "[") return null;
    let eq = 0;
    let k = pos + 1;
    while (source[k] === "=") {
      eq += 1;
      k += 1;
    }
    if (source[k] !== "[") return null;
    return { eq, end: k + 1 };
  };

  while (i < source.length) {
    const ch = source[i];
    if (ch === "\n") {
      line += 1;
      i += 1;
      continue;
    }

    // Comments: --[[ ... ]] or -- ...
    if (ch === "-" && source[i + 1] === "-") {
      const longOpen = matchLongBracket(i + 2);
      if (longOpen) {
        const closeToken = `]${"=".repeat(longOpen.eq)}]`;
        const closeIdx = source.indexOf(closeToken, longOpen.end);
        const stop = closeIdx === -1 ? source.length : closeIdx + closeToken.length;
        for (let p = i; p < stop; p += 1) {
          if (source[p] === "\n") line += 1;
        }
        i = stop;
      } else {
        while (i < source.length && source[i] !== "\n") i += 1;
      }
      continue;
    }

    // Long string literal: [[ ... ]] or [=[ ... ]=]
    const longStr = matchLongBracket(i);
    if (longStr) {
      const closeToken = `]${"=".repeat(longStr.eq)}]`;
      const closeIdx = source.indexOf(closeToken, longStr.end);
      const stop = closeIdx === -1 ? source.length : closeIdx + closeToken.length;
      const startLine = line;
      let badChar = null;
      for (let p = longStr.end; p < (closeIdx === -1 ? source.length : closeIdx); p += 1) {
        if (source[p] === "\n") line += 1;
        if (!badChar && source.charCodeAt(p) > 127) badChar = source[p];
      }
      if (badChar) hits.push({ line: startLine, char: badChar });
      i = stop;
      continue;
    }

    // Quoted string literal: "..." or '...'
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const startLine = line;
      let badChar = null;
      i += 1;
      while (i < source.length) {
        const c = source[i];
        if (c === "\\") {
          if (source[i + 1] === "\n") line += 1;
          i += 2;
          continue;
        }
        if (c === quote) {
          i += 1;
          break;
        }
        if (c === "\n") line += 1;
        if (!badChar && c.charCodeAt(0) > 127) badChar = c;
        i += 1;
      }
      if (badChar) hits.push({ line: startLine, char: badChar });
      continue;
    }

    i += 1;
  }

  return hits;
}

test("all LivingSurvivorsAI-Fork Lua string literals are ASCII-safe for Kahlua UTF-8 decoding", (t) => {
  if (!fs.existsSync(FORK_LUA_DIR)) {
    t.skip(`Fork Lua directory not found: ${FORK_LUA_DIR}`);
    return;
  }

  const luaFiles = collectLuaFiles(FORK_LUA_DIR);
  const violations = [];
  for (const file of luaFiles) {
    const content = fs.readFileSync(file, "utf8");
    const hits = findNonAsciiStringLiterals(content);
    for (const hit of hits) {
      violations.push(`${path.relative(FORK_LUA_DIR, file)}:${hit.line} (char "${hit.char}")`);
    }
  }

  assert.equal(
    violations.length,
    0,
    `Non-ASCII Lua string literals found (Kahlua turns them into '?' at runtime; use string.char):\n${violations.join("\n")}`
  );
});

test("LivingNpcDetailsUI uses the native scrolling list for information controls", (t) => {
  const detailsUiPath = path.join(FORK_LUA_DIR, "client", "LivingNpcDetailsUI.lua");
  if (!fs.existsSync(detailsUiPath)) {
    t.skip(`LivingNpcDetailsUI.lua not found: ${detailsUiPath}`);
    return;
  }

  const source = fs.readFileSync(detailsUiPath, "utf8");
  assert.match(
    source,
    /function ActionRadioBox:new\([\s\S]*?o\.keepOnScreen = false/,
    "ActionRadioBox:new must set o.keepOnScreen = false"
  );
  assert.match(
    source,
    /local function addInfo\(widget\)[\s\S]*?widget\.keepOnScreen = false[\s\S]*?self\.infoScrollList:addChild\(widget\)/,
    "addInfo(widget) must disable keepOnScreen and parent controls to the native list"
  );
  assert.match(
    source,
    /self\.infoScrollList\s*=\s*ISScrollingListBox:new[\s\S]*?self\.infoScrollList\.useStencilForChildren\s*=\s*true/,
    "information content must use the native list and clip its child controls"
  );

  const lines = source.split(/\r?\n/);
  for (let idx = 0; idx < lines.length; idx += 1) {
    const match = lines[idx].match(/^\s*([\w.]+):addOption\(/);
    if (!match) continue;
    const varName = match[1];
    const windowBefore = lines.slice(Math.max(0, idx - 8), idx).join("\n");
    assert.ok(
      windowBefore.includes(`addInfo(${varName})`),
      `Expected addInfo(${varName}) before ${varName}:addOption(...) at line ${idx + 1}`
    );
  }
});
