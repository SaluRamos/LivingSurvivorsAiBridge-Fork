const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { EventEmitter } = require("node:events");

const assets = require("../sources/pz-animation-assets");
const packReader = require("../sources/pz/pz-pack-reader");
const charData = require("../sources/pz/pz-character-data");
const itemsCatalog = require("../sources/pz/pz-items-catalog");
const handlePzAssetsRoutes = require("../sources/routes/pz-assets");

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function buildCustomPng({ width, height, colorType, rawScanlines, palette = null, trns = null }) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = colorType;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const makeChunk = (type, data) => {
    const typeBuf = Buffer.from(type, "ascii");
    const payload = data || Buffer.alloc(0);
    const out = Buffer.alloc(12 + payload.length);
    out.writeUInt32BE(payload.length, 0);
    typeBuf.copy(out, 4);
    if (payload.length > 0) payload.copy(out, 8);
    out.writeUInt32BE(packReader.crc32Buffers(typeBuf, payload), 8 + payload.length);
    return out;
  };

  const chunks = [PNG_SIG, makeChunk("IHDR", ihdr)];
  if (palette) chunks.push(makeChunk("PLTE", palette));
  if (trns) chunks.push(makeChunk("tRNS", trns));
  chunks.push(makeChunk("IDAT", zlib.deflateSync(rawScanlines)));
  chunks.push(makeChunk("IEND", Buffer.alloc(0)));
  return Buffer.concat(chunks);
}

function makePackString(str) {
  const strBuf = Buffer.from(str, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeInt32LE(strBuf.length, 0);
  return Buffer.concat([lenBuf, strBuf]);
}

function makeInt32(n) {
  const b = Buffer.alloc(4);
  b.writeInt32LE(n, 0);
  return b;
}

async function invokeRoute(method, urlPath, bodyObj = null) {
  const req = new EventEmitter();
  req.method = method;
  req[Symbol.asyncIterator] = async function* () {
    if (bodyObj !== null) {
      yield Buffer.from(typeof bodyObj === "string" ? bodyObj : JSON.stringify(bodyObj), "utf8");
    }
  };
  const chunks = [];
  const resState = { status: 0, headers: {} };
  const res = {
    writeHead(status, headers = {}) {
      resState.status = status;
      resState.headers = headers;
    },
    end(chunk) {
      if (chunk !== undefined && chunk !== null) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), "utf8"));
      }
    }
  };
  const handled = await handlePzAssetsRoutes(req, res, new URL(`http://localhost${urlPath}`));
  return {
    handled,
    status: resState.status,
    headers: resState.headers,
    body: Buffer.concat(chunks)
  };
}

test("PNG decoder and sub-rect cropper handle colorTypes 6, 2, 3+tRNS, 4, 0 and filter types 0..4", () => {
  // 2x2 RGBA (colorType 6) with filters 0 and 1
  const rgbaScanlines = Buffer.from([
    0, 10, 20, 30, 255, 40, 50, 60, 255,
    1, 100, 110, 120, 200, 10, 10, 10, 0
  ]);
  const png6 = buildCustomPng({ width: 2, height: 2, colorType: 6, rawScanlines: rgbaScanlines });
  const crop6 = packReader.cropPngSubRect(png6, 1, 1, 1, 1);
  assert.ok(crop6.subarray(0, 8).equals(PNG_SIG));
  const dec6 = packReader.decodePngToRgba(crop6);
  assert.equal(dec6.width, 1);
  assert.equal(dec6.height, 1);
  assert.deepEqual([...dec6.rgba], [110, 120, 130, 200]);

  // 2x2 RGB (colorType 2) with filters 2 (Up) and 3 (Average)
  const rgbScanlines = Buffer.from([
    0, 10, 20, 30, 40, 50, 60,
    2, 5, 10, 15, 1, 2, 3 // row 1 Up => [15,30,45], [41,52,63]
  ]);
  const png2 = buildCustomPng({ width: 2, height: 2, colorType: 2, rawScanlines: rgbScanlines });
  const dec2 = packReader.decodePngToRgba(packReader.cropPngSubRect(png2, 0, 1, 2, 1));
  assert.deepEqual([...dec2.rgba], [15, 30, 45, 255, 41, 52, 63, 255]);

  // 2x2 Palette + tRNS (colorType 3) with filter 4 (Paeth)
  const pal = Buffer.from([255, 0, 0, 0, 255, 0, 0, 0, 255]);
  const trns = Buffer.from([128, 255, 0]);
  const palScanlines = Buffer.from([
    0, 0, 1,
    4, 2, 0 // row 1 Paeth: left=0, top=0, tl=0 => 2; next: left=2, top=1, tl=0 => paeth(2,1,0)=2+1-0=3 -> nearest is 2 => (0+2)&0xff = 2
  ]);
  const png3 = buildCustomPng({ width: 2, height: 2, colorType: 3, rawScanlines: palScanlines, palette: pal, trns });
  const dec3 = packReader.decodePngToRgba(png3);
  assert.deepEqual([...dec3.rgba.subarray(0, 8)], [255, 0, 0, 128, 0, 255, 0, 255]);
  assert.deepEqual([...dec3.rgba.subarray(8, 16)], [0, 0, 255, 0, 0, 0, 255, 0]);

  // 2x1 GrayAlpha (colorType 4) with filter 3 (Average)
  const gaScanlines = Buffer.from([3, 80, 200, 10, 20]); // pixel 0: [80, 200]; pixel 1: [80/2+10=50, 200/2+20=120]
  const png4 = buildCustomPng({ width: 2, height: 1, colorType: 4, rawScanlines: gaScanlines });
  const dec4 = packReader.decodePngToRgba(png4);
  assert.deepEqual([...dec4.rgba], [80, 80, 80, 200, 50, 50, 50, 120]);

  // 2x1 Gray (colorType 0)
  const gScanlines = Buffer.from([0, 33, 210]);
  const png0 = buildCustomPng({ width: 2, height: 1, colorType: 0, rawScanlines: gScanlines });
  const dec0 = packReader.decodePngToRgba(png0);
  assert.deepEqual([...dec0.rgba], [33, 33, 33, 255, 210, 210, 210, 255]);
});

test("parsePackFile parses both version 0 (0xDEADBEEF) and version 1 (PZPK) .pack files", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pzpack-test-"));
  try {
    const samplePng = packReader.encodeRgbaToPng(Buffer.from([1, 2, 3, 255, 4, 5, 6, 255]), 2, 1);

    const v0Path = path.join(tmpDir, "test_v0.pack");
    const v0Buf = Buffer.concat([
      makeInt32(1), // pageCount
      makePackString("page0"),
      makeInt32(1), // numEntries
      makeInt32(1), // bMask
      makePackString("Item_TestV0"),
      makeInt32(1), makeInt32(0), makeInt32(1), makeInt32(1),
      makeInt32(0), makeInt32(0), makeInt32(1), makeInt32(1),
      samplePng,
      Buffer.from([0xEF, 0xBE, 0xAD, 0xDE]) // -559038737 LE
    ]);
    fs.writeFileSync(v0Path, v0Buf);
    const parsedV0 = packReader.parsePackFile(v0Path);
    assert.equal(parsedV0.version, 0);
    assert.equal(parsedV0.entries.length, 1);
    assert.equal(parsedV0.entries[0].entryName, "Item_TestV0");
    assert.equal(parsedV0.pages[0].pngLen, samplePng.length);

    const v1Path = path.join(tmpDir, "test_v1.pack");
    const v1Buf = Buffer.concat([
      Buffer.from("PZPK", "ascii"),
      makeInt32(1), // version
      makeInt32(1), // pageCount
      makePackString("page1"),
      makeInt32(1), // numEntries
      makeInt32(1), // bMask
      makePackString("Item_TestV1"),
      makeInt32(0), makeInt32(0), makeInt32(2), makeInt32(1),
      makeInt32(0), makeInt32(0), makeInt32(2), makeInt32(1),
      makeInt32(samplePng.length),
      samplePng
    ]);
    fs.writeFileSync(v1Path, v1Buf);
    const parsedV1 = packReader.parsePackFile(v1Path);
    assert.equal(parsedV1.version, 1);
    assert.equal(parsedV1.entries.length, 1);
    assert.equal(parsedV1.entries[0].entryName, "Item_TestV1");
    assert.equal(parsedV1.pages[0].pngLen, samplePng.length);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("calculateNpcInventoryMetrics matches LivingNpcInventory.lua and IsoGameCharacter.getInventoryWeight()", () => {
  const emptyDefault = itemsCatalog.calculateNpcInventoryMetrics({ items: [], skills: {} });
  assert.equal(emptyDefault.strength, 5);
  assert.equal(emptyDefault.baseCarry, 13);
  assert.equal(emptyDefault.maxCarry, 13);
  assert.equal(emptyDefault.overloadCarry, 19.5);
  assert.equal(emptyDefault.carryWeight, 0);
  assert.equal(emptyDefault.overloaded, false);

  // strengthLevel overrides skills.Forca; baseCarry clamps at min 6
  const weakMetrics = itemsCatalog.calculateNpcInventoryMetrics({
    items: [],
    skills: { Forca: 9 },
    strengthLevel: -5
  });
  assert.equal(weakMetrics.baseCarry, 6);
  assert.equal(weakMetrics.maxCarry, 6);

  // Equipped 0.3x vs unequipped 1.0x + best bag selection + clamped weightReduction & cap 50 - weight
  const withBags = itemsCatalog.calculateNpcInventoryMetrics({
    skills: { Forca: 5 },
    items: [
      { name: "SmallBag", weight: 1.0, capacity: 15, weightReduction: 50, equipped: false, quantity: 1 },
      { name: "HugeOverCappedBag", weight: 10.0, capacity: 60, weightReduction: 120, equipped: true, quantity: 1 },
      { name: "Hammer", weight: 1.0, equipped: true, quantity: 2 }
    ]
  });
  // HugeOverCappedBag: cap = min(50 - 10, 60) = 40; clampedRed = 99; bagEff = 40 * 0.01 = 0.4; total = 40 + (13 - 0.4) = 52.6
  assert.equal(withBags.bestBagName, "HugeOverCappedBag");
  assert.equal(withBags.bestBagCapacity, 40);
  assert.equal(withBags.bestBagReduction, 99);
  assert.equal(withBags.maxCarry, 52.6);
  assert.equal(withBags.overloadCarry, 78.9);
  // carryWeight: 1.0*1.0 + 10.0*0.3 + 1.0*0.3*2 = 4.6
  assert.equal(withBags.carryWeight, 4.6);
  assert.equal(withBags.overloaded, false);

  // Overload boundary: maxCarry + 0.05 threshold
  const atLimit = itemsCatalog.calculateNpcInventoryMetrics({
    strengthLevel: 2, // baseCarry = 10
    items: [{ weight: 10.0, equipped: false }]
  });
  assert.equal(atLimit.maxCarry, 10);
  assert.equal(atLimit.carryWeight, 10);
  assert.equal(atLimit.overloaded, false);

  const slightlyOver = itemsCatalog.calculateNpcInventoryMetrics({
    strengthLevel: 2,
    items: [{ weight: 10.1, equipped: false }]
  });
  assert.equal(slightlyOver.carryWeight, 10.1);
  assert.equal(slightlyOver.overloaded, true);
});

test("PZ .pack and loose icons extract valid PNGs with caching and fallback", (t) => {
  assets.resetCache();
  packReader.resetCache();
  if (!assets.findPzMediaDir()) {
    t.skip("Project Zomboid media folder is not installed in a supported default location");
    return;
  }

  const axe = packReader.getIconPngBuffer("Item_Axe");
  assert.ok(Buffer.isBuffer(axe));
  assert.ok(axe.subarray(0, 8).equals(PNG_SIG));
  const axeRgba = packReader.decodePngToRgba(axe);
  assert.ok(axeRgba.width > 10 && axeRgba.height > 10);

  // .png suffix and case-insensitivity
  const axeExt = packReader.getIconPngBuffer("item_axe.png");
  assert.ok(Buffer.isBuffer(axeExt));
  assert.ok(axeExt.equals(axe));

  const athletic = packReader.getIconPngBuffer("trait_athletic");
  assert.ok(Buffer.isBuffer(athletic));
  assert.ok(athletic.subarray(0, 8).equals(PNG_SIG));

  const burglarProf = packReader.getIconPngBuffer("profession_burglar2");
  assert.ok(Buffer.isBuffer(burglarProf));
  assert.ok(burglarProf.subarray(0, 8).equals(PNG_SIG));

  // Loose PNG in media/ui/Traits/
  const burglarTrait = packReader.getIconPngBuffer("trait_burglar");
  assert.ok(Buffer.isBuffer(burglarTrait));
  assert.ok(burglarTrait.subarray(0, 8).equals(PNG_SIG));

  // Missing icon & ?fallback=1
  assert.equal(packReader.getIconPngBuffer("Definitely_Nonexistent_Icon_XYZ"), null);
  const fallbackIcon = packReader.getIconPngBuffer("Definitely_Nonexistent_Icon_XYZ", { fallback: true });
  assert.ok(Buffer.isBuffer(fallbackIcon));
  assert.ok(fallbackIcon.subarray(0, 8).equals(PNG_SIG));
});

test("PZ character catalog parses all professions, traits, perks, styles, colors, bodyLocations, and clothingItems", (t) => {
  assets.resetCache();
  charData.resetCache();
  if (!assets.findPzMediaDir()) {
    t.skip("Project Zomboid media folder is not installed in a supported default location");
    return;
  }

  const catalog = charData.getCharacterCatalog();
  assert.equal(catalog.ok, true);
  assert.equal(catalog.professions.length, 25);
  assert.equal(catalog.traits.length, 97);
  assert.equal(catalog.perks.length, 35);
  assert.equal(Object.keys(charData.DEFAULT_LIVING_SKILLS).length, 35);

  for (const perk of catalog.perks) {
    assert.ok(
      Object.prototype.hasOwnProperty.call(charData.DEFAULT_LIVING_SKILLS, perk.skillKey),
      `Perk ${perk.id} must map to DEFAULT_LIVING_SKILLS key ${perk.skillKey}`
    );
  }

  // Mutual exclusions: symmetric + grantedTraits propagation
  const athletic = catalog.traits.find((x) => x.id === "base:athletic");
  const outOfShape = catalog.traits.find((x) => x.id === "base:out of shape");
  const smoker = catalog.traits.find((x) => x.id === "base:smoker");
  const weightGain = catalog.traits.find((x) => x.id === "base:weightgain");
  assert.ok(athletic && outOfShape && smoker && weightGain);
  assert.ok(outOfShape.mutuallyExclusiveTraits.includes("base:athletic"));
  assert.ok(smoker.mutuallyExclusiveTraits.includes("base:athletic"));
  assert.ok(weightGain.mutuallyExclusiveTraits.includes("base:athletic"));
  assert.ok(athletic.mutuallyExclusiveTraits.includes("base:weightgain"));

  // Styles, palettes, bodyLocations, clothingSelection, clothingItems XML
  assert.equal(catalog.hairStyles.male.length, 42);
  assert.equal(catalog.hairStyles.female.length, 49);
  assert.equal(catalog.beardStyles.length, 9);
  assert.equal(catalog.voiceStyles.length, 8);
  assert.equal(catalog.hairColors.length, 20);
  assert.equal(catalog.skinColors.length, 5);
  assert.ok(catalog.bodyLocations.order.length > 100);
  assert.ok(catalog.bodyLocations.slots.Hat.exclusiveWith.includes("FullHat"));
  assert.ok(catalog.clothingSelection.default.Female.Pants.items.length > 0);
  assert.ok(catalog.traitClothingSelection["base:gardener"]);
  assert.ok(Object.keys(catalog.clothingItems).length > 1700);
  assert.ok(catalog.clothingItems.Apron_Black);
  assert.equal(catalog.clothingItems.Apron_Black.maleModel, "skinned/clothes/bob_apron");

  // computeSkillsFromBuild
  const burglarSkills = charData.computeSkillsFromBuild("burglar", ["base:athletic", "base:strong"]);
  assert.equal(burglarSkills.Agilidade, 2);
  assert.equal(burglarSkills.Furtividade, 2);
  assert.equal(burglarSkills.Discricao, 2);
  assert.equal(burglarSkills["Aptidao Fisica"], 9);
  assert.equal(burglarSkills.Forca, 9);

  // parkranger gets +1 PlantScavenging directly and +1 via GrantedTraits base:herbalist_prof
  const rangerSkills = charData.computeSkillsFromBuild("parkranger", []);
  assert.equal(rangerSkills.Coleta, 2);

  // weak = -5 Strength => 5 - 5 = 0; unfit = -4 Fitness => 5 - 4 = 1
  const weakSkills = charData.computeSkillsFromBuild("unemployed", ["weak", "unfit"]);
  assert.equal(weakSkills.Forca, 0);
  assert.equal(weakSkills["Aptidao Fisica"], 1);
});

test("PZ items catalog parses all ~5,106 items with PTBR names and supports calculateNpcInventoryMetrics", (t) => {
  assets.resetCache();
  itemsCatalog.resetCache();
  if (!assets.findPzMediaDir()) {
    t.skip("Project Zomboid media folder is not installed in a supported default location");
    return;
  }

  const catalog = itemsCatalog.getItemsCatalog();
  assert.equal(catalog.ok, true);
  assert.ok(catalog.items.length >= 5100, `Expected ~5106 items, got ${catalog.items.length}`);

  const axe = itemsCatalog.getItemByFullType("Base.Axe");
  assert.ok(axe);
  assert.equal(axe.name, "Machado de Bombeiro");
  assert.equal(axe.icon, "Item_Axe");
  assert.equal(axe.weight, 3);

  // HydrationBackpack has item Capacity=12 AND nested FluidContainer Capacity=2.0
  const hydro = itemsCatalog.getItemByFullType("Base.Bag_HydrationBackpack");
  assert.ok(hydro);
  assert.equal(hydro.capacity, 12);
  assert.equal(hydro.weightReduction, 85);
  assert.equal(hydro.canBeEquipped, "Back");
  assert.equal(hydro.stats.fluidCapacity, 2);

  const metrics = itemsCatalog.calculateNpcInventoryMetrics({
    skills: { Forca: 5 },
    items: [
      { fullType: "Base.Bag_BigHikingBag", equipped: true, quantity: 1 },
      { fullType: "Base.Axe", equipped: false, quantity: 2 }
    ]
  });
  assert.equal(metrics.bestBagFullType, "Base.Bag_BigHikingBag");
  assert.equal(metrics.maxCarry, 30.6);
  assert.equal(metrics.carryWeight, 6.5); // 1.5*0.3 + 3*2 = 6.45 -> rounded 6.5
  assert.equal(metrics.overloaded, false);
});

test("routes/pz-assets serves catalog, items, icons, clothing models, textures, and weight calculations safely", async (t) => {
  assets.resetCache();
  packReader.resetCache();
  charData.resetCache();
  itemsCatalog.resetCache();
  if (!assets.findPzMediaDir()) {
    t.skip("Project Zomboid media folder is not installed in a supported default location");
    return;
  }

  const charRes = await invokeRoute("GET", "/api/pz/character-catalog");
  assert.equal(charRes.handled, true);
  assert.equal(charRes.status, 200);
  const charJson = JSON.parse(charRes.body.toString("utf8"));
  assert.equal(charJson.professions.length, 25);
  assert.equal(charJson.traits.length, 97);
  assert.ok(charJson.hairStyles.male.find((h) => h.id === "Short")?.alternate?.default);

  const catalogAliasRes = await invokeRoute("GET", "/api/pz/catalog");
  assert.equal(catalogAliasRes.status, 200);
  const catalogAliasJson = JSON.parse(catalogAliasRes.body.toString("utf8"));
  assert.equal(catalogAliasJson.professions.length, 25);
  assert.ok(catalogAliasJson.traitClothingDefinitions.gardener);

  const allItemsRes = await invokeRoute("GET", "/api/pz/items");
  assert.equal(allItemsRes.status, 200);
  const allItemsJson = JSON.parse(allItemsRes.body.toString("utf8"));
  assert.ok(allItemsJson.items.length >= 5100);
  assert.ok(allItemsJson.categories.length > 50);
  assert.equal(allItemsJson.itemTypes.length, 15);

  const filteredRes = await invokeRoute("GET", "/api/pz/items?q=Machado&itemType=weapon");
  assert.equal(filteredRes.status, 200);
  const filteredJson = JSON.parse(filteredRes.body.toString("utf8"));
  assert.ok(filteredJson.items.some((i) => i.fullType === "Base.Axe"));

  const iconRes = await invokeRoute("GET", "/api/pz/icon/Item_Axe");
  assert.equal(iconRes.status, 200);
  assert.equal(iconRes.headers["Content-Type"], "image/png");
  assert.ok(iconRes.body.subarray(0, 8).equals(PNG_SIG));

  const fallbackIconRes = await invokeRoute("GET", "/api/pz/icon/NonExistent_Icon_123?fallback=1");
  assert.equal(fallbackIconRes.status, 200);
  assert.ok(fallbackIconRes.body.subarray(0, 8).equals(PNG_SIG));

  const missingIconRes = await invokeRoute("GET", "/api/pz/icon/NonExistent_Icon_123");
  assert.equal(missingIconRes.status, 404);

  const modelRes = await invokeRoute("GET", `/api/pz/clothing-model?path=${encodeURIComponent("Skinned/Clothes/Bob_Apron.X")}`);
  assert.equal(modelRes.status, 200);
  assert.equal(modelRes.headers["Content-Type"], "application/octet-stream");
  assert.ok(modelRes.body.length > 100);

  const badModelRes = await invokeRoute("GET", `/api/pz/clothing-model?path=${encodeURIComponent("../../package.json")}`);
  assert.equal(badModelRes.status, 400);

  const nonXModelRes = await invokeRoute("GET", `/api/pz/clothing-model?path=${encodeURIComponent("Skinned/Clothes/Bob_Apron.png")}`);
  assert.equal(nonXModelRes.status, 400);

  const texRes = await invokeRoute("GET", "/api/pz/texture/clothes/apron/apron_black");
  assert.equal(texRes.status, 200);
  assert.equal(texRes.headers["Content-Type"], "image/png");
  assert.ok(texRes.body.subarray(0, 8).equals(PNG_SIG));

  const texFallbackRes = await invokeRoute("GET", "/api/pz/texture/MaleBody02a.png");
  assert.equal(texFallbackRes.status, 200);
  assert.ok(texFallbackRes.body.subarray(0, 8).equals(PNG_SIG));

  const badTexRes = await invokeRoute("GET", "/api/pz/texture/%2e%2e%2fconfig.json");
  assert.equal(badTexRes.status, 400);
  assert.equal(handlePzAssetsRoutes.resolveTextureRequest(assets.findPzMediaDir(), "../config.json").status, 400);

  const weightRes = await invokeRoute("POST", "/api/pz/calculate-weight", {
    skills: { Forca: 7 },
    items: [{ fullType: "Base.Axe", equipped: true, quantity: 1 }]
  });
  assert.equal(weightRes.status, 200);
  const weightJson = JSON.parse(weightRes.body.toString("utf8"));
  assert.equal(weightJson.ok, true);
  assert.equal(weightJson.baseCarry, 15);
  assert.equal(weightJson.carryWeight, 0.9);
  assert.equal(weightJson.carriedWeight, 0.9);
  assert.equal(weightJson.overloaded, false);

  const weightAliasRes = await invokeRoute("POST", "/api/pz/calculate-weight", {
    strength: 7,
    inventory: [{ fullType: "Base.Axe", equipped: true, quantity: 1 }]
  });
  assert.equal(weightAliasRes.status, 200);
  assert.equal(JSON.parse(weightAliasRes.body.toString("utf8")).carriedWeight, 0.9);
});
