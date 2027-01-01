const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const os = require("node:os");
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");

const FORK_ROOT = "C:\\Users\\SaluC\\Zomboid\\mods\\LivingSurvivorsAI-Fork\\42";
const PATCH_SOURCE = path.join(FORK_ROOT, "src", "livingsurvivors", "LivingNpcThreatTimeAccelerationPatch.java");
const TEST_SOURCE = path.join(__dirname, "java", "livingsurvivors", "LivingNpcThreatTimeAccelerationPatchTest.java");
const PATCH_JAR = path.join(FORK_ROOT, "media", "java", "client", "LivingViewpointTopDown.jar");
const ZOMBIE_BUDDY_JAR = "G:\\Steam\\steamapps\\workshop\\content\\108600\\3619862853\\mods\\ZombieBuddy\\libs\\ZombieBuddy.jar";
const JAVAC = "C:\\Program Files\\Java\\jdk-21.0.12.1\\bin\\javac.exe";
const JAVA = "C:\\Program Files\\Java\\jdk-21.0.12.1\\bin\\java.exe";
const JAVAP = "C:\\Program Files\\Java\\jdk-21.0.12.1\\bin\\javap.exe";
const JAR_TOOL = "C:\\Program Files\\Java\\jdk-21.0.12.1\\bin\\jar.exe";

test("Living Survivor shells do not keep the single-player time-speed lock", (t) => {
  if (![PATCH_SOURCE, TEST_SOURCE, PATCH_JAR, ZOMBIE_BUDDY_JAR, JAVAC, JAVA, JAVAP, JAR_TOOL].every((file) => fs.existsSync(file))) {
    t.skip("Project Zomboid fork or Java toolchain is not installed at its configured path");
    return;
  }

  const patchSource = fs.readFileSync(PATCH_SOURCE, "utf8");
  assert.match(patchSource,
    /@Patch\.OnEnter\s+public static void beforeUpdateLos\(@Patch\.This Object player\)\s*\{\s*runBeforeUpdateLos\(player\);\s*\}/,
    "the inlined entry advice must delegate through a public bridge");
  assert.match(patchSource,
    /@Patch\.OnExit\s+public static void afterUpdateLos\(@Patch\.This Object player\)\s*\{\s*runAfterUpdateLos\(player\);\s*\}/,
    "the inlined exit advice must delegate through a public bridge");
  assert.match(patchSource, /public static void runBeforeUpdateLos\(Object player\)/,
    "the entry bridge must be public to IsoPlayer");
  assert.match(patchSource, /public static void runAfterUpdateLos\(Object player\)/,
    "the exit bridge must be public to IsoPlayer");

  const buildDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "living-npc-speed-test-"));
  try {
    const jarEntries = execFileSync(JAR_TOOL, ["tf", PATCH_JAR], { encoding: "utf8" });
    assert.match(jarEntries, /livingsurvivors\/LivingNpcThreatTimeAccelerationPatch\.class/,
      "the advice must be present in the Java jar loaded by the active fork");

    const jarBytecode = execFileSync(JAVAP, ["-classpath", PATCH_JAR, "-p", "-c",
      "livingsurvivors.LivingNpcThreatTimeAccelerationPatch"], { encoding: "utf8" });
    const beforeAdvice = jarBytecode.match(/public static void beforeUpdateLos\(java\.lang\.Object\);\s*Code:\s*([\s\S]*?)\r?\n\r?\n  public static void runBeforeUpdateLos/);
    const afterAdvice = jarBytecode.match(/public static void afterUpdateLos\(java\.lang\.Object\);\s*Code:\s*([\s\S]*?)\r?\n\r?\n  public static void runAfterUpdateLos/);
    assert.ok(beforeAdvice, "packaged entry advice must be inspectable");
    assert.ok(afterAdvice, "packaged exit advice must be inspectable");
    assert.match(beforeAdvice[1], /invokestatic.*runBeforeUpdateLos/,
      "packaged entry advice must call its public bridge");
    assert.match(afterAdvice[1], /invokestatic.*runAfterUpdateLos/,
      "packaged exit advice must call its public bridge");
    assert.doesNotMatch(`${beforeAdvice[1]}${afterAdvice[1]}`, /SPEED_BEFORE_LOS/,
      "inlined advice must not access private patch state directly");

    execFileSync(JAVAC, [
      "-proc:none",
      "-cp", ZOMBIE_BUDDY_JAR,
      "-d", buildDirectory,
      PATCH_SOURCE,
      TEST_SOURCE
    ], { stdio: "pipe" });

    const classPath = `${buildDirectory};${ZOMBIE_BUDDY_JAR}`;
    const output = execFileSync(JAVA, ["-cp", classPath, "livingsurvivors.LivingNpcThreatTimeAccelerationPatchTest"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"]
    });
    assert.match(output, /NPC threat time-acceleration patch tests passed/);
  } finally {
    fs.rmSync(buildDirectory, { recursive: true, force: true });
  }
});
