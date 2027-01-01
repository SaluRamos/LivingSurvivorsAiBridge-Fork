const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { Readable } = require("node:stream");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { Character } = require("../sources/domain/Character");
const configStore = require("../sources/config-store");
const { buildRosterPayload } = require("../sources/ipc-bridge");
const { generateCharacterChatReply } = require("../sources/character-generator");
const handleCharacterRoutes = require("../sources/routes/characters");
const handleNpcSocialRoutes = require("../sources/routes/npc-social");

function withIsolatedCharsStore(fn) {
  const prevEnv = process.env.LIVING_GENERATED_CHARS_FILE;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ls-npc-persist-"));
  const tmpFile = path.join(tmpDir, "generated-survivors.json");
  fs.writeFileSync(tmpFile, "[]", "utf8");
  process.env.LIVING_GENERATED_CHARS_FILE = tmpFile;
  return Promise.resolve()
    .then(() => fn(tmpFile))
    .finally(() => {
      if (prevEnv === undefined) delete process.env.LIVING_GENERATED_CHARS_FILE;
      else process.env.LIVING_GENERATED_CHARS_FILE = prevEnv;
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    });
}

async function callCharacterRoute(urlPath, bodyObj) {
  const req = new EventEmitter();
  req.method = "POST";
  const resState = { status: 0, body: "" };
  let finishRes;
  const donePromise = new Promise((resolve) => { finishRes = resolve; });
  const res = {
    writeHead(status) { resState.status = status; },
    end(chunk) {
      resState.body += chunk || "";
      finishRes();
    }
  };
  const handled = await handleCharacterRoutes(req, res, new URL(`http://localhost${urlPath}`));
  assert.equal(handled, true);
  req.emit("data", JSON.stringify(bodyObj));
  req.emit("end");
  await donePromise;
  return { status: resState.status, data: JSON.parse(resState.body) };
}

test("Character normalizes and serializes customization fields in toJSON and toRosterEntry", () => {
  const c = Character.create({
    id: "gen_custom_1",
    fullname: "Carlos Mendes",
    age: 34,
    gender: "male",
    profession: "Carpinteiro",
    professionId: "  carpenter ",
    traits: [" Brave ", "Brave", "Handy", ""],
    skills: {
      Carpintaria: 14,
      Pontaria: -2,
      Forca: 7.4,
      Invalida: "abc"
    },
    visual: {
      skinIndex: 9,
      chestHair: true,
      hairModel: "Short",
      hairColor: { r: 0.25, g: 0.15, b: 0.1 },
      hairStubble: true,
      beardModel: "Full",
      beardColor: "#332211",
      beardStubble: true,
      pzVoice: "VoiceMale02",
      pzVoicePitch: 1.08,
      clothing: [
        {
          slot: "Shirt",
          fullType: "Base.Shirt_Denim",
          tint: { r: 0.2, g: 0.4, b: 0.7 },
          textureChoice: 1,
          baseTexture: 0
        }
      ]
    },
    startingInventory: [
      {
        fullType: "Base.Hammer",
        quantity: 2,
        condition: 10,
        equipped: true,
        slot: "BeltRight"
      },
      {
        fullType: "Base.Shirt_Denim",
        quantity: 1,
        equipped: true,
        slot: "Shirt",
        tint: { r: 0.2, g: 0.4, b: 0.7 },
        textureChoice: 1,
        baseTexture: 0
      }
    ],
    spawnLocation: { town: "Rosewood", street: "Main St", x: 8100, y: 11500, z: 0 }
  });

  const json = c.toJSON();
  assert.equal(json.professionId, "carpenter");
  assert.deepEqual(json.traits, ["Brave", "Handy"]);
  assert.deepEqual(json.skills, { Carpintaria: 10, Pontaria: 0, Forca: 7 });
  assert.equal(json.visual.skinIndex, 4);
  assert.equal(json.visual.chestHair, true);
  assert.equal(json.visual.hairModel, "Short");
  assert.deepEqual(json.visual.hairColor, { r: 0.25, g: 0.15, b: 0.1 });
  assert.equal(json.visual.hairStubble, true);
  assert.equal(json.visual.beardModel, "Full");
  assert.deepEqual(json.visual.beardColor, { r: 0.2, g: 0.1333, b: 0.0667 });
  assert.equal(json.visual.beardStubble, true);
  assert.equal(json.visual.pzVoice, "VoiceMale02");
  assert.equal(json.visual.pzVoicePitch, 1.08);
  assert.equal(json.visual.clothing.length, 1);
  assert.equal(json.startingInventory.length, 2);
  assert.equal(json.startingInventory[0].quantity, 2);
  assert.equal(json.startingInventory[1].textureChoice, 1);

  const roster = c.toRosterEntry(0);
  assert.equal(roster.professionId, "carpenter");
  assert.deepEqual(roster.traits, ["Brave", "Handy"]);
  assert.deepEqual(roster.skills, { Carpintaria: 10, Pontaria: 0, Forca: 7 });
  assert.equal(roster.visual.skinIndex, 4);
  assert.equal(roster.visual.chestHair, true);
  assert.equal(roster.startingInventory.length, 2);
});

test("Character remains backward-compatible when customization fields are absent or null", () => {
  const legacy = Character.create({
    id: "gen_legacy_1",
    fullname: "Ana Souza",
    age: 28,
    gender: "female",
    spawnLocation: { town: "Muldraugh", street: "Oak Rd", x: 10600, y: 9900, z: 0 }
  });
  const legacyJson = legacy.toJSON();
  assert.equal("professionId" in legacyJson, false);
  assert.equal("traits" in legacyJson, false);
  assert.equal("skills" in legacyJson, false);
  assert.equal("visual" in legacyJson, false);
  assert.equal("startingInventory" in legacyJson, false);

  const legacyRoster = legacy.toRosterEntry(0);
  assert.equal("professionId" in legacyRoster, false);
  assert.equal("visual" in legacyRoster, false);
  assert.equal("startingInventory" in legacyRoster, false);

  const nulled = Character.create({
    id: "gen_null_1",
    fullname: "Pedro Lima",
    visual: null,
    startingInventory: null
  });
  assert.equal(nulled.toJSON().visual, null);
  assert.equal(nulled.toJSON().startingInventory, null);
  assert.equal("visual" in nulled.toRosterEntry(0), false);
  assert.equal("startingInventory" in nulled.toRosterEntry(0), false);
});

test("configStore preserves structured customization fields while stripping legacy string/boolean fields", async () => {
  await withIsolatedCharsStore(() => {
    const tempId = `test_cfg_custom_${Date.now()}`;
    const seeded = [
      {
        id: tempId,
        fullname: "Helena Costa",
        age: 31,
        gender: "female",
        profession: "Médica",
        professionId: "doctor",
        traits: ["Organized", "FastHealer"],
        skills: { "Primeiros Socorros": 6, Forca: 5 },
        visual: {
          skinIndex: 1,
          chestHair: false,
          hairModel: "Long",
          hairColor: { r: 0.15, g: 0.1, b: 0.08 },
          hairStubble: false,
          beardModel: "",
          beardColor: null,
          beardStubble: false,
          pzVoice: "VoiceFemale01",
          pzVoicePitch: 1.0,
          clothing: []
        },
        startingInventory: [
          { fullType: "Base.Bandage", quantity: 3, condition: 1, equipped: false, slot: "" }
        ],
        appearance: "cabelo escuro legado",
        quirk: "mania legada",
        radioEffect: true,
        spawnLocation: { town: "West Point", street: "River Rd", x: 11900, y: 6900, z: 0 }
      }
    ];

    configStore.saveGeneratedCharacters(seeded);
    const loaded = configStore.loadGeneratedCharacters();
    const found = loaded.find((c) => c && c.id === tempId);
    assert.ok(found, "saved character must load back");
    assert.equal(found.appearance, undefined);
    assert.equal(found.quirk, undefined);
    assert.equal(found.radioEffect, undefined);
    assert.equal(found.professionId, "doctor");
    assert.deepEqual(found.traits, ["Organized", "FastHealer"]);
    assert.deepEqual(found.skills, { "Primeiros Socorros": 6, Forca: 5 });
    assert.equal(found.visual.hairModel, "Long");
    assert.equal(found.startingInventory.length, 1);
    assert.equal(found.startingInventory[0].quantity, 3);

    const roster = buildRosterPayload([found]);
    assert.equal(roster.npcs.length, 1);
    assert.equal(roster.npcs[0].professionId, "doctor");
    assert.deepEqual(roster.npcs[0].traits, ["Organized", "FastHealer"]);
    assert.deepEqual(roster.npcs[0].skills, { "Primeiros Socorros": 6, Forca: 5 });
    assert.equal(roster.npcs[0].visual.hairModel, "Long");
    assert.equal(roster.npcs[0].startingInventory[0].fullType, "Base.Bandage");
  });
});

test("POST /api/characters/save preserves uuid, social state, and customization fields on create and update", async () => {
  await withIsolatedCharsStore(async () => {
    const tempId = `test_save_custom_${Date.now()}`;
    const fixedUuid = "11111111-2222-4333-8444-555555555555";

    const createRes = await callCharacterRoute("/api/characters/save", {
      id: tempId,
      uuid: fixedUuid,
      fullname: "Bruno Ferreira",
      age: 38,
      gender: "male",
      profession: "Bombeiro",
      professionId: "fireofficer",
      traits: ["Athletic", "Brave"],
      skills: { Machados: 4, Forca: 8 },
      visual: {
        skinIndex: 2,
        chestHair: true,
        hairModel: "CrewCut",
        hairColor: { r: 0.1, g: 0.08, b: 0.07 },
        hairStubble: false,
        beardModel: "Goatee",
        beardColor: { r: 0.1, g: 0.08, b: 0.07 },
        beardStubble: true,
        pzVoice: "VoiceMale03",
        pzVoicePitch: 0.96,
        clothing: [
          { fullType: "Base.Jacket_Fireman", slot: "Jacket", tint: { r: 0.7, g: 0.2, b: 0.1 }, textureChoice: 0, baseTexture: 0 }
        ]
      },
      startingInventory: [
        { fullType: "Base.Axe", quantity: 1, condition: 10, equipped: true, slot: "Back" }
      ],
      spawnLocation: { town: "Rosewood", street: "Fire Dept", x: 8140, y: 11730, z: 0 },
      relationships: [{ targetUuid: "99999999-8888-4777-8666-555555555555", targetName: "Joana", trust: 0.8, friendship: 0.75, romance: 0 }],
      npcSocial: { lastPartnerId: "gen_other" },
      trust: 0.74,
      friendship: 0.66,
      romance: 0.22,
      needs: { hunger: 12, thirst: 15, fatigue: 20, health: 100 },
      state: { currentOrder: "Patrulhando" },
      kokoroVoice: "pm_santa",
      pitchFactor: 0.92,
      speed: 1.05,
      lang: "pt-br"
    });

    assert.equal(createRes.status, 200);
    const created = createRes.data.character;
    assert.equal(created.uuid, fixedUuid);
    assert.equal(created.professionId, "fireofficer");
    assert.deepEqual(created.traits, ["Athletic", "Brave"]);
    assert.deepEqual(created.skills, { Machados: 4, Forca: 8 });
    assert.equal(created.visual.skinIndex, 2);
    assert.equal(created.visual.chestHair, true);
    assert.equal(created.startingInventory.length, 1);
    assert.equal(created.relationships.length, 1);
    assert.deepEqual(created.npcSocial, { lastPartnerId: "gen_other" });
    assert.equal(created.trust, 0.74);
    assert.equal(created.friendship, 0.66);
    assert.equal(created.romance, 0.22);
    assert.deepEqual(created.needs, { hunger: 12, thirst: 15, fatigue: 20, health: 100 });
    assert.deepEqual(created.state, { currentOrder: "Patrulhando" });
    assert.equal(created.kokoroVoice, "pm_santa");
    assert.equal(created.pitchFactor, 0.92);
    assert.equal(created.speed, 1.05);
    assert.equal(created.lang, "pt-br");

    // Partial update omitting uuid, relationships, npcSocial, trust, friendship, romance, needs, state, voice
    const updateRes = await callCharacterRoute("/api/characters/save", {
      id: tempId,
      fullname: "Bruno Ferreira Jr.",
      skills: { Machados: 6, Forca: 9 },
      visual: {
        skinIndex: 3,
        chestHair: false,
        hairModel: "Short",
        hairColor: { r: 0.2, g: 0.15, b: 0.1 },
        hairStubble: true,
        beardModel: "",
        beardColor: null,
        beardStubble: false,
        pzVoice: "VoiceMale03",
        pzVoicePitch: 1.0,
        clothing: []
      }
    });

    assert.equal(updateRes.status, 200);
    const updated = updateRes.data.character;
    assert.equal(updated.fullname, "Bruno Ferreira Jr.");
    assert.equal(updated.uuid, fixedUuid, "uuid must be preserved when omitted on update");
    assert.equal(updated.relationships.length, 1, "relationships must be preserved when omitted on update");
    assert.deepEqual(updated.npcSocial, { lastPartnerId: "gen_other" }, "npcSocial must be preserved when omitted on update");
    assert.equal(updated.trust, 0.74);
    assert.equal(updated.friendship, 0.66);
    assert.equal(updated.romance, 0.22);
    assert.deepEqual(updated.needs, { hunger: 12, thirst: 15, fatigue: 20, health: 100 });
    assert.deepEqual(updated.state, { currentOrder: "Patrulhando" });
    assert.equal(updated.kokoroVoice, "pm_santa");
    assert.equal(updated.pitchFactor, 0.92);
    assert.equal(updated.speed, 1.05);
    assert.equal(updated.lang, "pt-br");
    assert.equal(updated.professionId, "fireofficer");
    assert.deepEqual(updated.traits, ["Athletic", "Brave"]);
    assert.deepEqual(updated.skills, { Machados: 6, Forca: 9 });
    assert.equal(updated.visual.skinIndex, 3);
    assert.equal(updated.visual.hairStubble, true);
    assert.equal(updated.startingInventory.length, 1);

    const profileRes = await callCharacterRoute("/api/characters/profile", {
      characterId: tempId,
      profession: "Veterano",
      professionId: "veteran"
    });
    assert.equal(profileRes.status, 200);
    assert.equal(profileRes.data.character.profession, "Veterano");
    assert.equal(profileRes.data.character.professionId, "veteran");

    // Atualização de spawnLocation na Etapa 5 (coordenadas e andar Z personalizados)
    const spawnUpdateRes = await callCharacterRoute("/api/characters/save", {
      id: tempId,
      fullname: "Bruno Ferreira Jr.",
      spawnLocation: {
        town: "Louisville",
        baseTown: "Louisville",
        street: "Main St",
        x: 12640,
        y: 1750,
        z: 12,
        buildingType: "Escritório",
        buildingLabel: "Escritório",
        houseNumber: 402
      }
    });
    assert.equal(spawnUpdateRes.status, 200);
    const spawnUpdated = spawnUpdateRes.data.character;
    assert.equal(spawnUpdated.spawnLocation.x, 12640);
    assert.equal(spawnUpdated.spawnLocation.y, 1750);
    assert.equal(spawnUpdated.spawnLocation.z, 12);
    assert.equal(spawnUpdated.spawnLocation.houseNumber, 402);

    const rosterAfterSpawn = buildRosterPayload([spawnUpdated]);
    assert.equal(rosterAfterSpawn.npcs[0].x, 12640);
    assert.equal(rosterAfterSpawn.npcs[0].y, 1750);
    assert.equal(rosterAfterSpawn.npcs[0].z, 12);
  });
});

test("Interactive PZ Build 42 map is moved from NPCs tab (#tabVoices) to Step 5 (Local de Spawn) in NPC Studio", () => {
  const pubDir = path.join(__dirname, "..", "resources", "public");
  const indexHtml = fs.readFileSync(path.join(pubDir, "index.html"), "utf8");
  const appJs = fs.readFileSync(path.join(pubDir, "app.js"), "utf8");
  const studioJs = fs.readFileSync(path.join(pubDir, "npc-studio.js"), "utf8");

  assert.ok(!indexHtml.includes('id="pzMapCanvas"'), "index.html must not contain old pzMapCanvas in #tabVoices");
  assert.ok(!indexHtml.includes('id="mapJumpCity"'), "index.html must not contain old mapJumpCity in #tabVoices");
  assert.ok(!indexHtml.includes('id="tabVoices"'), "index.html must completely remove #tabVoices");
  assert.ok(!indexHtml.includes('id="tabBtnVoices"'), "index.html must completely remove #tabBtnVoices");
  assert.ok(indexHtml.includes('id="tabBtnNpcStudio"') && indexHtml.includes(`onclick="switchTab('npc-studio')">NPC's</button>`), "NPC Studio tab button must be renamed to NPC's");
  assert.ok(!indexHtml.includes("Edição de NPC's"), "index.html must not retain Edição de NPC's label");
  assert.ok(!appJs.includes("ensurePzMapLoaded"), "app.js must not retain old #tabVoices map loader");
  assert.ok(!appJs.includes("pzMapCanvas"), "app.js must not reference pzMapCanvas");

  assert.ok(studioJs.includes("5. Local de Spawn"), "npc-studio.js must expose Step 5 breadcrumb");
  assert.ok(studioJs.includes('id="nsBtnStep4Next"'), "Step 4 must advance to Step 5 instead of saving directly");
  assert.ok(studioJs.includes('id="nsPzMapCanvas"'), "Step 5 must render the interactive PZ Build 42 map canvas");
  assert.ok(studioJs.includes('id="nsBtnStep5Save"'), "Step 5 must hold the Salvar NPC button");

  // Step 1 must not contain Cidade de Spawn or Profissão, and description textarea must auto-fit full text
  assert.ok(!studioJs.includes('id="nsStep1City"'), "Step 1 must not contain Cidade de Spawn selector");
  assert.ok(!studioJs.includes('id="nsStep1Profession"'), "Step 1 must not contain Profissão selector");
  assert.ok(studioJs.includes("ns-textarea-autosize"), "Step 1 description textarea must use ns-textarea-autosize");
  assert.ok(studioJs.includes("autoFitTextareaHeight"), "npc-studio.js must auto-fit description height to full text");

  // WhatsApp Chat screen + Chat icon on cards + Sender selector + Relationships panel
  const studioCss = fs.readFileSync(path.join(pubDir, "npc-studio.css"), "utf8");
  assert.ok(studioJs.includes('data-card-chat='), "Gallery NPC cards must expose chat icon button");
  assert.ok(studioJs.includes('id="nsWaShell"'), "npc-studio.js must implement WhatsApp chat shell");
  assert.ok(studioJs.includes('id="nsChatSenderSelect"'), "WhatsApp composer must let user pick sender per message");
  assert.ok(studioJs.includes("ns-wa-rel-panel"), "WhatsApp chat must display Player and NPC relationships");
  assert.ok(studioJs.includes('id="nsChatMicBtn"') && studioJs.includes("LivingTranscripter"), "WhatsApp input must include Transcripter mic button that fills text box without sending");
  assert.ok(!studioJs.includes('id="nsChatEditNpc"') && !studioJs.includes('id="nsChatActiveRelPills"'), "Removed Editar header button and composer rel pills per user feedback");
  assert.ok(studioJs.includes("ns-wa-bubble-timings") && studioJs.includes("&group=1"), "WhatsApp chat must display response total time breakdown and load unified group memory");
  assert.ok(studioJs.includes('id="nsChatDetailedToggle"') && studioJs.includes("DETAILED"), "WhatsApp chat must provide DETAILED toggle showing exact LLM prompt");
  assert.ok(studioCss.includes(".ns-wa-shell"), "npc-studio.css must style WhatsApp chat layout");
  assert.ok(studioJs.includes('id="nsCatCategory"') && !studioJs.includes('id="nsCatType"'), "Catalog must expose a single unified category filter without duplicate group filter");
  assert.ok(studioJs.includes("data-msg-menu-toggle=") && studioJs.includes(".ns-wa-msg-menu"), "Every saved message must expose a 3-dots menu");
  assert.ok(studioJs.includes("Editar mensagem") && studioJs.includes("Apagar mensagem") && studioJs.includes("Apagar toda a conversa daqui pra frente") && studioJs.includes("Editar e prosseguir a partir daqui"), "3-dots menu must expose all 4 requested actions");
  assert.ok(studioJs.includes("submitInlineMessageEdit") && studioJs.includes('action: "edit"') && studioJs.includes("truncateAfter: true"), "npc-studio.js must implement inline edit, delete, truncate, and edit-and-continue flows");
  assert.ok(studioCss.includes(".ns-wa-msg-menu") && studioCss.includes(".ns-wa-edit-textarea"), "npc-studio.css must style message menu and inline editor");
});

test("NPC social relationships endpoint lists all pairs including Player and saves symmetric pair updates", async () => {
  await withIsolatedCharsStore(async () => {
    const resA = await callCharacterRoute("/api/characters/save", {
      id: "rel_npc_a",
      uuid: "aaaa1111-2222-4333-8444-555555555555",
      fullname: "Helena Costa",
      age: 29,
      gender: "female",
      profession: "Médica",
      trust: 0.65,
      friendship: 0.72,
      romance: 0.15
    });
    const resB = await callCharacterRoute("/api/characters/save", {
      id: "rel_npc_b",
      uuid: "bbbb1111-2222-4333-8444-555555555555",
      fullname: "Tiago Rocha",
      age: 16,
      gender: "male",
      profession: "Estudante"
    });
    assert.equal(resA.status, 200);
    assert.equal(resB.status, 200);

    // GET /api/npc-social/relationships?includeAll=1
    const getResState = { status: 0, body: "" };
    const getHandled = await handleNpcSocialRoutes(
      { method: "GET" },
      { writeHead(s) { getResState.status = s; }, end(c) { getResState.body += c || ""; } },
      new URL("http://localhost/api/npc-social/relationships?uuid=aaaa1111-2222-4333-8444-555555555555&includeAll=1")
    );
    assert.equal(getHandled, true);
    assert.equal(getResState.status, 200);
    const getJson = JSON.parse(getResState.body);
    assert.equal(getJson.playerRelationship.trust, 0.65);
    assert.equal(getJson.relationships.length, 1);
    assert.equal(getJson.relationships[0].uuid, "bbbb1111-2222-4333-8444-555555555555");
    assert.equal(getJson.relationships[0].romanceInfo.disabled, true);

    // POST /api/npc-social/relationship (tries romance 0.9 with a 16y minor -> locked at 0, trust & friendship synced both ways)
    const postReq = Readable.from([Buffer.from(JSON.stringify({
      initiatorUuid: "aaaa1111-2222-4333-8444-555555555555",
      targetUuid: "bbbb1111-2222-4333-8444-555555555555",
      trust: 0.85,
      friendship: 0.9,
      romance: 0.9
    }))]);
    postReq.method = "POST";
    const postState = { status: 0, body: "" };
    const postHandled = await handleNpcSocialRoutes(
      postReq,
      { writeHead(s) { postState.status = s; }, end(c) { postState.body += c || ""; } },
      new URL("http://localhost/api/npc-social/relationship")
    );
    assert.equal(postHandled, true);
    assert.equal(postState.status, 200);
    const postJson = JSON.parse(postState.body);
    assert.equal(postJson.pair.trust, 0.85);
    assert.equal(postJson.pair.friendship, 0.9);
    assert.equal(postJson.pair.romance, 0, "romance must remain locked at 0 when either NPC is < 18");
  });
});

test("POST /api/characters/chat supports NPC sender attribution and isolated pair updates", async () => {
  const prevFetch = global.fetch;
  const cfg = configStore.getConfig();
  const prevCfg = { provider: cfg.provider, geminiKey: cfg.geminiKey, ttsProvider: cfg.ttsProvider };
  const targetId = `test_chat_target_${Date.now()}`;
  const senderId = `test_chat_sender_${Date.now()}`;
  const memFile = path.join(__dirname, "..", "resources", "memories", `${targetId}.json`);
  const memFileSender = path.join(__dirname, "..", "resources", "memories", `${senderId}.json`);

  await withIsolatedCharsStore(async () => {
    try {
      cfg.provider = "gemini";
      cfg.geminiKey = "mock-gemini-key";
      cfg.ttsProvider = "sapi";

      await callCharacterRoute("/api/characters/save", {
        id: targetId,
        uuid: "cccc1111-2222-4333-8444-555555555555",
        fullname: "Marina Alves",
        age: 28,
        gender: "female",
        profession: "Bombeira",
        trust: 0.5,
        friendship: 0.5,
        romance: 0
      });
      await callCharacterRoute("/api/characters/save", {
        id: senderId,
        uuid: "dddd1111-2222-4333-8444-555555555555",
        fullname: "Diego Martins",
        age: 35,
        gender: "male",
        profession: "Policial"
      });

      let capturedSystemPrompt = "";
      let capturedUserPrompt = "";
      global.fetch = async (_url, init) => {
        const body = JSON.parse(init.body);
        capturedSystemPrompt = body.systemInstruction?.parts?.[0]?.text || "";
        capturedUserPrompt = body.contents?.at(-1)?.parts?.[0]?.text || "";
        return {
          ok: true,
          async json() {
            return {
              candidates: [{
                content: {
                  parts: [{
                    text: JSON.stringify({
                      reply: "Diego, pode deixar que eu protejo a entrada norte.",
                      nickname: null,
                      trustDelta: 0.06,
                      friendshipDelta: 0.04,
                      romanceDelta: 0
                    })
                  }]
                }
              }]
            };
          }
        };
      };

      const chatRes = await callCharacterRoute("/api/characters/chat", {
        characterId: targetId,
        senderType: "npc",
        senderCharacterId: senderId,
        message: "Marina, fique de guarda na entrada norte.",
        sttMs: 420,
        speak: false
      });

      assert.equal(chatRes.status, 200);
      assert.equal(chatRes.data.ok, true);
      assert.equal(chatRes.data.sender.senderType, "npc");
      assert.equal(chatRes.data.sender.senderId, senderId);
      assert.match(capturedSystemPrompt, /Diego Martins/);
      assert.match(capturedSystemPrompt, /HISTÓRICO UNIFICADO DO GRUPO/);
      assert.equal(chatRes.data.stats.trust, 0.56);
      assert.equal(chatRes.data.stats.friendship, 0.54);
      assert.equal(chatRes.data.timings.sttMs, 420);
      assert.equal(chatRes.data.timings.totalMs, chatRes.data.timings.sttMs + chatRes.data.timings.llmMs + chatRes.data.timings.ttsMs);
      assert.deepEqual(chatRes.data.memory.history[1].timings, chatRes.data.timings);
      assert.match(String(chatRes.data.memory.history[1].promptSent || ""), /\[SYSTEM\][\s\S]*\[USER\]/);

      // Player trust/friendship on target must remain untouched (0.5 / 0.5)
      const chars = configStore.loadGeneratedCharacters();
      const targetAfter = chars.find((c) => c.id === targetId);
      const senderAfter = chars.find((c) => c.id === senderId);
      assert.equal(targetAfter.trust, 0.5);
      assert.equal(targetAfter.friendship, 0.5);
      const relOnTarget = targetAfter.relationships.find((r) => r.targetUuid === "dddd1111-2222-4333-8444-555555555555");
      const relOnSender = senderAfter.relationships.find((r) => r.targetUuid === "cccc1111-2222-4333-8444-555555555555");
      assert.equal(relOnTarget.trust, 0.56);
      assert.equal(relOnSender.trust, 0.56);
      assert.equal(chatRes.data.memory.history.length, 2);
      assert.equal(chatRes.data.memory.history[0].senderType, "npc");
      assert.equal(chatRes.data.memory.history[0].senderId, senderId);

      // Next message from Player -> Diego MUST see Marina & Diego's previous group exchange in Diego's LLM prompt!
      const playerToDiegoRes = await callCharacterRoute("/api/characters/chat", {
        characterId: senderId,
        senderType: "player",
        message: "Diego, o que a Marina acabou de combinar com você?",
        sttMs: 250,
        speak: false
      });
      assert.equal(playerToDiegoRes.status, 200);
      assert.match(capturedUserPrompt, /Você \(Diego Martins\) \[para Marina Alves\]: Marina, fique de guarda na entrada norte\./);
      assert.match(capturedUserPrompt, /Marina Alves \[para Diego Martins\]: Diego, pode deixar que eu protejo a entrada norte\./);
      assert.equal(playerToDiegoRes.data.memory.history.length, 4);
      assert.equal(playerToDiegoRes.data.memory.history[3].timings.sttMs, 250);
      assert.match(String(playerToDiegoRes.data.memory.history[3].promptSent || ""), /Marina Alves \[para Diego Martins\]/);

      // GET /api/characters/memory?group=1 returns the unified 4-turn group timeline
      const getMemState = { status: 0, body: "" };
      await handleCharacterRoutes(
        { method: "GET" },
        { writeHead(s) { getMemState.status = s; }, end(c) { getMemState.body += c || ""; } },
        new URL(`http://localhost/api/characters/memory?characterId=${encodeURIComponent(senderId)}&group=1`)
      );
      assert.equal(getMemState.status, 200);
      const getMemJson = JSON.parse(getMemState.body);
      assert.equal(getMemJson.scope, "group");
      assert.equal(getMemJson.history.length, 4);

      // Self-message rejected
      const selfRes = await callCharacterRoute("/api/characters/chat", {
        characterId: targetId,
        senderType: "npc",
        senderCharacterId: targetId,
        message: "Oi",
        speak: false
      });
      assert.equal(selfRes.status, 400);

      // Also verify generateCharacterChatReply helper directly includes minor lock across NPC pair
      const helperRes = await generateCharacterChatReply(
        { provider: "gemini", geminiKey: "mock-gemini-key", ttsProvider: "sapi" },
        { fullname: "Adulto Teste", age: 30, trust: 0.7, friendship: 0.7, romance: 0.5 },
        "Oi!",
        [],
        [],
        null,
        { sender: { type: "npc", fullname: "Jovem Teste", age: 15, profession: "Estudante" } }
      );
      assert.equal(helperRes.romanceLevel.disabled, true);
    } finally {
      global.fetch = prevFetch;
      Object.assign(cfg, prevCfg);
      try { fs.rmSync(memFile, { force: true }); } catch {}
      try { fs.rmSync(memFileSender, { force: true }); } catch {}
    }
  });
});

test("POST /api/characters/memory/message edits, deletes, truncates, and supports edit-and-continue across group and character memories", async () => {
  const prevFetch = global.fetch;
  const cfg = configStore.getConfig();
  const prevCfg = { provider: cfg.provider, geminiKey: cfg.geminiKey, ttsProvider: cfg.ttsProvider };

  await withIsolatedCharsStore(async () => {
    try {
      cfg.provider = "gemini";
      cfg.geminiKey = "mock-gemini-key";
      cfg.ttsProvider = "sapi";

      const npcId = "msg_mut_npc_1";
      await callCharacterRoute("/api/characters/save", {
        id: npcId,
        uuid: "eeee1111-2222-4333-8444-555555555555",
        fullname: "Camila Souza",
        age: 30,
        gender: "female",
        profession: "Médica",
        trust: 0.6,
        friendship: 0.6,
        romance: 0
      });

      let turnCounter = 0;
      let lastUserPrompt = "";
      global.fetch = async (_url, init) => {
        const body = JSON.parse(init.body);
        lastUserPrompt = body.contents?.[0]?.parts?.[0]?.text || "";
        turnCounter += 1;
        const replyText = `Resposta simulada #${turnCounter}`;
        return {
          ok: true,
          async json() {
            return {
              candidates: [{
                content: {
                  parts: [{
                    text: JSON.stringify({
                      reply: replyText,
                      nickname: null,
                      trustDelta: 0.01,
                      friendshipDelta: 0.01,
                      romanceDelta: 0
                    })
                  }]
                }
              }]
            };
          }
        };
      };

      const chat1 = await callCharacterRoute("/api/characters/chat", { characterId: npcId, message: "Primeira pergunta", speak: false });
      const chat2 = await callCharacterRoute("/api/characters/chat", { characterId: npcId, message: "Segunda pergunta", speak: false });
      assert.equal(chat1.status, 200);
      assert.equal(chat2.status, 200);
      assert.equal(chat2.data.memory.history.length, 4);
      assert.ok(chat2.data.memory.history[0].msgId, "turns must persist stable msgId");

      // 1. Validation checks
      const badAct = await callCharacterRoute("/api/characters/memory/message", { action: "unknown", index: 0 });
      assert.equal(badAct.status, 400);
      const emptyEdit = await callCharacterRoute("/api/characters/memory/message", { action: "edit", index: 0, text: "   " });
      assert.equal(emptyEdit.status, 400);
      const missingMsg = await callCharacterRoute("/api/characters/memory/message", { action: "delete", index: 99 });
      assert.equal(missingMsg.status, 404);

      // 2. Edit single message without losing subsequent messages
      const editRes = await callCharacterRoute("/api/characters/memory/message", {
        action: "edit",
        index: 0,
        msgId: chat2.data.memory.history[0].msgId,
        text: "Primeira pergunta EDITADA"
      });
      assert.equal(editRes.status, 200);
      assert.equal(editRes.data.ok, true);
      assert.equal(editRes.data.history.length, 4);
      assert.equal(editRes.data.history[0].text, "Primeira pergunta EDITADA");
      assert.ok(editRes.data.history[0].editedAt);
      assert.equal(configStore.getCharacterMemory(npcId).history[0].text, "Primeira pergunta EDITADA");

      // 3. Edit model message + truncateAfter: true (edit-and-continue on AI turn)
      const modelIdx = 1;
      const editTruncRes = await callCharacterRoute("/api/characters/memory/message", {
        action: "edit",
        index: modelIdx,
        msgId: editRes.data.history[modelIdx].msgId,
        text: "Resposta reescrita manualmente pela IA",
        truncateAfter: true
      });
      assert.equal(editTruncRes.status, 200);
      assert.equal(editTruncRes.data.deletedCount, 2);
      assert.equal(editTruncRes.data.history.length, 2);
      assert.equal(editTruncRes.data.history[1].text, "Resposta reescrita manualmente pela IA");
      assert.equal(configStore.getCharacterMemory(npcId).history.length, 2);

      // Next chat sees edited text and does NOT see the deleted turns
      const chatAfterBranch = await callCharacterRoute("/api/characters/chat", { characterId: npcId, message: "Continuando daqui", speak: false });
      assert.equal(chatAfterBranch.status, 200);
      assert.match(lastUserPrompt, /Primeira pergunta EDITADA/);
      assert.match(lastUserPrompt, /Resposta reescrita manualmente pela IA/);
      assert.doesNotMatch(lastUserPrompt, /Segunda pergunta/);
      assert.equal(chatAfterBranch.data.memory.history.length, 4);

      // 4. Delete single message (index 2 -> "Continuando daqui")
      const delSingle = await callCharacterRoute("/api/characters/memory/message", {
        action: "delete",
        index: 2,
        msgId: chatAfterBranch.data.memory.history[2].msgId
      });
      assert.equal(delSingle.status, 200);
      assert.equal(delSingle.data.deletedCount, 1);
      assert.equal(delSingle.data.history.length, 3);
      assert.equal(configStore.getCharacterMemory(npcId).history.length, 3);

      // 5. Truncate from index 0 onward (removes entire conversation cleanly without stale resurrection)
      const truncAll = await callCharacterRoute("/api/characters/memory/message", {
        action: "truncate",
        index: 0,
        msgId: delSingle.data.history[0].msgId,
        inclusive: true
      });
      assert.equal(truncAll.status, 200);
      assert.equal(truncAll.data.deletedCount, 3);
      assert.equal(truncAll.data.history.length, 0);
      assert.equal(configStore.getCharacterMemory(npcId).history.length, 0);

      // Fresh message after truncating everything must not see old deleted messages in LLM prompt
      const chatFresh = await callCharacterRoute("/api/characters/chat", { characterId: npcId, message: "Nova linha limpa", speak: false });
      assert.equal(chatFresh.status, 200);
      assert.doesNotMatch(lastUserPrompt, /Primeira pergunta EDITADA/);
      assert.doesNotMatch(lastUserPrompt, /Resposta reescrita manualmente pela IA/);
      assert.equal(chatFresh.data.memory.history.length, 2);
    } finally {
      global.fetch = prevFetch;
      Object.assign(cfg, prevCfg);
    }
  });
});
