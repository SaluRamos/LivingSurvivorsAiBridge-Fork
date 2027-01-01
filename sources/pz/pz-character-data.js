/**
 * Parser completo de dados de criação e customização de personagens do Project Zomboid Build 42:
 * profissões, traços (com exclusões mútuas simétricas/transitivas), 35 perks mapeados para
 * LivingSurvivorData.DEFAULT_SKILLS, estilos de cabelo/barba/voz, paletas, BodyLocations,
 * definições de roupas e XMLs de clothingItems.
 */

const fs = require("fs");
const path = require("path");
const { findPzMediaDir } = require("../pz-animation-assets");

const DEFAULT_LIVING_SKILLS = Object.freeze({
  "Abate": 0,
  "Agricultura": 0,
  "Cuidados com Animais": 0,
  "Pontaria": 0,
  "Recarga": 0,
  "Contundentes Curtos": 0,
  "Contundentes Longos": 0,
  "Lancas": 0,
  "Laminas Curtas": 0,
  "Laminas Longas": 0,
  "Machados": 0,
  "Manutencao": 0,
  "Alvenaria": 0,
  "Carpintaria": 0,
  "Ceramica": 0,
  "Costura": 0,
  "Culinaria": 0,
  "Eletrica": 0,
  "Entalhamento": 0,
  "Ferraria": 0,
  "Lascamento": 0,
  "Mecanica": 0,
  "Soldagem": 0,
  "Vidraria": 0,
  "Agilidade": 0,
  "Aptidao Fisica": 5,
  "Corrida": 0,
  "Discricao": 0,
  "Forca": 5,
  "Furtividade": 0,
  "Armadilhas": 0,
  "Coleta": 0,
  "Pesca": 0,
  "Primeiros Socorros": 0,
  "Rastreamento": 0
});

const PERK_DEFINITIONS = Object.freeze([
  // Agricultura
  { id: "Butchering", skillKey: "Abate", category: "FarmingCategory", categoryIguiKey: "IGUI_perks_FarmingCategory", iguiKey: "IGUI_perks_Butchering" },
  { id: "Farming", skillKey: "Agricultura", category: "FarmingCategory", categoryIguiKey: "IGUI_perks_FarmingCategory", iguiKey: "IGUI_perks_Farming" },
  { id: "Husbandry", skillKey: "Cuidados com Animais", category: "FarmingCategory", categoryIguiKey: "IGUI_perks_FarmingCategory", iguiKey: "IGUI_perks_Husbandry" },
  // Combate - Armas de Fogo
  { id: "Aiming", skillKey: "Pontaria", category: "Firearm", categoryIguiKey: "IGUI_perks_CombatFirearms", iguiKey: "IGUI_perks_Aiming" },
  { id: "Reloading", skillKey: "Recarga", category: "Firearm", categoryIguiKey: "IGUI_perks_CombatFirearms", iguiKey: "IGUI_perks_Reloading" },
  // Combate - Corpo a Corpo
  { id: "SmallBlunt", skillKey: "Contundentes Curtos", category: "Combat", categoryIguiKey: "IGUI_perks_CombatMelee", iguiKey: "IGUI_perks_SmallBlunt" },
  { id: "Blunt", skillKey: "Contundentes Longos", category: "Combat", categoryIguiKey: "IGUI_perks_CombatMelee", iguiKey: "IGUI_perks_Blunt" },
  { id: "Spear", skillKey: "Lancas", category: "Combat", categoryIguiKey: "IGUI_perks_CombatMelee", iguiKey: "IGUI_perks_Spear" },
  { id: "SmallBlade", skillKey: "Laminas Curtas", category: "Combat", categoryIguiKey: "IGUI_perks_CombatMelee", iguiKey: "IGUI_perks_SmallBlade" },
  { id: "LongBlade", skillKey: "Laminas Longas", category: "Combat", categoryIguiKey: "IGUI_perks_CombatMelee", iguiKey: "IGUI_perks_LongBlade" },
  { id: "Axe", skillKey: "Machados", category: "Combat", categoryIguiKey: "IGUI_perks_CombatMelee", iguiKey: "IGUI_perks_Axe" },
  { id: "Maintenance", skillKey: "Manutencao", category: "Combat", categoryIguiKey: "IGUI_perks_CombatMelee", iguiKey: "IGUI_perks_Maintenance" },
  // Fabricacao
  { id: "Masonry", skillKey: "Alvenaria", category: "Crafting", categoryIguiKey: "IGUI_perks_Crafting", iguiKey: "IGUI_perks_Masonry" },
  { id: "Woodwork", skillKey: "Carpintaria", category: "Crafting", categoryIguiKey: "IGUI_perks_Crafting", iguiKey: "IGUI_perks_Carpentry" },
  { id: "Pottery", skillKey: "Ceramica", category: "Crafting", categoryIguiKey: "IGUI_perks_Crafting", iguiKey: "IGUI_perks_Pottery" },
  { id: "Tailoring", skillKey: "Costura", category: "Crafting", categoryIguiKey: "IGUI_perks_Crafting", iguiKey: "IGUI_perks_Tailoring" },
  { id: "Cooking", skillKey: "Culinaria", category: "Crafting", categoryIguiKey: "IGUI_perks_Crafting", iguiKey: "IGUI_perks_Cooking" },
  { id: "Electricity", skillKey: "Eletrica", category: "Crafting", categoryIguiKey: "IGUI_perks_Crafting", iguiKey: "IGUI_perks_Electricity" },
  { id: "Carving", skillKey: "Entalhamento", category: "Crafting", categoryIguiKey: "IGUI_perks_Crafting", iguiKey: "IGUI_perks_Carving" },
  { id: "Blacksmith", skillKey: "Ferraria", category: "Crafting", categoryIguiKey: "IGUI_perks_Crafting", iguiKey: "IGUI_perks_Blacksmith" },
  { id: "FlintKnapping", skillKey: "Lascamento", category: "Crafting", categoryIguiKey: "IGUI_perks_Crafting", iguiKey: "IGUI_perks_FlintKnapping" },
  { id: "Mechanics", skillKey: "Mecanica", category: "Crafting", categoryIguiKey: "IGUI_perks_Crafting", iguiKey: "IGUI_perks_Mechanics" },
  { id: "MetalWelding", skillKey: "Soldagem", category: "Crafting", categoryIguiKey: "IGUI_perks_Crafting", iguiKey: "IGUI_perks_MetalWelding" },
  { id: "Glassmaking", skillKey: "Vidraria", category: "Crafting", categoryIguiKey: "IGUI_perks_Crafting", iguiKey: "IGUI_perks_Glassmaking" },
  // Fisica
  { id: "Nimble", skillKey: "Agilidade", category: "PhysicalCategory", categoryIguiKey: "IGUI_perks_PhysicalCategory", iguiKey: "IGUI_perks_Nimble" },
  { id: "Fitness", skillKey: "Aptidao Fisica", category: "PhysicalCategory", categoryIguiKey: "IGUI_perks_PhysicalCategory", iguiKey: "IGUI_perks_Fitness" },
  { id: "Sprinting", skillKey: "Corrida", category: "PhysicalCategory", categoryIguiKey: "IGUI_perks_PhysicalCategory", iguiKey: "IGUI_perks_Sprinting" },
  { id: "Lightfoot", skillKey: "Discricao", category: "PhysicalCategory", categoryIguiKey: "IGUI_perks_PhysicalCategory", iguiKey: "IGUI_perks_Lightfooted" },
  { id: "Strength", skillKey: "Forca", category: "PhysicalCategory", categoryIguiKey: "IGUI_perks_PhysicalCategory", iguiKey: "IGUI_perks_Strength" },
  { id: "Sneak", skillKey: "Furtividade", category: "PhysicalCategory", categoryIguiKey: "IGUI_perks_PhysicalCategory", iguiKey: "IGUI_perks_Sneaking" },
  // Sobrevivencia
  { id: "Trapping", skillKey: "Armadilhas", category: "Survivalist", categoryIguiKey: "IGUI_perks_Survivalist", iguiKey: "IGUI_perks_Trapping" },
  { id: "PlantScavenging", skillKey: "Coleta", category: "Survivalist", categoryIguiKey: "IGUI_perks_Survivalist", iguiKey: "IGUI_perks_Foraging" },
  { id: "Fishing", skillKey: "Pesca", category: "Survivalist", categoryIguiKey: "IGUI_perks_Survivalist", iguiKey: "IGUI_perks_Fishing" },
  { id: "Doctor", skillKey: "Primeiros Socorros", category: "Survivalist", categoryIguiKey: "IGUI_perks_Survivalist", iguiKey: "IGUI_perks_Doctor" },
  { id: "Tracking", skillKey: "Rastreamento", category: "Survivalist", categoryIguiKey: "IGUI_perks_Survivalist", iguiKey: "IGUI_perks_Tracking" }
]);

const PERK_ALIAS_TO_SKILL = (() => {
  const map = new Map();
  for (const perk of PERK_DEFINITIONS) {
    map.set(perk.id.toLowerCase(), perk.skillKey);
    map.set(perk.skillKey.toLowerCase(), perk.skillKey);
  }
  map.set("carpentry", "Carpintaria");
  map.set("lightfooted", "Discricao");
  map.set("sneaking", "Furtividade");
  map.set("foraging", "Coleta");
  map.set("metalworking", "Soldagem");
  return map;
})();

const FALLBACK_HAIR_COLORS = Object.freeze([
  [212 / 255, 171 / 255, 69 / 255],
  [169 / 255, 133 / 255, 81 / 255],
  [159 / 255, 108 / 255, 43 / 255],
  [156 / 255, 130 / 255, 86 / 255],
  [152 / 255, 112 / 255, 76 / 255],
  [146 / 255, 121 / 255, 89 / 255],
  [111 / 255, 87 / 255, 60 / 255],
  [86 / 255, 67 / 255, 45 / 255],
  [88 / 255, 53 / 255, 34 / 255],
  [56 / 255, 41 / 255, 27 / 255],
  [52 / 255, 49 / 255, 48 / 255],
  [27 / 255, 23 / 255, 22 / 255],
  [124 / 255, 120 / 255, 112 / 255],
  [166 / 255, 158 / 255, 128 / 255],
  [188 / 255, 177 / 255, 157 / 255],
  [166 / 255, 164 / 255, 159 / 255],
  [190 / 255, 133 / 255, 103 / 255],
  [166 / 255, 93 / 255, 63 / 255],
  [149 / 255, 64 / 255, 64 / 255],
  [134 / 255, 66 / 255, 48 / 255]
]);

const FALLBACK_SKIN_COLORS = Object.freeze([
  [1, 0.91, 0.72],
  [0.98, 0.79, 0.49],
  [0.8, 0.65, 0.45],
  [0.54, 0.38, 0.25],
  [0.36, 0.25, 0.14]
]);

const ITEM_BODY_LOCATION_ENUMS = Object.freeze({
  AMMO_STRAP: "AmmoStrap",
  ANKLE_HOLSTER: "AnkleHolster",
  BACK: "Back",
  BANDAGE: "Bandage",
  BATH_ROBE: "BathRobe",
  BELLY_BUTTON: "BellyButton",
  BELT: "Belt",
  BELT_EXTRA: "BeltExtra",
  BODY_COSTUME: "BodyCostume",
  BOILERSUIT: "Boilersuit",
  CALF_LEFT: "Calf_Left",
  CALF_LEFT_TEXTURE: "Calf_Left_Texture",
  CALF_RIGHT: "Calf_Right",
  CALF_RIGHT_TEXTURE: "Calf_Right_Texture",
  CODPIECE: "Codpiece",
  CUIRASS: "Cuirass",
  DRESS: "Dress",
  EARS: "Ears",
  EAR_TOP: "EarTop",
  ELBOW_LEFT: "Elbow_Left",
  ELBOW_RIGHT: "Elbow_Right",
  EYES: "Eyes",
  FANNY_PACK_BACK: "FannyPackBack",
  FANNY_PACK_FRONT: "FannyPackFront",
  FORE_ARM_LEFT: "ForeArm_Left",
  FORE_ARM_RIGHT: "ForeArm_Right",
  FULL_HAT: "FullHat",
  FULL_ROBE: "FullRobe",
  FULL_SUIT: "FullSuit",
  FULL_SUIT_HEAD: "FullSuitHead",
  FULL_SUIT_HEAD_SCBA: "FullSuitHeadSCBA",
  FULL_TOP: "FullTop",
  GAITER_LEFT: "Gaiter_Left",
  GAITER_RIGHT: "Gaiter_Right",
  GORGET: "Gorget",
  HANDS: "Hands",
  HANDS_LEFT: "HandsLeft",
  HANDS_RIGHT: "HandsRight",
  HAT: "Hat",
  JACKET: "Jacket",
  JACKET_BULKY: "Jacket_Bulky",
  JACKET_DOWN: "Jacket_Down",
  JACKET_HAT: "JacketHat",
  JACKET_HAT_BULKY: "JacketHat_Bulky",
  JACKET_SUIT: "JacketSuit",
  JERSEY: "Jersey",
  KNEE_LEFT: "Knee_Left",
  KNEE_RIGHT: "Knee_Right",
  LEFT_MIDDLE_FINGER: "Left_MiddleFinger",
  LEFT_RING_FINGER: "Left_RingFinger",
  LEFT_ARM: "LeftArm",
  LEFT_EYE: "LeftEye",
  LEFT_WRIST: "LeftWrist",
  LEGS1: "Legs1",
  LEGS5: "Legs5",
  LONG_DRESS: "LongDress",
  LONG_SKIRT: "LongSkirt",
  MAKE_UP_EYES: "MakeUp_Eyes",
  MAKE_UP_EYES_SHADOW: "MakeUp_EyesShadow",
  MAKE_UP_FULL_FACE: "MakeUp_FullFace",
  MAKE_UP_LIPS: "MakeUp_Lips",
  MASK: "Mask",
  MASK_EYES: "MaskEyes",
  MASK_FULL: "MaskFull",
  NECK: "Neck",
  NECK_TEXTURE: "Neck_Texture",
  NECKLACE: "Necklace",
  NECKLACE_LONG: "Necklace_Long",
  NOSE: "Nose",
  PANTS: "Pants",
  PANTS_SKINNY: "Pants_Skinny",
  PANTS_EXTRA: "PantsExtra",
  RIGHT_MIDDLE_FINGER: "Right_MiddleFinger",
  RIGHT_RING_FINGER: "Right_RingFinger",
  RIGHT_ARM: "RightArm",
  RIGHT_EYE: "RightEye",
  RIGHT_WRIST: "RightWrist",
  SATCHEL: "Satchel",
  SCARF: "Scarf",
  SCBA: "SCBA",
  SCBANOTANK: "SCBAnotank",
  SHIRT: "Shirt",
  SHOES: "Shoes",
  SHORT_PANTS: "ShortPants",
  SHORT_SLEEVE_SHIRT: "ShortSleeveShirt",
  SHORTS_SHORT: "ShortsShort",
  SHOULDER_HOLSTER: "ShoulderHolster",
  SHOULDERPAD_LEFT: "ShoulderpadLeft",
  SHOULDERPAD_RIGHT: "ShoulderpadRight",
  SKIRT: "Skirt",
  SOCKS: "Socks",
  SPORT_SHOULDERPAD: "SportShoulderpad",
  SPORT_SHOULDERPAD_ON_TOP: "SportShoulderpadOnTop",
  SWEATER: "Sweater",
  SWEATER_HAT: "SweaterHat",
  TAIL: "Tail",
  TANK_TOP: "TankTop",
  THIGH_LEFT: "Thigh_Left",
  THIGH_RIGHT: "Thigh_Right",
  TORSO1LEGS1: "Torso1Legs1",
  TORSO1: "Torso1",
  TORSO_EXTRA: "TorsoExtra",
  TORSO_EXTRA_VEST: "TorsoExtraVest",
  TORSO_EXTRA_VEST_BULLET: "TorsoExtraVestBullet",
  TSHIRT: "Tshirt",
  UNDERWEAR: "Underwear",
  UNDERWEAR_BOTTOM: "UnderwearBottom",
  UNDERWEAR_EXTRA1: "UnderwearExtra1",
  UNDERWEAR_EXTRA2: "UnderwearExtra2",
  UNDERWEAR_TOP: "UnderwearTop",
  VEST_TEXTURE: "VestTexture",
  WEBBING: "Webbing",
  WOUND: "Wound",
  ZED_DMG: "ZedDmg"
});

const CHARACTER_TRAIT_ENUM_OVERRIDES = Object.freeze({
  SCOUT: "base:formerscout",
  OUT_OF_SHAPE: "base:out of shape",
  VERY_UNDERWEIGHT: "base:very underweight",
  TARGET_SHOOTER: "base:target_shooter",
  HERBALIST_PROF: "base:herbalist_prof",
  INVENTIVE_PROF: "base:inventive_prof"
});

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
    ptbrUi: readJsonFileSafe(path.join(ptbrDir, "UI.json")),
    enUi: readJsonFileSafe(path.join(enDir, "UI.json")),
    ptbrIgui: readJsonFileSafe(path.join(ptbrDir, "IG_UI.json")),
    enIgui: readJsonFileSafe(path.join(enDir, "IG_UI.json"))
  };
}

function tr(primary, fallback, key, defaultVal = "") {
  if (!key) return defaultVal;
  if (Object.prototype.hasOwnProperty.call(primary, key)) return primary[key];
  if (Object.prototype.hasOwnProperty.call(fallback, key)) return fallback[key];
  return defaultVal || key;
}

function toColorEntry(index, rRaw, gRaw, bRaw) {
  const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));
  const round4 = (v) => Math.round(v * 10000) / 10000;
  const r = round4(clamp01(rRaw));
  const g = round4(clamp01(gRaw));
  const b = round4(clamp01(bRaw));
  const toHex = (v) => Math.round(v * 255).toString(16).padStart(2, "0");
  return { index, r, g, b, hex: `#${toHex(r)}${toHex(g)}${toHex(b)}` };
}

function parseScriptBlocks(text, keyword) {
  const blocks = [];
  const regex = new RegExp(`${keyword}\\s+([^\\r\\n{]+?)\\s*\\{([^}]*)\\}`, "g");
  for (const match of text.matchAll(regex)) {
    const headerId = match[1].trim().toLowerCase();
    const body = match[2];
    const props = {};
    for (const line of body.split(/\r?\n/)) {
      const eqIdx = line.indexOf("=");
      if (eqIdx <= 0) continue;
      const k = line.slice(0, eqIdx).trim();
      const v = line.slice(eqIdx + 1).replace(/,\s*$/, "").trim();
      if (k && v) props[k] = v;
    }
    blocks.push({ headerId, props });
  }
  return blocks;
}

function parseXpBoosts(rawValue) {
  const skills = {};
  const rawPerks = {};
  if (!rawValue) return { skills, rawPerks };
  for (const part of String(rawValue).split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;
    const perkId = trimmed.slice(0, eqIdx).trim();
    const boost = Number.parseInt(trimmed.slice(eqIdx + 1).trim(), 10);
    if (!Number.isFinite(boost)) continue;
    rawPerks[perkId] = boost;
    const skillKey = PERK_ALIAS_TO_SKILL.get(perkId.toLowerCase());
    if (skillKey) {
      skills[skillKey] = (skills[skillKey] || 0) + boost;
    }
  }
  return { skills, rawPerks };
}

function splitSemicolonList(rawValue, lowercase = false) {
  if (!rawValue) return [];
  return String(rawValue)
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => (lowercase ? s.toLowerCase() : s));
}

function buildMutualExclusionGraph(traits) {
  const byId = new Map(traits.map((t) => [t.id, t]));
  const exSets = new Map(traits.map((t) => [t.id, new Set(t.mutuallyExclusiveTraits)]));

  const isMutuallyExclusive = (a, bId) => {
    if (exSets.get(a.id).has(bId)) return true;
    for (const grantedId of a.grantedTraits) {
      const grantedSet = exSets.get(grantedId);
      if (grantedSet && grantedSet.has(bId)) return true;
    }
    return false;
  };

  let changed = true;
  while (changed) {
    changed = false;
    for (const a of traits) {
      for (const b of traits) {
        if (a.id === b.id) continue;
        if (isMutuallyExclusive(a, b.id) || isMutuallyExclusive(b, a.id)) {
          const setA = exSets.get(a.id);
          const setB = exSets.get(b.id);
          if (!setA.has(b.id)) {
            setA.add(b.id);
            changed = true;
          }
          if (!setB.has(a.id)) {
            setB.add(a.id);
            changed = true;
          }
        }
      }
    }
  }

  for (const trait of traits) {
    const targetSet = exSets.get(trait.id);
    trait.mutuallyExclusiveTraits = [...targetSet].filter((id) => byId.has(id)).sort();
  }
}

function parseProfessions(mediaDir, trans) {
  const filePath = path.join(mediaDir, "scripts", "generated", "characters", "character_professions.txt");
  const text = fs.readFileSync(filePath, "utf8");
  const blocks = parseScriptBlocks(text, "character_profession_definition");

  return blocks.map(({ headerId, props }) => {
    const id = (props.CharacterProfession || headerId).toLowerCase();
    const shortId = id.replace(/^base:/, "");
    const uiNameKey = props.UIName || "";
    const uiDescKey = props.UIDescription || "";
    const { skills, rawPerks } = parseXpBoosts(props.XPBoosts);

    return {
      id,
      shortId,
      name: tr(trans.ptbrUi, trans.enUi, uiNameKey, shortId),
      description: uiDescKey ? tr(trans.ptbrUi, trans.enUi, uiDescKey, "") : "",
      cost: Number.parseInt(props.Cost || "0", 10) || 0,
      icon: props.IconPathName || null,
      grantedTraits: splitSemicolonList(props.GrantedTraits, true),
      grantedRecipes: splitSemicolonList(props.GrantedRecipes, false),
      xpBoosts: skills,
      rawXpBoosts: rawPerks
    };
  });
}

function parseTraits(mediaDir, trans) {
  const filePath = path.join(mediaDir, "scripts", "generated", "characters", "character_traits.txt");
  const text = fs.readFileSync(filePath, "utf8");
  const blocks = parseScriptBlocks(text, "character_trait_definition");

  const traits = blocks.map(({ headerId, props }) => {
    const id = (props.CharacterTrait || headerId).toLowerCase();
    const shortId = id.replace(/^base:/, "");
    const uiNameKey = props.UIName || "";
    const uiDescKey = props.UIDescription || "";
    const { skills, rawPerks } = parseXpBoosts(props.XPBoosts);
    const textureOverride = props.Texture
      ? path.posix.basename(props.Texture.replace(/\\/g, "/")).replace(/\.png$/i, "")
      : null;

    return {
      id,
      shortId,
      name: tr(trans.ptbrUi, trans.enUi, uiNameKey, shortId),
      description: uiDescKey ? tr(trans.ptbrUi, trans.enUi, uiDescKey, "") : "",
      cost: Number.parseInt(props.Cost || "0", 10) || 0,
      isProfessionTrait: String(props.IsProfessionTrait || "").toLowerCase() === "true",
      disabledInMultiplayer: String(props.DisabledInMultiplayer || "").toLowerCase() === "true",
      icon: textureOverride || `trait_${shortId}`,
      grantedTraits: splitSemicolonList(props.GrantedTraits, true),
      grantedRecipes: splitSemicolonList(props.GrantedRecipes, false),
      mutuallyExclusiveTraits: splitSemicolonList(props.MutuallyExclusiveTraits, true),
      xpBoosts: skills,
      rawXpBoosts: rawPerks
    };
  });

  buildMutualExclusionGraph(traits);
  return traits;
}

function buildPerksMetadata(trans) {
  return PERK_DEFINITIONS.map((def) => ({
    id: def.id,
    skillKey: def.skillKey,
    name: tr(trans.ptbrIgui, trans.enIgui, def.iguiKey, def.skillKey),
    category: def.category,
    categoryLabel: tr(trans.ptbrIgui, trans.enIgui, def.categoryIguiKey, def.category),
    description: tr(trans.ptbrIgui, trans.enIgui, `IGUI_perks_${def.id}_Description`, ""),
    defaultLevel: DEFAULT_LIVING_SKILLS[def.skillKey] ?? 0
  }));
}

function readXmlTag(block, tag) {
  const m = block.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "i"));
  return m ? m[1].trim() : "";
}

function readXmlTagList(block, tag) {
  const out = [];
  const regex = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "gi");
  for (const m of block.matchAll(regex)) {
    const val = m[1].trim();
    if (val) out.push(val);
  }
  return out;
}

function normalizeModelRef(raw) {
  const val = String(raw || "").trim();
  if (!val || val.toLowerCase() === "null") return null;
  return val.replace(/\\/g, "/").replace(/^x:/i, "");
}

function parseHairAlternates(block) {
  const alternate = {};
  for (const m of block.matchAll(/<alternate\s+([^/>]+?)\s*\/?>/gi)) {
    const attrs = m[1];
    const cat = attrs.match(/category\s*=\s*"([^"]+)"/i)?.[1]?.trim();
    const style = attrs.match(/style\s*=\s*"([^"]+)"/i)?.[1]?.trim();
    if (cat && style) alternate[cat] = style;
  }
  return alternate;
}

function parseHairStyles(mediaDir, trans) {
  const xmlPath = path.join(mediaDir, "hairStyles", "hairStyles.xml");
  const xml = fs.readFileSync(xmlPath, "utf8");

  const parseGender = (tag) => {
    const list = [];
    const regex = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "g");
    for (const m of xml.matchAll(regex)) {
      const block = m[1];
      const name = readXmlTag(block, "name");
      if (!name) continue;
      const model = normalizeModelRef(readXmlTag(block, "model"));
      const texture = readXmlTag(block, "texture").replace(/\\/g, "/") || "F_Hair_White";
      const level = Number.parseInt(readXmlTag(block, "level") || "0", 10) || 0;
      const noChoose = readXmlTag(block, "noChoose").toLowerCase() === "true";
      const attachedHair = readXmlTag(block, "attachedHair").toLowerCase() === "true";
      const growReference = readXmlTag(block, "growReference").toLowerCase() === "true";
      const trimChoices = readXmlTagList(block, "trimChoices");
      const alternate = parseHairAlternates(block);
      const label = tr(trans.ptbrIgui, trans.enIgui, `IGUI_Hair_${name}`, name);
      list.push({
        id: name,
        name,
        label,
        model,
        texture,
        level,
        noChoose,
        attachedHair,
        growReference,
        trimChoices,
        alternate
      });
    }
    return list;
  };

  return {
    male: parseGender("male"),
    female: parseGender("female")
  };
}

function parseBeardStyles(mediaDir, trans) {
  const xmlPath = path.join(mediaDir, "hairStyles", "beardStyles.xml");
  const xml = fs.readFileSync(xmlPath, "utf8");
  const list = [];
  for (const m of xml.matchAll(/<style>([\s\S]*?)<\/style>/g)) {
    const block = m[1];
    const name = readXmlTag(block, "name");
    if (!name) continue;
    list.push({
      id: name,
      name,
      label: tr(trans.ptbrIgui, trans.enIgui, `IGUI_Beard_${name}`, name),
      model: normalizeModelRef(readXmlTag(block, "model")),
      texture: readXmlTag(block, "texture").replace(/\\/g, "/") || "F_Hair_White",
      level: Number.parseInt(readXmlTag(block, "level") || "0", 10) || 0,
      growReference: readXmlTag(block, "growReference").toLowerCase() === "true",
      trimChoices: readXmlTagList(block, "trimChoices")
    });
  }
  return list;
}

function parseVoiceStyles(mediaDir, trans) {
  const xmlPath = path.join(mediaDir, "voiceStyles", "voiceStyles.xml");
  const xml = fs.readFileSync(xmlPath, "utf8");
  const list = [];
  for (const m of xml.matchAll(/<style>([\s\S]*?)<\/style>/g)) {
    const block = m[1];
    const name = readXmlTag(block, "name");
    if (!name) continue;
    const bodyTypeDefault = Number.parseInt(readXmlTag(block, "bodyTypeDefault") || "2", 10) || 2;
    list.push({
      id: name,
      name,
      label: tr(trans.ptbrIgui, trans.enIgui, `IGUI_Voice_${name}`, name),
      prefix: readXmlTag(block, "prefix"),
      voiceType: Number.parseInt(readXmlTag(block, "voiceType") || "0", 10) || 0,
      bodyTypeDefault,
      gender: bodyTypeDefault === 1 ? "female" : "male"
    });
  }
  return list;
}

function evalLuaNumberExpr(expr) {
  const clean = String(expr || "").trim();
  if (/^\d+(?:\.\d+)?\/\d+(?:\.\d+)?$/.test(clean)) {
    const [num, den] = clean.split("/");
    return Number(num) / Number(den);
  }
  const val = Number(clean);
  return Number.isFinite(val) ? val : 0;
}

function parseHairColors(mediaDir) {
  const luaPath = path.join(mediaDir, "lua", "shared", "NPCs", "MainCreationMethods.lua");
  try {
    const text = fs.readFileSync(luaPath, "utf8");
    const fnMatch = text.match(/BaseGameCharacterDetails\.DoHairColor\s*=\s*function\(\)([\s\S]*?)\nend/);
    if (fnMatch) {
      const colors = [];
      const body = stripLuaComments(fnMatch[1]);
      for (const m of body.matchAll(/ColorInfo\.new\(\s*([^,]+),\s*([^,]+),\s*([^,]+),/g)) {
        colors.push(toColorEntry(
          colors.length,
          evalLuaNumberExpr(m[1]),
          evalLuaNumberExpr(m[2]),
          evalLuaNumberExpr(m[3])
        ));
      }
      if (colors.length > 0) return colors;
    }
  } catch {
    // fallback hardcoded colors below
  }
  return FALLBACK_HAIR_COLORS.map(([r, g, b], idx) => toColorEntry(idx, r, g, b));
}

function parseSkinColors(mediaDir) {
  const luaPath = path.join(mediaDir, "lua", "client", "OptionScreens", "CharacterCreationMain.lua");
  try {
    const text = fs.readFileSync(luaPath, "utf8");
    const m = text.match(/self\.skinColors\s*=\s*\{([\s\S]*?\})\s*\}/);
    if (m) {
      const colors = [];
      const block = stripLuaComments(m[1]);
      for (const entry of block.matchAll(/\{\s*r\s*=\s*([^,]+),\s*g\s*=\s*([^,]+),\s*b\s*=\s*([^}\s]+)\s*\}/g)) {
        colors.push(toColorEntry(
          colors.length,
          evalLuaNumberExpr(entry[1]),
          evalLuaNumberExpr(entry[2]),
          evalLuaNumberExpr(entry[3])
        ));
      }
      if (colors.length > 0) return colors;
    }
  } catch {
    // fallback hardcoded colors below
  }
  return FALLBACK_SKIN_COLORS.map(([r, g, b], idx) => toColorEntry(idx, r, g, b));
}

function stripLuaComments(source) {
  let out = "";
  let i = 0;
  let inString = null;

  while (i < source.length) {
    const ch = source[i];
    if (inString) {
      out += ch;
      if (ch === "\\" && i + 1 < source.length) {
        out += source[i + 1];
        i += 2;
        continue;
      }
      if (ch === inString) inString = null;
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      inString = ch;
      out += ch;
      i++;
      continue;
    }

    if (ch === "-" && source[i + 1] === "-") {
      if (source.startsWith("--[[", i)) {
        const endIdx = source.indexOf("]]", i + 4);
        i = endIdx === -1 ? source.length : endIdx + 2;
      } else {
        while (i < source.length && source[i] !== "\n") i++;
      }
      continue;
    }

    out += ch;
    i++;
  }
  return out;
}

function tokenizeLuaTable(tableSource) {
  const tokens = [];
  let i = 0;
  while (i < tableSource.length) {
    const ch = tableSource[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === "{" || ch === "}" || ch === "=" || ch === "," || ch === ";") {
      tokens.push({ type: ch, value: ch });
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let str = "";
      i++;
      while (i < tableSource.length && tableSource[i] !== quote) {
        if (tableSource[i] === "\\" && i + 1 < tableSource.length) {
          str += tableSource[i + 1];
          i += 2;
        } else {
          str += tableSource[i++];
        }
      }
      i++;
      tokens.push({ type: "string", value: str });
      continue;
    }
    if (/[0-9.-]/.test(ch)) {
      let numStr = "";
      while (i < tableSource.length && /[0-9.eE+-]/.test(tableSource[i])) {
        numStr += tableSource[i++];
      }
      const num = Number(numStr);
      if (Number.isFinite(num)) {
        tokens.push({ type: "number", value: num });
        continue;
      }
    }
    if (/[A-Za-z_]/.test(ch)) {
      let ident = "";
      while (i < tableSource.length && /[A-Za-z0-9_.]/.test(tableSource[i])) {
        ident += tableSource[i++];
      }
      if (ident === "true" || ident === "false") {
        tokens.push({ type: "boolean", value: ident === "true" });
      } else {
        tokens.push({ type: "ident", value: ident });
      }
      continue;
    }
    i++;
  }
  return tokens;
}

function parseLuaTableLiteral(tableSource) {
  const tokens = tokenizeLuaTable(tableSource);
  let pos = 0;

  function parseValue() {
    const tok = tokens[pos];
    if (!tok) return null;
    if (tok.type === "{") return parseTable();
    if (tok.type === "string" || tok.type === "number" || tok.type === "boolean" || tok.type === "ident") {
      pos++;
      return tok.value;
    }
    return null;
  }

  function parseTable() {
    pos++; // skip '{'
    const mapEntries = [];
    const arrayEntries = [];
    let hasKeys = false;

    while (pos < tokens.length && tokens[pos].type !== "}") {
      const tok = tokens[pos];
      if (tok.type === "," || tok.type === ";") {
        pos++;
        continue;
      }
      if (tok.type === "ident" && tokens[pos + 1] && tokens[pos + 1].type === "=") {
        hasKeys = true;
        const key = tok.value;
        pos += 2;
        mapEntries.push([key, parseValue()]);
      } else {
        arrayEntries.push(parseValue());
      }
    }
    if (pos < tokens.length && tokens[pos].type === "}") pos++;

    if (hasKeys) {
      const obj = {};
      for (const [k, v] of mapEntries) obj[k] = v;
      return obj;
    }
    return arrayEntries;
  }

  if (tokens[0] && tokens[0].type === "{") {
    return parseTable();
  }
  return {};
}

function extractLuaTableBodyAt(source, openBraceIdx) {
  let depth = 0;
  let inString = null;
  for (let i = openBraceIdx; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (ch === "\\" && i + 1 < source.length) {
        i++;
      } else if (ch === inString) {
        inString = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = ch;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        return source.slice(openBraceIdx, i + 1);
      }
    }
  }
  return null;
}

function normalizeSelectionDefinition(defObj) {
  const normalized = {};
  for (const genderKey of ["Female", "Male"]) {
    const genderMap = defObj?.[genderKey];
    if (!genderMap || typeof genderMap !== "object") continue;
    normalized[genderKey] = {};
    for (const [slot, slotData] of Object.entries(genderMap)) {
      const items = Array.isArray(slotData?.items)
        ? slotData.items.map((ft) => (ft.includes(".") ? ft : `Base.${ft}`))
        : [];
      normalized[genderKey][slot] = {
        ...(slotData?.chance !== undefined ? { chance: Number(slotData.chance) } : {}),
        items
      };
    }
  }
  return normalized;
}

function parseClothingSelectionDefinitions(mediaDir) {
  const luaPath = path.join(mediaDir, "lua", "shared", "Definitions", "ClothingSelectionDefinitions.lua");
  const clean = stripLuaComments(fs.readFileSync(luaPath, "utf8"));
  const result = {};
  const assignRegex = /ClothingSelectionDefinitions\.([A-Za-z0-9_]+)\s*=\s*\{/g;
  for (const m of clean.matchAll(assignRegex)) {
    const key = m[1];
    const openIdx = m.index + m[0].length - 1;
    const tableSrc = extractLuaTableBodyAt(clean, openIdx);
    if (!tableSrc) continue;
    result[key.toLowerCase()] = normalizeSelectionDefinition(parseLuaTableLiteral(tableSrc));
  }
  return result;
}

function resolveCharacterTraitEnumId(enumName) {
  if (CHARACTER_TRAIT_ENUM_OVERRIDES[enumName]) {
    return CHARACTER_TRAIT_ENUM_OVERRIDES[enumName];
  }
  return `base:${enumName.toLowerCase().replace(/_/g, "")}`;
}

function parseTraitClothingSelectionDefinitions(mediaDir) {
  const luaPath = path.join(mediaDir, "lua", "shared", "Definitions", "TraitClothingSelectionDefinitions.lua");
  const clean = stripLuaComments(fs.readFileSync(luaPath, "utf8"));
  const result = {};

  const tableAssignRegex = /TraitClothingSelectionDefinitions\[CharacterTrait\.([A-Z0-9_]+)\]\s*=\s*\{/g;
  for (const m of clean.matchAll(tableAssignRegex)) {
    const traitId = resolveCharacterTraitEnumId(m[1]);
    const openIdx = m.index + m[0].length - 1;
    const tableSrc = extractLuaTableBodyAt(clean, openIdx);
    if (!tableSrc) continue;
    result[traitId] = normalizeSelectionDefinition(parseLuaTableLiteral(tableSrc));
  }

  const aliasRegex = /TraitClothingSelectionDefinitions\[CharacterTrait\.([A-Z0-9_]+)\]\s*=\s*TraitClothingSelectionDefinitions\[CharacterTrait\.([A-Z0-9_]+)\]/g;
  for (const m of clean.matchAll(aliasRegex)) {
    const targetId = resolveCharacterTraitEnumId(m[1]);
    const sourceId = resolveCharacterTraitEnumId(m[2]);
    if (result[sourceId]) {
      result[targetId] = result[sourceId];
    }
  }

  return result;
}

function parseBodyLocations(mediaDir, trans) {
  const luaPath = path.join(mediaDir, "lua", "shared", "NPCs", "BodyLocations.lua");
  const clean = stripLuaComments(fs.readFileSync(luaPath, "utf8"));

  const order = [];
  const slots = {};

  const ensureSlot = (enumName) => {
    const id = ITEM_BODY_LOCATION_ENUMS[enumName] || enumName;
    if (!slots[id]) {
      slots[id] = {
        id,
        fullId: `base:${id.toLowerCase()}`,
        enumKey: enumName,
        label: tr(trans.ptbrUi, trans.enUi, `UI_ClothingType_${id}`, id),
        order: order.length,
        multiItem: false,
        exclusiveWith: [],
        hideModels: [],
        altModels: []
      };
      order.push(id);
    }
    return slots[id];
  };

  for (const m of clean.matchAll(/group:getOrCreateLocation\(\s*ItemBodyLocation\.([A-Z0-9_]+)\s*\)/g)) {
    ensureSlot(m[1]);
  }

  const addUnique = (arr, val) => {
    if (!arr.includes(val)) arr.push(val);
  };

  for (const m of clean.matchAll(/group:setExclusive\(\s*ItemBodyLocation\.([A-Z0-9_]+)\s*,\s*ItemBodyLocation\.([A-Z0-9_]+)\s*\)/g)) {
    const slotA = ensureSlot(m[1]);
    const slotB = ensureSlot(m[2]);
    addUnique(slotA.exclusiveWith, slotB.id);
    addUnique(slotB.exclusiveWith, slotA.id);
  }

  for (const m of clean.matchAll(/group:setHideModel\(\s*ItemBodyLocation\.([A-Z0-9_]+)\s*,\s*ItemBodyLocation\.([A-Z0-9_]+)\s*\)/g)) {
    const slotA = ensureSlot(m[1]);
    const slotB = ensureSlot(m[2]);
    addUnique(slotA.hideModels, slotB.id);
  }

  for (const m of clean.matchAll(/group:setAltModel\(\s*ItemBodyLocation\.([A-Z0-9_]+)\s*,\s*ItemBodyLocation\.([A-Z0-9_]+)\s*\)/g)) {
    const slotA = ensureSlot(m[1]);
    const slotB = ensureSlot(m[2]);
    addUnique(slotA.altModels, slotB.id);
  }

  for (const m of clean.matchAll(/group:setMultiItem\(\s*ItemBodyLocation\.([A-Z0-9_]+)\s*,\s*(true|false)\s*\)/g)) {
    const slot = ensureSlot(m[1]);
    slot.multiItem = m[2] === "true";
  }

  return { order, slots };
}

function loadClothingItems(mediaDir) {
  const dir = path.join(mediaDir, "clothing", "clothingItems");
  const items = {};
  let files;
  try {
    files = fs.readdirSync(dir);
  } catch {
    return items;
  }

  for (const fileName of files) {
    if (!fileName.toLowerCase().endsWith(".xml")) continue;
    const id = fileName.slice(0, -4);
    const xml = fs.readFileSync(path.join(dir, fileName), "utf8");
    items[id] = {
      id,
      guid: readXmlTag(xml, "m_GUID") || null,
      maleModel: normalizeModelRef(readXmlTag(xml, "m_MaleModel")),
      femaleModel: normalizeModelRef(readXmlTag(xml, "m_FemaleModel")),
      altMaleModel: normalizeModelRef(readXmlTag(xml, "m_AltMaleModel")),
      altFemaleModel: normalizeModelRef(readXmlTag(xml, "m_AltFemaleModel")),
      static: readXmlTag(xml, "m_Static").toLowerCase() === "true",
      allowRandomHue: readXmlTag(xml, "m_AllowRandomHue").toLowerCase() === "true",
      allowRandomTint: readXmlTag(xml, "m_AllowRandomTint").toLowerCase() === "true",
      attachBone: readXmlTag(xml, "m_AttachBone") || null,
      hatCategory: readXmlTag(xml, "m_HatCategory") || null,
      decalGroup: readXmlTag(xml, "m_DecalGroup") || null,
      masksFolder: readXmlTag(xml, "m_MasksFolder").replace(/\\/g, "/") || null,
      underlayMasksFolder: readXmlTag(xml, "m_UnderlayMasksFolder").replace(/\\/g, "/") || null,
      spawnWith: readXmlTag(xml, "m_SpawnWith") || null,
      masks: readXmlTagList(xml, "m_Masks").map((v) => Number.parseInt(v, 10)).filter(Number.isFinite),
      textureChoices: readXmlTagList(xml, "textureChoices").map((v) => v.replace(/\\/g, "/")),
      baseTextures: readXmlTagList(xml, "m_BaseTextures").map((v) => v.replace(/\\/g, "/"))
    };
  }

  return items;
}

function buildLookupIndex(entries) {
  const map = new Map();
  for (const item of entries) {
    map.set(item.id.toLowerCase(), item);
    map.set(item.shortId.toLowerCase(), item);
    map.set(item.shortId.toLowerCase().replace(/[\s_-]+/g, ""), item);
  }
  return map;
}

function buildCatalog(mediaDir) {
  const trans = loadTranslations(mediaDir);
  const professions = parseProfessions(mediaDir, trans);
  const traits = parseTraits(mediaDir, trans);
  const perks = buildPerksMetadata(trans);
  const hairStyles = parseHairStyles(mediaDir, trans);
  const beardStyles = parseBeardStyles(mediaDir, trans);
  const voiceStyles = parseVoiceStyles(mediaDir, trans);
  const hairColors = parseHairColors(mediaDir);
  const skinColors = parseSkinColors(mediaDir);
  const clothingSelection = parseClothingSelectionDefinitions(mediaDir);
  const traitClothingSelection = parseTraitClothingSelectionDefinitions(mediaDir);
  const traitClothingDefinitions = Object.fromEntries(
    Object.entries(traitClothingSelection).map(([k, v]) => [k.replace(/^base:/i, ""), v])
  );
  const bodyLocations = parseBodyLocations(mediaDir, trans);
  const clothingItems = loadClothingItems(mediaDir);

  return {
    ok: true,
    mediaDir,
    professions,
    traits,
    perks,
    defaultSkills: { ...DEFAULT_LIVING_SKILLS },
    hairStyles,
    beardStyles,
    voiceStyles,
    hairColors,
    skinColors,
    bodyLocations,
    clothingSelection,
    traitClothingSelection,
    clothingDefinitions: clothingSelection,
    traitClothingDefinitions,
    clothingItems,
    _professionMap: buildLookupIndex(professions),
    _traitMap: buildLookupIndex(traits)
  };
}

/**
 * Retorna o catálogo completo de criação de personagens do Project Zomboid Build 42.
 * @returns {object}
 */
function getCharacterCatalog() {
  const mediaDir = findPzMediaDir();
  if (!mediaDir) {
    return {
      ok: false,
      mediaDir: null,
      error: "Não encontrei a pasta media do Project Zomboid. Defina PZ_GAME_MEDIA_DIR com o caminho local da pasta media."
    };
  }
  if (!cachedCatalog || cachedCatalog.mediaDir !== mediaDir) {
    cachedCatalog = buildCatalog(mediaDir);
  }
  const { _professionMap, _traitMap, mediaDir: _dir, ...publicCatalog } = cachedCatalog;
  return publicCatalog;
}

function resolveFromLookup(map, rawId) {
  if (!rawId || !map) return null;
  const cleaned = String(rawId).trim().toLowerCase();
  if (!cleaned) return null;
  return (
    map.get(cleaned) ||
    map.get(cleaned.replace(/^base:/, "")) ||
    map.get(cleaned.replace(/^base:/, "").replace(/[\s_-]+/g, "")) ||
    null
  );
}

/**
 * Calcula os níveis finais das 35 habilidades do LivingSurvivorsAI a partir da profissão e traços.
 * Espelha CharacterCreationProfession:checkXPBoost() + grantedTraits do PZ Build 42.
 * @param {string|null} professionId
 * @param {string[]} [traitIds]
 * @returns {Record<string, number>}
 */
function computeSkillsFromBuild(professionId, traitIds = []) {
  const skills = { ...DEFAULT_LIVING_SKILLS };
  const catalogReady = getCharacterCatalog();
  if (!catalogReady.ok || !cachedCatalog) {
    return skills;
  }

  const profession = resolveFromLookup(cachedCatalog._professionMap, professionId);
  const activeTraitIds = new Set();
  const queue = [];

  const enqueueTrait = (rawId) => {
    const trait = resolveFromLookup(cachedCatalog._traitMap, rawId);
    if (!trait || activeTraitIds.has(trait.id)) return;
    activeTraitIds.add(trait.id);
    queue.push(trait);
  };

  if (profession) {
    for (const [skillKey, boost] of Object.entries(profession.xpBoosts)) {
      if (Object.prototype.hasOwnProperty.call(skills, skillKey)) {
        skills[skillKey] += boost;
      }
    }
    for (const grantedId of profession.grantedTraits) {
      enqueueTrait(grantedId);
    }
  }

  if (Array.isArray(traitIds)) {
    for (const traitId of traitIds) {
      enqueueTrait(traitId);
    }
  }

  while (queue.length > 0) {
    const trait = queue.shift();
    for (const [skillKey, boost] of Object.entries(trait.xpBoosts)) {
      if (Object.prototype.hasOwnProperty.call(skills, skillKey)) {
        skills[skillKey] += boost;
      }
    }
    for (const grantedId of trait.grantedTraits) {
      enqueueTrait(grantedId);
    }
  }

  for (const key of Object.keys(skills)) {
    skills[key] = Math.max(0, Math.min(10, Math.round(skills[key])));
  }

  return skills;
}

function resetCache() {
  cachedCatalog = null;
}

module.exports = {
  DEFAULT_LIVING_SKILLS,
  PERK_DEFINITIONS,
  PERK_ALIAS_TO_SKILL,
  getCharacterCatalog,
  computeSkillsFromBuild,
  resetCache
};
