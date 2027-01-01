const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const {
  planLootWithLlm,
  buildLootPrompt,
  normalizeLootDecision,
  normalizeLootItems
} = require("../sources/loot-planner");
const { checkLootRequestsFromGame } = require("../sources/ipc-bridge");

function withMockFetch(mockImpl, fn) {
  const originalFetch = global.fetch;
  global.fetch = mockImpl;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      global.fetch = originalFetch;
    });
}

function makeSampleRequest() {
  return {
    requestId: "loot_req_42",
    scope: "house",
    radius: 10,
    npc: {
      id: "gen_marcos_1",
      fullname: "Marcos Oliveira",
      profession: "Carpinteiro",
      currentWeight: 9.5,
      maxCarry: 13.0,
      overloadCarry: 19.5,
      skills: { Carpentry: 4, Blunt: 2 }
    },
    items: [
      {
        id: 1,
        name: "Mochila Escolar",
        fullType: "Base.Bag_Schoolbag",
        category: "Container",
        weight: 1.0,
        location: "inventory",
        equipped: true,
        x: 10500,
        y: 9200,
        z: 0
      },
      {
        id: 2,
        name: "Tábua Pesada",
        fullType: "Base.Plank",
        category: "Material",
        weight: 3.5,
        location: "inventory",
        equipped: false,
        x: 10500,
        y: 9200,
        z: 0
      },
      {
        id: 3,
        name: "Bandagem Esterilizada",
        fullType: "Base.Bandage",
        category: "FirstAid",
        weight: 0.1,
        location: "counter",
        equipped: false,
        x: 10502,
        y: 9201,
        z: 0
      },
      {
        id: 4,
        name: "Enlatado de Feijão",
        fullType: "Base.TinnedBeans",
        category: "Food",
        weight: 0.8,
        location: "fridge",
        equipped: false,
        x: 10503,
        y: 9201,
        z: 0
      },
      {
        id: 5,
        name: "Martelo",
        fullType: "Base.Hammer",
        category: "Weapon",
        weight: 1.2,
        location: "floor",
        equipped: false,
        x: 10504,
        y: 9202,
        z: 0
      }
    ]
  };
}

test("normalizeLootItems enforces positive unique integer IDs, non-negative weights, and lowercase locations", () => {
  const items = normalizeLootItems([
    { id: 1, name: "Garrafa de Água", weight: 0.8, location: "Inventory", equipped: "false" },
    { id: 1, name: "Duplicado", weight: 2.0, location: "floor", equipped: true },
    { id: 0, name: "Invalido Zero", weight: 1.0, location: "floor" },
    { id: -3, name: "Invalido Negativo", weight: 1.0, location: "floor" },
    { id: 2, name: "Faca de Caça", weight: 0.5, location: "CORPSE", equipped: false }
  ]);

  assert.equal(items.length, 2);
  assert.deepEqual(items[0], {
    id: 1,
    name: "Garrafa de Água",
    fullType: "",
    category: "Item",
    weight: 0.8,
    location: "inventory",
    equipped: false,
    x: null,
    y: null,
    z: null
  });
  assert.equal(items[1].id, 2);
  assert.equal(items[1].location, "corpse");
});

test("buildLootPrompt includes carry limits, profession, and every item ID and weight", () => {
  const req = makeSampleRequest();
  const { systemPrompt, userPrompt, items } = buildLootPrompt(req);

  assert.equal(items.length, 5);
  assert.match(systemPrompt, /takeIds/);
  assert.match(systemPrompt, /dropIds/);
  assert.match(systemPrompt, /maxCarry/);
  assert.match(systemPrompt, /overloadCarry/);

  assert.match(userPrompt, /Marcos Oliveira/);
  assert.match(userPrompt, /Carpinteiro/);
  assert.match(userPrompt, /9\.50/);
  assert.match(userPrompt, /13\.00/);
  assert.match(userPrompt, /19\.50/);
  assert.match(userPrompt, /Carpentry: 4/);

  for (const it of req.items) {
    assert.ok(userPrompt.includes(`[ID ${it.id}]`), `missing [ID ${it.id}] in userPrompt`);
    assert.ok(userPrompt.includes(it.name), `missing item name ${it.name}`);
    assert.ok(userPrompt.includes(it.weight.toFixed(2)), `missing item weight ${it.weight.toFixed(2)}`);
    assert.ok(userPrompt.includes(it.location.toLowerCase()), `missing item location ${it.location}`);
  }
});

test("normalizeLootDecision filters invalid, duplicate, and cross-source IDs and sanitizes reason", () => {
  const req = makeSampleRequest();
  const decision = normalizeLootDecision(
    {
      takeIds: [1, 3, 3, "4", 999, -2, 0, 2.5, "bad", null, true, 2],
      dropIds: [2, 2, 3, 4, 5, 888, -1, "1", false],
      reason: "<think>raciocinio</think>\u201CPegar remédio e comida\u201D \u2014 largar tábua pesada\u2026\n😀"
    },
    req.items
  );

  // 1 and 2 are inventory -> filtered out of takeIds; 3 and 4 are world -> kept uniquely
  assert.deepEqual(decision.takeIds, [3, 4]);
  // 3, 4, 5 are world -> filtered out of dropIds; 2 and 1 are inventory -> kept uniquely
  assert.deepEqual(decision.dropIds, [2, 1]);
  assert.equal(decision.reason, '"Pegar remédio e comida" - largar tábua pesada...');
});

test("normalizeLootDecision throws explicitly when decision JSON is missing or non-object", () => {
  const req = makeSampleRequest();
  assert.throws(
    () => normalizeLootDecision("texto sem json nenhum", req.items),
    /JSON valido/i
  );
  assert.throws(
    () => normalizeLootDecision(null, req.items),
    /JSON valido/i
  );
});

test("planLootWithLlm invokes injected callLlm with expectJson: true and returns validated plan", async () => {
  const req = makeSampleRequest();
  const cfg = { provider: "gemini", geminiKey: "fake-key" };
  let capturedArgs = null;

  const result = await planLootWithLlm({
    requestData: req,
    config: cfg,
    callLlm: async (args) => {
      capturedArgs = args;
      return '<think>avaliando peso</think>\n```json\n{"takeIds":[3,5,1],"dropIds":[2,4],"reason":"Pegando bandagem e martelo."}\n```';
    }
  });

  assert.ok(capturedArgs, "callLlm must be called");
  assert.equal(capturedArgs.config, cfg);
  assert.equal(capturedArgs.temperature, 0.2);
  assert.equal(capturedArgs.maxTokens, 700);
  assert.equal(capturedArgs.expectJson, true);
  assert.match(capturedArgs.userPrompt, /\[ID 5\]/);

  assert.deepEqual(result, {
    requestId: "loot_req_42",
    npcId: "gen_marcos_1",
    takeIds: [3, 5],
    dropIds: [2],
    reason: "Pegando bandagem e martelo."
  });
});

test("planLootWithLlm propagates errors from callLlm without fallback", async () => {
  const req = makeSampleRequest();

  await assert.rejects(
    () =>
      planLootWithLlm({
        requestData: req,
        config: { provider: "groq", groqKey: "k" },
        callLlm: async () => {
          throw new Error("Groq (503): service unavailable");
        }
      }),
    /Groq \(503\): service unavailable/
  );
});

test("planLootWithLlm default callLlm uses active provider via registry without silent cross-provider fallback", async () => {
  const req = makeSampleRequest();
  const calledUrls = [];

  await withMockFetch(
    async (url) => {
      calledUrls.push(String(url));
      return {
        ok: false,
        status: 500,
        async text() {
          return "upstream failure";
        }
      };
    },
    async () => {
      await assert.rejects(
        () =>
          planLootWithLlm({
            requestData: req,
            config: {
              provider: "groq",
              groqKey: "test-groq-key",
              geminiKey: "should-never-be-called",
              openaiKey: "should-never-be-called"
            }
          }),
        /Groq \(500\)/
      );
      assert.equal(calledUrls.length, 1);
      assert.equal(calledUrls[0], "https://api.groq.com/openai/v1/chat/completions");
    }
  );
});

test("checkLootRequestsFromGame processes living_loot_request.json and writes living_loot_response.json", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ls_loot_ipc_ok_"));
  const reqFile = path.join(tmpDir, "living_loot_request.json");
  const resFile = path.join(tmpDir, "living_loot_response.json");
  const req = makeSampleRequest();
  fs.writeFileSync(reqFile, JSON.stringify(req), "utf-8");

  const logs = [];
  try {
    const out = await checkLootRequestsFromGame({
      findPendingIpcFile: () => ({
        dir: tmpDir,
        filePath: reqFile,
        mtimeMs: Date.now(),
        size: fs.statSync(reqFile).size
      }),
      isGameActive: () => true,
      setActiveIpcDir: () => {},
      getConfig: () => ({ provider: "lmstudio" }),
      planLootWithLlm: async () => ({
        requestId: req.requestId,
        npcId: req.npc.id,
        takeIds: [3, 4],
        dropIds: [2],
        reason: "Pegar remédio e feijão"
      }),
      addLog: (type, msg) => logs.push({ type, msg })
    });

    assert.equal(fs.readFileSync(reqFile, "utf-8"), "");
    assert.ok(fs.existsSync(resFile));

    const written = JSON.parse(fs.readFileSync(resFile, "utf-8"));
    assert.equal(written.ok, true);
    assert.equal(written.requestId, "loot_req_42");
    assert.equal(written.npcId, "gen_marcos_1");
    assert.deepEqual(written.takeIds, [3, 4]);
    assert.deepEqual(written.dropIds, [2]);
    assert.equal(written.reason, "Pegar remédio e feijão");
    assert.equal(typeof written.ts, "number");
    assert.equal(out.ok, true);
    assert.ok(logs.some((l) => l.type === "LOOT"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("checkLootRequestsFromGame writes explicit ok:false response and logs [ERRO] when LLM fails", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ls_loot_ipc_err_"));
  const reqFile = path.join(tmpDir, "living_loot_request.json");
  const resFile = path.join(tmpDir, "living_loot_response.json");
  const req = makeSampleRequest();
  fs.writeFileSync(reqFile, JSON.stringify(req), "utf-8");

  const logs = [];
  try {
    const out = await checkLootRequestsFromGame({
      findPendingIpcFile: () => ({
        dir: tmpDir,
        filePath: reqFile,
        mtimeMs: Date.now(),
        size: fs.statSync(reqFile).size
      }),
      isGameActive: () => true,
      setActiveIpcDir: () => {},
      getConfig: () => ({ provider: "gemini" }),
      planLootWithLlm: async () => {
        throw new Error("Chave Gemini não configurada.");
      },
      addLog: (type, msg) => logs.push({ type, msg })
    });

    assert.equal(fs.readFileSync(reqFile, "utf-8"), "");
    assert.ok(fs.existsSync(resFile));

    const written = JSON.parse(fs.readFileSync(resFile, "utf-8"));
    assert.equal(written.ok, false);
    assert.equal(written.requestId, "loot_req_42");
    assert.equal(written.npcId, "gen_marcos_1");
    assert.match(written.error, /Chave Gemini/);
    assert.deepEqual(written.takeIds, []);
    assert.deepEqual(written.dropIds, []);
    assert.equal(typeof written.ts, "number");
    assert.equal(out.ok, false);
    assert.ok(logs.some((l) => l.type === "ERRO"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("checkLootRequestsFromGame discards stale request (>20s) when game is inactive without calling LLM", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ls_loot_ipc_stale_"));
  const reqFile = path.join(tmpDir, "living_loot_request.json");
  const resFile = path.join(tmpDir, "living_loot_response.json");
  fs.writeFileSync(reqFile, JSON.stringify(makeSampleRequest()), "utf-8");

  let llmCalled = false;
  try {
    const out = await checkLootRequestsFromGame({
      findPendingIpcFile: () => ({
        dir: tmpDir,
        filePath: reqFile,
        mtimeMs: Date.now() - 25000,
        size: fs.statSync(reqFile).size
      }),
      isGameActive: () => false,
      planLootWithLlm: async () => {
        llmCalled = true;
        return { takeIds: [], dropIds: [], reason: "" };
      }
    });

    assert.equal(out, null);
    assert.equal(llmCalled, false);
    assert.equal(fs.readFileSync(reqFile, "utf-8"), "");
    assert.equal(fs.existsSync(resFile), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
