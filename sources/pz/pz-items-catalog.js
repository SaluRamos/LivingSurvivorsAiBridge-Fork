/**
 * Catálogo completo de itens do Project Zomboid Build 42 (media/scripts/generated/items/*.txt)
 * com resolução de nomes/categorias/tooltips em PT-BR e cálculo exato de carga/mochila
 * compatível com LivingNpcInventory.lua e IsoGameCharacter.getInventoryWeight().
 */

const fs = require("fs");
const path = require("path");
const { findPzMediaDir } = require("../pz-animation-assets");

const BODY_LOCATION_CANONICAL = new Map([
  "AmmoStrap", "AnkleHolster", "Back", "Bandage", "BathRobe", "BellyButton",
  "Belt", "BeltExtra", "BodyCostume", "Boilersuit", "Calf_Left", "Calf_Left_Texture",
  "Calf_Right", "Calf_Right_Texture", "Codpiece", "Cuirass", "Dress", "Ears",
  "EarTop", "Elbow_Left", "Elbow_Right", "Eyes", "FannyPackBack", "FannyPackFront",
  "ForeArm_Left", "ForeArm_Right", "FullHat", "FullRobe", "FullSuit",
  "FullSuitHead", "FullSuitHeadSCBA", "FullTop", "Gaiter_Left", "Gaiter_Right",
  "Gorget", "Hands", "HandsLeft", "HandsRight", "Hat", "Jacket", "Jacket_Bulky",
  "Jacket_Down", "JacketHat", "JacketHat_Bulky", "JacketSuit", "Jersey",
  "Knee_Left", "Knee_Right", "Left_MiddleFinger", "Left_RingFinger", "LeftArm",
  "LeftEye", "LeftWrist", "Legs1", "Legs5", "LongDress", "LongSkirt",
  "MakeUp_Eyes", "MakeUp_EyesShadow", "MakeUp_FullFace", "MakeUp_Lips", "Mask",
  "MaskEyes", "MaskFull", "Neck", "Neck_Texture", "Necklace", "Necklace_Long",
  "Nose", "Pants", "Pants_Skinny", "PantsExtra", "Right_MiddleFinger",
  "Right_RingFinger", "RightArm", "RightEye", "RightWrist", "Satchel", "Scarf",
  "SCBA", "SCBAnotank", "Shirt", "Shoes", "ShortPants", "ShortSleeveShirt",
  "ShortsShort", "ShoulderHolster", "ShoulderpadLeft", "ShoulderpadRight",
  "Skirt", "Socks", "SportShoulderpad", "SportShoulderpadOnTop", "Sweater",
  "SweaterHat", "Tail", "TankTop", "Thigh_Left", "Thigh_Right", "Torso1Legs1",
  "Torso1", "TorsoExtra", "TorsoExtraVest", "TorsoExtraVestBullet", "Tshirt",
  "Underwear", "UnderwearBottom", "UnderwearExtra1", "UnderwearExtra2",
  "UnderwearTop", "VestTexture", "Webbing", "Wound", "ZedDmg"
].map((name) => [name.toLowerCase(), name]));

const NUMERIC_STAT_KEYS = [
  ["MinDamage", "minDamage"],
  ["MaxDamage", "maxDamage"],
  ["MinRange", "minRange"],
  ["MaxRange", "maxRange"],
  ["MinAngle", "minAngle"],
  ["CriticalChance", "criticalChance"],
  ["CritDmgMultiplier", "critDmgMultiplier"],
  ["BaseSpeed", "baseSpeed"],
  ["ConditionMax", "conditionMax"],
  ["ConditionLowerChanceOneIn", "conditionLowerChanceOneIn"],
  ["DoorDamage", "doorDamage"],
  ["TreeDamage", "treeDamage"],
  ["WeaponLength", "weaponLength"],
  ["KnockdownMod", "knockdownMod"],
  ["PushBackMod", "pushBackMod"],
  ["MaxHitcount", "maxHitcount"],
  ["ClipSize", "clipSize"],
  ["MaxAmmo", "maxAmmo"],
  ["SoundRadius", "soundRadius"],
  ["SoundVolume", "soundVolume"],
  ["HungerChange", "hungerChange"],
  ["ThirstChange", "thirstChange"],
  ["Calories", "calories"],
  ["Carbohydrates", "carbohydrates"],
  ["Proteins", "proteins"],
  ["Lipids", "lipids"],
  ["DaysFresh", "daysFresh"],
  ["DaysTotallyRotten", "daysTotallyRotten"],
  ["UnhappyChange", "unhappyChange"],
  ["BoredomChange", "boredomChange"],
  ["StressChange", "stressChange"],
  ["FatigueChange", "fatigueChange"],
  ["EnduranceChange", "enduranceChange"],
  ["BiteDefense", "biteDefense"],
  ["ScratchDefense", "scratchDefense"],
  ["BulletDefense", "bulletDefense"],
  ["Insulation", "insulation"],
  ["WindResistance", "windResistance"],
  ["WaterResistance", "waterResistance"],
  ["CombatSpeedModifier", "combatSpeedModifier"],
  ["RunSpeedModifier", "runSpeedModifier"],
  ["NeckProtectionModifier", "neckProtectionModifier"],
  ["DiscomfortModifier", "discomfortModifier"],
  ["VisionModifier", "visionModifier"],
  ["HearingModifier", "hearingModifier"],
  ["BandagePower", "bandagePower"],
  ["ReduceInfectionPower", "reduceInfectionPower"],
  ["AlcoholPower", "alcoholPower"],
  ["UseDelta", "useDelta"],
  ["LvlSkillTrained", "lvlSkillTrained"],
  ["NumLevelsTrained", "numLevelsTrained"],
  ["NumberOfPages", "numberOfPages"],
  ["MinChannel", "minChannel"],
  ["MaxChannel", "maxChannel"],
  ["TransmitRange", "transmitRange"],
  ["RainFactor", "rainFactor"],
  ["LightStrength", "lightStrength"],
  ["LightDistance", "lightDistance"]
];

const BOOLEAN_STAT_KEYS = [
  ["TwoHandWeapon", "twoHandWeapon"],
  ["RequiresEquippedBothHands", "requiresEquippedBothHands"],
  ["IsAimedFirearm", "isAimedFirearm"],
  ["IsAimedHandWeapon", "isAimedHandWeapon"],
  ["AlwaysKnockdown", "alwaysKnockdown"],
  ["IsCookable", "isCookable"],
  ["CannedFood", "cannedFood"],
  ["Alcoholic", "alcoholic"],
  ["CanHaveHoles", "canHaveHoles"],
  ["CanBandage", "canBandage"],
  ["Medical", "medical"],
  ["CanStoreWater", "canStoreWater"],
  ["IsWaterSource", "isWaterSource"],
  ["TwoWay", "twoWay"],
  ["UsesBattery", "usesBattery"]
];

const STRING_STAT_KEYS = [
  ["SubCategory", "subCategory"],
  ["DamageCategory", "damageCategory"],
  ["AmmoType", "ammoType"],
  ["MagazineType", "magazineType"],
  ["FoodType", "foodType"],
  ["FabricType", "fabricType"],
  ["SkillTrained", "skillTrained"],
  ["ReadType", "readType"],
  ["AttachmentType", "attachmentType"]
];

const LIST_STAT_KEYS = [
  ["Categories", "categories"],
  ["Tags", "tags"],
  ["LearnedRecipes", "learnedRecipes"],
  ["AttachmentsProvided", "attachmentsProvided"],
  ["BloodLocation", "bloodLocation"]
];

let cachedCatalog = null;

function readJsonFileSafe(filePath) {
  try {
    const raw = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function loadTranslations(mediaDir) {
  const ptbrDir = path.join(mediaDir, "lua", "shared", "Translate", "PTBR");
  const enDir = path.join(mediaDir, "lua", "shared", "Translate", "EN");
  return {
    ptbrItemName: readJsonFileSafe(path.join(ptbrDir, "ItemName.json")),
    enItemName: readJsonFileSafe(path.join(enDir, "ItemName.json")),
    ptbrIgui: readJsonFileSafe(path.join(ptbrDir, "IG_UI.json")),
    enIgui: readJsonFileSafe(path.join(enDir, "IG_UI.json")),
    ptbrTooltip: readJsonFileSafe(path.join(ptbrDir, "Tooltip.json")),
    enTooltip: readJsonFileSafe(path.join(enDir, "Tooltip.json"))
  };
}

function tr(primary, fallback, key, defaultVal = "") {
  if (!key) return defaultVal;
  if (Object.prototype.hasOwnProperty.call(primary, key)) return primary[key];
  if (Object.prototype.hasOwnProperty.call(fallback, key)) return fallback[key];
  return defaultVal || key;
}

function normalizeBodyLocation(rawValue) {
  if (!rawValue) return null;
  const stripped = String(rawValue).trim().replace(/^base:/i, "");
  if (!stripped) return null;
  return BODY_LOCATION_CANONICAL.get(stripped.toLowerCase()) || stripped;
}

function normalizeIconName(rawIcon) {
  const clean = String(rawIcon || "").trim();
  if (!clean || clean.toLowerCase() === "none") return null;
  return clean.startsWith("Item_") ? clean : `Item_${clean}`;
}

function parseOptionalNumber(rawValue) {
  if (rawValue === undefined || rawValue === null || rawValue === "") return null;
  const num = Number(String(rawValue).trim());
  return Number.isFinite(num) ? num : null;
}

function buildItemStats(props, nestedFluid) {
  const stats = {};
  for (const [srcKey, dstKey] of NUMERIC_STAT_KEYS) {
    const val = parseOptionalNumber(props[srcKey]);
    if (val !== null) stats[dstKey] = val;
  }
  for (const [srcKey, dstKey] of BOOLEAN_STAT_KEYS) {
    if (props[srcKey] !== undefined) {
      stats[dstKey] = String(props[srcKey]).trim().toLowerCase() === "true";
    }
  }
  for (const [srcKey, dstKey] of STRING_STAT_KEYS) {
    if (props[srcKey]) stats[dstKey] = String(props[srcKey]).trim();
  }
  for (const [srcKey, dstKey] of LIST_STAT_KEYS) {
    if (props[srcKey]) {
      stats[dstKey] = String(props[srcKey])
        .split(";")
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }
  if (nestedFluid && nestedFluid.capacity !== null) {
    stats.fluidCapacity = nestedFluid.capacity;
  }
  return stats;
}

/**
 * Faz o parse de um arquivo .txt de itens do PZ respeitando blocos aninhados
 * (como `component FluidContainer { Capacity = 2.0, ... }`) para não contaminar
 * a propriedade `Capacity` do item principal.
 * @param {string} text
 * @returns {Array<{ moduleName: string, scriptName: string, props: Record<string, string>, nestedFluid: object|null }>}
 */
function parseItemsScriptText(text) {
  const items = [];
  let moduleName = "Base";
  let i = 0;
  let depth = 0;

  while (i < text.length) {
    const ch = text[i];

    // Ignorar comentários /* ... */ ou // ...
    if (ch === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end === -1 ? text.length : end + 2;
      continue;
    }
    if (ch === "/" && text[i + 1] === "/") {
      const end = text.indexOf("\n", i + 2);
      i = end === -1 ? text.length : end + 1;
      continue;
    }

    if (depth === 0 && /^module\s+/.test(text.slice(i, i + 32))) {
      const modMatch = text.slice(i, i + 128).match(/^module\s+([A-Za-z0-9_.-]+)/);
      if (modMatch) {
        moduleName = modMatch[1].trim();
        i += modMatch[0].length;
        continue;
      }
    }

    if (depth === 1 && /^item\s+/.test(text.slice(i, i + 32))) {
      const braceIdx = text.indexOf("{", i);
      if (braceIdx !== -1) {
        const header = text.slice(i + 4, braceIdx).trim();
        const scriptName = header.split(/\s+/)[0];
        i = braceIdx + 1;
        depth = 2;

        let topLevelBuf = "";
        let nestedFluidBuf = "";
        let capturingFluid = false;
        let fluidDepth = 0;

        while (i < text.length && depth > 1) {
          const c = text[i];
          if (c === "{") {
            const tail = topLevelBuf.slice(-48);
            if (depth === 2 && /component\s+FluidContainer\s*$/i.test(tail)) {
              capturingFluid = true;
              fluidDepth = depth + 1;
            }
            depth++;
            i++;
            continue;
          }
          if (c === "}") {
            depth--;
            if (capturingFluid && depth < fluidDepth) {
              capturingFluid = false;
            }
            i++;
            continue;
          }
          if (depth === 2) {
            topLevelBuf += c;
          } else if (capturingFluid && depth === fluidDepth) {
            nestedFluidBuf += c;
          }
          i++;
        }

        const props = {};
        for (const line of topLevelBuf.split(/\r?\n/)) {
          const eqIdx = line.indexOf("=");
          if (eqIdx <= 0) continue;
          const k = line.slice(0, eqIdx).trim();
          const v = line.slice(eqIdx + 1).replace(/,\s*$/, "").trim();
          if (k && v !== "") props[k] = v;
        }

        let nestedFluid = null;
        if (nestedFluidBuf) {
          const capMatch = nestedFluidBuf.match(/\bCapacity\s*=\s*([^,\r\n]+)/);
          nestedFluid = {
            capacity: capMatch ? parseOptionalNumber(capMatch[1]) : null
          };
        }

        if (scriptName) {
          items.push({ moduleName, scriptName, props, nestedFluid });
        }
        continue;
      }
    }

    if (ch === "{") depth++;
    else if (ch === "}") depth = Math.max(0, depth - 1);
    i++;
  }

  return items;
}

function normalizeTextForSearch(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function buildItemsCatalog(mediaDir) {
  const itemsDir = path.join(mediaDir, "scripts", "generated", "items");
  const trans = loadTranslations(mediaDir);
  const files = fs.readdirSync(itemsDir).filter((f) => f.toLowerCase().endsWith(".txt")).sort();

  const items = [];
  const byFullType = new Map();
  const categoryMap = new Map();
  const itemTypeMap = new Map();

  for (const fileName of files) {
    const rawText = fs.readFileSync(path.join(itemsDir, fileName), "utf8");
    const parsedEntries = parseItemsScriptText(rawText);

    for (const { moduleName, scriptName, props, nestedFluid } of parsedEntries) {
      const fullType = `${moduleName}.${scriptName}`;
      const resolvedDisplayName = tr(trans.ptbrItemName, trans.enItemName, fullType, scriptName);
      const displayCategory = String(props.DisplayCategory || "Generic").trim();
      const displayCategoryLabel = tr(
        trans.ptbrIgui,
        trans.enIgui,
        `IGUI_ItemCat_${displayCategory}`,
        displayCategory
      );
      const rawItemType = String(props.ItemType || "base:normal").trim();
      const itemType = rawItemType.replace(/^base:/i, "");

      const weight = parseOptionalNumber(props.Weight);
      const weightVal = weight !== null ? Math.max(0, weight) : 1.0;
      const weightEmpty = parseOptionalNumber(props.WeightEmpty);
      const capacity = parseOptionalNumber(props.Capacity) ?? 0;
      const weightReduction = parseOptionalNumber(props.WeightReduction) ?? 0;

      const iconsForTexture = props.IconsForTexture
        ? props.IconsForTexture.split(";").map((s) => normalizeIconName(s)).filter(Boolean)
        : [];
      const icon = normalizeIconName(props.Icon) || iconsForTexture[0] || null;

      const bodyLocation = normalizeBodyLocation(props.BodyLocation);
      const canBeEquipped = normalizeBodyLocation(props.CanBeEquipped);
      const clothingItem = props.ClothingItem ? String(props.ClothingItem).trim() : null;
      const tooltipKey = props.Tooltip ? String(props.Tooltip).trim() : "";
      const tooltip = tooltipKey
        ? tr(trans.ptbrTooltip, trans.enTooltip, tooltipKey, tooltipKey)
        : null;
      const hidden = String(props.hidden || "").trim().toLowerCase() === "true";
      const stats = buildItemStats(props, nestedFluid);

      const entry = {
        fullType,
        scriptName,
        name: resolvedDisplayName,
        displayName: resolvedDisplayName,
        displayCategory,
        displayCategoryLabel,
        displayCategoryPtbr: displayCategoryLabel,
        itemType,
        rawItemType,
        weight: weightVal,
        weightEmpty,
        capacity,
        weightReduction,
        icon,
        iconsForTexture,
        bodyLocation,
        canBeEquipped,
        clothingItem,
        tooltip,
        hidden,
        stats
      };

      items.push(entry);
      byFullType.set(fullType.toLowerCase(), entry);

      const catEntry = categoryMap.get(displayCategory) || {
        id: displayCategory,
        label: displayCategoryLabel,
        count: 0
      };
      catEntry.count += 1;
      categoryMap.set(displayCategory, catEntry);

      const typeEntry = itemTypeMap.get(itemType) || {
        id: itemType,
        raw: rawItemType,
        count: 0
      };
      typeEntry.count += 1;
      itemTypeMap.set(itemType, typeEntry);
    }
  }

  const categories = [...categoryMap.values()].sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
  const itemTypes = [...itemTypeMap.values()].sort((a, b) => a.id.localeCompare(b.id));

  return {
    ok: true,
    mediaDir,
    items,
    categories,
    itemTypes,
    byFullType
  };
}

/**
 * Retorna o catálogo completo de itens do Project Zomboid Build 42.
 * @returns {object}
 */
function getItemsCatalog() {
  const mediaDir = findPzMediaDir();
  if (!mediaDir) {
    return {
      ok: false,
      mediaDir: null,
      items: [],
      categories: [],
      itemTypes: [],
      error: "Não encontrei a pasta media do Project Zomboid. Defina PZ_GAME_MEDIA_DIR com o caminho local da pasta media."
    };
  }
  if (!cachedCatalog || cachedCatalog.mediaDir !== mediaDir) {
    cachedCatalog = buildItemsCatalog(mediaDir);
  }
  return {
    ok: true,
    items: cachedCatalog.items,
    categories: cachedCatalog.categories,
    itemTypes: cachedCatalog.itemTypes
  };
}

function getItemByFullType(fullType) {
  if (!fullType) return null;
  const catalog = getItemsCatalog();
  if (!catalog.ok || !cachedCatalog) return null;
  return cachedCatalog.byFullType.get(String(fullType).trim().toLowerCase()) || null;
}

/**
 * Filtra itens do catálogo por query, categoria, itemType ou fullType.
 * @param {{ q?: string, category?: string, itemType?: string, fullType?: string }} [filters]
 * @returns {object}
 */
function searchItems(filters = {}) {
  const catalog = getItemsCatalog();
  if (!catalog.ok) return catalog;

  const fullTypeFilter = String(filters.fullType || "").trim().toLowerCase();
  const categoryFilter = String(filters.category || "").trim().toLowerCase();
  const itemTypeFilter = String(filters.itemType || "").trim().toLowerCase().replace(/^base:/, "");
  const queryNorm = normalizeTextForSearch(filters.q || "");

  let filtered = catalog.items;

  if (fullTypeFilter) {
    filtered = filtered.filter((item) => item.fullType.toLowerCase() === fullTypeFilter);
  }
  if (categoryFilter) {
    filtered = filtered.filter((item) =>
      item.displayCategory.toLowerCase() === categoryFilter ||
      item.displayCategoryLabel.toLowerCase() === categoryFilter
    );
  }
  if (itemTypeFilter) {
    filtered = filtered.filter((item) => item.itemType.toLowerCase() === itemTypeFilter);
  }
  if (queryNorm) {
    filtered = filtered.filter((item) => {
      const hay = normalizeTextForSearch(
        `${item.name} ${item.fullType} ${item.displayCategoryLabel} ${item.tooltip || ""}`
      );
      return hay.includes(queryNorm);
    });
  }

  return {
    ok: true,
    total: catalog.items.length,
    count: filtered.length,
    categories: catalog.categories,
    itemTypes: catalog.itemTypes,
    items: filtered
  };
}

function roundTenth(value) {
  return Math.floor(value * 10 + 0.5 + 1e-9) / 10;
}

/**
 * Calcula capacidade máxima, sobrecarga e peso carregado do NPC com a lógica
 * exata de LivingNpcInventory.lua + IsoGameCharacter.getInventoryWeight().
 * @param {{ items?: Array<object>, skills?: Record<string, number>, strengthLevel?: number }} [params]
 * @returns {object}
 */
function calculateNpcInventoryMetrics({ items = [], skills = {}, strengthLevel } = {}) {
  let strength = 5;
  if (strengthLevel !== undefined && strengthLevel !== null && strengthLevel !== "" && Number.isFinite(Number(strengthLevel))) {
    strength = Number(strengthLevel);
  } else if (skills && skills.Forca !== undefined && skills.Forca !== null && skills.Forca !== "" && Number.isFinite(Number(skills.Forca))) {
    strength = Number(skills.Forca);
  }

  const baseCarry = Math.max(6, 8 + strength);
  let bestTotal = baseCarry;
  let bestBagName = null;
  let bestBagFullType = null;
  let bestBagCapacity = 0;
  let bestBagReduction = 0;
  let carryWeightRaw = 0;

  const list = Array.isArray(items) ? items : [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;

    const quantity = entry.quantity === undefined || entry.quantity === null
      ? 1
      : Math.max(0, Number(entry.quantity) || 0);
    if (quantity <= 0) continue;

    const catalogItem = entry.fullType ? getItemByFullType(entry.fullType) : null;
    const itemWeight = Number.isFinite(Number(entry.weight))
      ? Math.max(0, Number(entry.weight))
      : (catalogItem ? catalogItem.weight : 0);

    const encMult = entry.equipped ? 0.3 : 1.0;
    carryWeightRaw += itemWeight * encMult * quantity;

    const rawCap = Number.isFinite(Number(entry.capacity))
      ? Number(entry.capacity)
      : (catalogItem ? catalogItem.capacity : 0);
    const rawRed = Number.isFinite(Number(entry.weightReduction))
      ? Number(entry.weightReduction)
      : (catalogItem ? catalogItem.weightReduction : 0);

    if (rawCap > 0) {
      const cap = Math.min(50 - itemWeight, rawCap);
      if (cap > 0) {
        const clampedRed = Math.max(0, Math.min(99, rawRed));
        const bagEffectiveWeight = cap * (1 - clampedRed / 100);
        const totalCarry = cap + (baseCarry - bagEffectiveWeight);
        if (totalCarry > bestTotal) {
          bestTotal = totalCarry;
          bestBagCapacity = cap;
          bestBagReduction = clampedRed;
          bestBagName = entry.name || entry.displayName || catalogItem?.name || entry.fullType || "Mochila";
          bestBagFullType = catalogItem?.fullType || entry.fullType || null;
        }
      }
    }
  }

  const maxCarry = roundTenth(bestTotal);
  const overloadCarry = roundTenth(bestTotal * 1.5);
  const carryWeight = roundTenth(carryWeightRaw);
  const overloaded = carryWeight > (maxCarry + 0.05);

  return {
    strength,
    baseCarry,
    maxCarry,
    overloadCarry,
    carryWeight,
    carriedWeight: carryWeight,
    overloaded,
    bestBagName,
    bestBagFullType,
    bestBagCapacity,
    bestBagReduction
  };
}

function resetCache() {
  cachedCatalog = null;
}

module.exports = {
  parseItemsScriptText,
  getItemsCatalog,
  getItemByFullType,
  searchItems,
  calculateNpcInventoryMetrics,
  resetCache
};
