/**
 * Living Survivors AI — Viewport 3D e Renderizador de Miniaturas (Project Zomboid Build 42).
 * Carrega corpo humanoide (.x), compõe texturas 2D de pele/barba/roupas/máscaras em Canvas2D,
 * sincroniza roupas/cabelo/barba 3D com o esqueleto animado e gera miniaturas offscreen 220x220.
 */
(function () {
  "use strict";

  const TEXTURE_API_BASE = "/api/pz/texture/";
  const CLOTHING_MODEL_API = "/api/pz/clothing-model";
  const ANIM_API_BASE = "/api/animation-viewer";
  const THUMBNAIL_SIZE = 220;
  const MAX_THUMBNAIL_CACHE = 256;
  const DEFAULT_HAIR_COLOR = { r: 0.32, g: 0.22, b: 0.14 };
  const WHITE_COLOR = { r: 1, g: 1, b: 1 };

  const BODY_MASK_PARTS = {
    0: ["Head"],
    1: ["Chest", "Waist"], // Torso covers Chest + Waist
    2: ["Belt", "Crotch"], // Pelvis covers Belt + Crotch
    3: ["LeftArm"],
    4: ["LeftHand"],
    5: ["RightArm"],
    6: ["RightHand"],
    7: ["LeftLeg"],
    8: ["LeftFoot"],
    9: ["RightLeg"],
    10: ["RightFoot"],
    11: ["Dress"],
    12: ["Chest"],
    13: ["Waist"],
    14: ["Belt"],
    15: ["Crotch"]
  };

  // Render order matching PZ BodyLocations.lua (innermost -> outermost),
  // with 2D belt/jewelry variants kept above clothing layers.
  const BODY_LOCATION_ORDER = [
    "bandage", "wound", "bellybutton",
    "makeupfullface", "makeupeyes", "makeupeyesshadow", "makeuplips",
    "mask", "maskeyes", "maskfull",
    "underwearbottom", "underweartop", "underwear", "underwearextra1", "underwearextra2",
    "socks", "calflefttexture", "calfrighttexture",
    "torso1", "torso1legs1", "tanktop", "tshirt", "shortsleeveshirt", "shirt",
    "rightarm", "leftarm", "neck", "necktexture",
    "hands", "handsleft", "handsright",
    "legs1", "codpiece", "shortsshort", "shortpants", "pantsskinny",
    "gaiterright", "gaiterleft", "pants", "skirt", "dress", "legs5",
    "forearmleft", "forearmright", "longskirt", "longdress",
    "shoes",
    "vesttexture", "bodycostume", "sportshoulderpad", "gorget",
    "jersey", "sweater", "sweaterhat", "pantsextra",
    "jacket", "jacketdown", "jacketbulky", "jackethat", "jackethatbulky", "jacketsuit",
    "fullsuit", "boilersuit", "fullsuithead", "fullsuitheadscba",
    "kneeleft", "kneeright", "calfleft", "calfright", "thighleft", "thighright",
    "sportshoulderpadontop", "shoulderpadright", "shoulderpadleft", "elbowleft", "elbowright",
    "fulltop", "bathrobe", "fannypackfront", "fannypackback", "webbing",
    "scba", "scbanotank", "ammostrap", "satchel", "shoulderholster", "ankleholster",
    "torsoextra", "torsoextravest", "torsoextravestbullet", "cuirass", "tail", "fullrobe",
    "back", "hat", "fullhat", "lefteye", "righteye", "eyes", "scarf",
    "beltextra", "belt",
    "ears", "eartop", "nose", "leftwrist", "rightwrist",
    "necklace", "necklacelong", "rightmiddlefinger", "leftmiddlefinger",
    "leftringfinger", "rightringfinger", "jewelry", "zeddmg"
  ];
  const BODY_LOCATION_RANK = new Map(BODY_LOCATION_ORDER.map((loc, idx) => [loc, idx]));

  function isFemaleGender(gender) {
    return String(gender || "male").trim().toLowerCase().startsWith("f");
  }

  function cleanModelString(value) {
    const str = String(value || "").trim();
    if (!str || /^null$/i.test(str)) return "";
    return str;
  }

  function normalizeModelPath(rawPath) {
    const cleaned = cleanModelString(rawPath).replace(/\\/g, "/").replace(/^\/+/, "");
    if (!cleaned) return "";
    let rel = cleaned.replace(/^media\/models_x\//i, "").replace(/^x:\/*/i, "");
    if (!/\.x$/i.test(rel)) rel += ".x";
    return rel;
  }

  function normalizeTexturePath(rawPath) {
    const cleaned = String(rawPath || "").trim().replace(/\\/g, "/").replace(/^\/+/, "");
    if (!cleaned || /^null$/i.test(cleaned)) return "";
    let rel = cleaned.replace(/^media\/textures\//i, "");
    if (!/\.(png|jpe?g|webp|dds)$/i.test(rel)) rel += ".png";
    return rel;
  }

  function buildTextureUrl(rawPath) {
    const rel = normalizeTexturePath(rawPath);
    if (!rel) return "";
    return `${TEXTURE_API_BASE}${encodeURIComponent(rel)}`;
  }

  function buildDirectBodyTextureUrl(subPath) {
    return `${TEXTURE_API_BASE}${subPath}`;
  }

  function buildClothingModelUrl(rawPath) {
    const rel = normalizeModelPath(rawPath);
    if (!rel) return "";
    return `${CLOTHING_MODEL_API}?path=${encodeURIComponent(rel)}`;
  }

  function clamp01(num) {
    if (!Number.isFinite(num)) return 1;
    return Math.max(0, Math.min(1, num));
  }

  /**
   * Normalizes hex strings, [r,g,b], or {r,g,b} (0..1 or 0..255) into {r,g,b} in [0..1].
   */
  function normalizeColor(input, fallback) {
    const fb = fallback || WHITE_COLOR;
    if (!input) return { r: fb.r, g: fb.g, b: fb.b };
    if (typeof input === "string") {
      const hex = input.trim().replace(/^#/, "");
      if (/^[0-9a-f]{6}$/i.test(hex)) {
        return {
          r: parseInt(hex.slice(0, 2), 16) / 255,
          g: parseInt(hex.slice(2, 4), 16) / 255,
          b: parseInt(hex.slice(4, 6), 16) / 255
        };
      }
      if (/^[0-9a-f]{3}$/i.test(hex)) {
        return {
          r: parseInt(hex[0] + hex[0], 16) / 255,
          g: parseInt(hex[1] + hex[1], 16) / 255,
          b: parseInt(hex[2] + hex[2], 16) / 255
        };
      }
      return { r: fb.r, g: fb.g, b: fb.b };
    }
    let r;
    let g;
    let b;
    if (Array.isArray(input) && input.length >= 3) {
      r = Number(input[0]);
      g = Number(input[1]);
      b = Number(input[2]);
    } else if (typeof input === "object") {
      r = Number(input.r ?? input.R ?? fb.r);
      g = Number(input.g ?? input.G ?? fb.g);
      b = Number(input.b ?? input.B ?? fb.b);
    } else {
      return { r: fb.r, g: fb.g, b: fb.b };
    }
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
      return { r: fb.r, g: fb.g, b: fb.b };
    }
    if (r > 1 || g > 1 || b > 1) {
      r /= 255;
      g /= 255;
      b /= 255;
    }
    return { r: clamp01(r), g: clamp01(g), b: clamp01(b) };
  }

  function isNearWhite(color) {
    return color.r >= 0.996 && color.g >= 0.996 && color.b >= 0.996;
  }

  function applyThreeMaterialColor(material, srgbColor) {
    if (!material || !material.color) return;
    if (!srgbColor || isNearWhite(srgbColor)) {
      material.color.setHex(0xffffff);
      return;
    }
    material.color.setRGB(srgbColor.r, srgbColor.g, srgbColor.b).convertSRGBToLinear();
  }

  function normalizeBodyLocationKey(raw) {
    return String(raw || "")
      .trim()
      .toLowerCase()
      .replace(/^base\./, "")
      .replace(/[^a-z0-9]/g, "");
  }

  function getBodyLocationRank(rawLocation, fallbackName) {
    const key = normalizeBodyLocationKey(rawLocation);
    if (key && BODY_LOCATION_RANK.has(key)) return BODY_LOCATION_RANK.get(key);
    const name = normalizeBodyLocationKey(fallbackName);
    if (name.includes("underwear") || name.includes("underpants") || name.includes("bra") || name.includes("corset")) return BODY_LOCATION_RANK.get("underwear");
    if (name.includes("socks")) return BODY_LOCATION_RANK.get("socks");
    if (name.includes("tanktop")) return BODY_LOCATION_RANK.get("tanktop");
    if (name.includes("tshirt")) return BODY_LOCATION_RANK.get("tshirt");
    if (name.includes("shirt")) return BODY_LOCATION_RANK.get("shirt");
    if (name.includes("trousers") || name.includes("jeans") || name.includes("pants") || name.includes("shorts")) return BODY_LOCATION_RANK.get("pants");
    if (name.includes("skirt")) return BODY_LOCATION_RANK.get("skirt");
    if (name.includes("dress")) return BODY_LOCATION_RANK.get("dress");
    if (name.includes("shoes") || name.includes("boots") || name.includes("sneakers") || name.includes("trainers")) return BODY_LOCATION_RANK.get("shoes");
    if (name.includes("belt")) return BODY_LOCATION_RANK.get("belt");
    if (name.includes("ring") || name.includes("necklace") || name.includes("earring") || name.includes("watch")) return BODY_LOCATION_RANK.get("jewelry");
    return BODY_LOCATION_RANK.size;
  }

  function stableStringify(value) {
    if (value === null || value === undefined) return "null";
    if (typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
  }

  function computeJsonHash(obj) {
    const str = stableStringify(obj);
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 ^= ch;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= ch + (i & 0xff);
      h2 = Math.imul(h2, 0x85ebca6b);
    }
    return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}_${str.length}`;
  }

  function unwrapVisualInput(visualInput, genderInput) {
    const raw = (visualInput && typeof visualInput === "object") ? visualInput : {};
    const visual = ("visual" in raw)
      ? ((raw.visual && typeof raw.visual === "object") ? raw.visual : {})
      : raw;
    const isFemale = isFemaleGender(genderInput ?? raw.gender ?? visual.gender);
    return { visual, isFemale };
  }

  // ---------------------------------------------------------------------------
  // Catalog Lookup & Rule Resolution (Clothing Meta, Hair/Beard Styles, Masks)
  // ---------------------------------------------------------------------------
  const catalogIndexCache = new WeakMap();

  function addMetaKeys(map, key, meta) {
    if (!key || !meta) return;
    const raw = String(key).trim();
    if (!raw) return;
    const lower = raw.toLowerCase();
    if (!map.has(lower)) map.set(lower, meta);
    const shortName = raw.includes(".") ? raw.split(".").pop().toLowerCase() : "";
    if (shortName && !map.has(shortName)) map.set(shortName, meta);
  }

  function indexStyleCollection(collection) {
    const byName = new Map();
    const list = Array.isArray(collection)
      ? collection
      : (collection && typeof collection === "object" ? Object.entries(collection).map(([k, v]) => (typeof v === "object" ? { id: k, name: v.name || k, ...v } : v)) : []);
    for (const style of list) {
      if (!style || typeof style !== "object") continue;
      for (const key of [style.id, style.name, style.label]) {
        const clean = String(key || "").trim().toLowerCase();
        if (clean && !byName.has(clean)) byName.set(clean, style);
      }
    }
    return byName;
  }

  function getCatalogIndex(catalog) {
    if (!catalog || typeof catalog !== "object") return null;
    if (catalogIndexCache.has(catalog)) return catalogIndexCache.get(catalog);

    const clothingMap = new Map();
    const rawClothing = catalog.clothingMeta || catalog.clothingItems || catalog.clothing || {};
    if (Array.isArray(rawClothing)) {
      for (const meta of rawClothing) {
        if (!meta || typeof meta !== "object") continue;
        addMetaKeys(clothingMap, meta.clothingItem, meta);
        addMetaKeys(clothingMap, meta.fullType, meta);
        addMetaKeys(clothingMap, meta.name, meta);
        addMetaKeys(clothingMap, meta.guid, meta);
      }
    } else if (typeof rawClothing === "object") {
      for (const [k, meta] of Object.entries(rawClothing)) {
        if (!meta || typeof meta !== "object") continue;
        addMetaKeys(clothingMap, k, meta);
        addMetaKeys(clothingMap, meta.clothingItem, meta);
        addMetaKeys(clothingMap, meta.fullType, meta);
        addMetaKeys(clothingMap, meta.name, meta);
        addMetaKeys(clothingMap, meta.guid, meta);
      }
    }

    const hs = catalog.hairStyles || {};
    const maleHairMap = indexStyleCollection(Array.isArray(hs) ? hs.filter((s) => !s?.gender || !isFemaleGender(s.gender)) : (hs.male || hs.maleStyles || hs));
    const femaleHairMap = indexStyleCollection(Array.isArray(hs) ? hs.filter((s) => !s?.gender || isFemaleGender(s.gender)) : (hs.female || hs.femaleStyles || hs));

    const bs = catalog.beardStyles || {};
    const beardMap = indexStyleCollection(bs.styles || bs);

    const indexed = { clothingMap, maleHairMap, femaleHairMap, beardMap };
    catalogIndexCache.set(catalog, indexed);
    return indexed;
  }

  let itemsLookupPromise = null;

  function fetchItemsClothingLookup() {
    if (itemsLookupPromise) return itemsLookupPromise;
    itemsLookupPromise = fetch("/api/pz/items", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const map = new Map();
        const rawList = Array.isArray(data) ? data : (Array.isArray(data?.items) ? data.items : []);
        for (const it of rawList) {
          if (!it || !it.fullType) continue;
          map.set(String(it.fullType).trim().toLowerCase(), it);
        }
        return map;
      })
      .catch(() => new Map());
    return itemsLookupPromise;
  }

  function resolveClothingMeta(catalogIndex, entry, itemsLookup) {
    if (!catalogIndex || !entry) return null;
    const candidates = [entry.clothingItem, entry.fullType, entry.item, entry.name, entry.id];
    if (itemsLookup && entry.fullType) {
      const itemDef = itemsLookup.get(String(entry.fullType).trim().toLowerCase());
      if (itemDef?.clothingItem) candidates.unshift(itemDef.clothingItem);
    }
    for (const c of candidates) {
      if (!c) continue;
      const str = String(c).trim().toLowerCase();
      if (catalogIndex.clothingMap.has(str)) return catalogIndex.clothingMap.get(str);
      if (str.includes(".")) {
        const tail = str.split(".").pop();
        if (catalogIndex.clothingMap.has(tail)) return catalogIndex.clothingMap.get(tail);
      }
    }
    return null;
  }

  function normalizeWornList(visual) {
    const raw = visual?.clothing ?? visual?.worn ?? visual?.wornItems ?? visual?.items;
    if (!raw) return [];
    if (Array.isArray(raw)) {
      return raw.filter((item) => item && typeof item === "object");
    }
    if (typeof raw === "object") {
      const list = [];
      for (const [locationKey, value] of Object.entries(raw)) {
        if (!value) continue;
        if (typeof value === "string") {
          list.push({ slot: locationKey, bodyLocation: locationKey, fullType: value, clothingItem: value });
        } else if (typeof value === "object") {
          list.push({ slot: value.slot || locationKey, bodyLocation: value.bodyLocation || value.location || value.slot || locationKey, ...value });
        }
      }
      return list;
    }
    return [];
  }

  function resolveAlternateHairName(hairStyle, hatCategory) {
    if (!hairStyle || !hatCategory) return hairStyle?.name || "";
    const targetCat = String(hatCategory).trim().toLowerCase();
    const alt = hairStyle.alternate;
    if (!alt) return hairStyle.name || "";

    if (Array.isArray(alt)) {
      let defaultMatch = "";
      for (const item of alt) {
        if (!item) continue;
        const cat = String(item.category || "").trim().toLowerCase();
        if (cat === targetCat) return String(item.style || "");
        if (cat === "default") defaultMatch = String(item.style || "");
      }
      return defaultMatch || hairStyle.name || "";
    }

    if (typeof alt === "object") {
      let defaultMatch = "";
      for (const [cat, style] of Object.entries(alt)) {
        const lc = String(cat).trim().toLowerCase();
        if (lc === targetCat) return String(style || "");
        if (lc === "default") defaultMatch = String(style || "");
      }
      return defaultMatch || hairStyle.name || "";
    }
    return hairStyle.name || "";
  }

  function resolveHairAndBeard(catalogIndex, visual, isFemale, resolvedClothing) {
    let hideHair = false;
    let hideBeard = isFemale;
    let activeHatCategory = "";

    for (const item of resolvedClothing) {
      const cat = String(item.hatCategory || "").trim();
      if (!cat) continue;
      const lower = cat.toLowerCase();
      if (lower.includes("nobeard")) hideBeard = true;
      if (lower.includes("nohair")) {
        hideHair = true;
      } else if (lower !== "nobeard") {
        activeHatCategory = cat;
      }
    }

    let hairStyle = null;
    const rawHairName = String(visual?.hairStyle ?? visual?.hairModel ?? visual?.hair ?? "").trim();
    if (!hideHair && rawHairName && !/^(bald|none)$/i.test(rawHairName) && catalogIndex) {
      const hairMap = isFemale ? catalogIndex.femaleHairMap : catalogIndex.maleHairMap;
      hairStyle = hairMap.get(rawHairName.toLowerCase()) || null;
      if (hairStyle && activeHatCategory) {
        const altName = resolveAlternateHairName(hairStyle, activeHatCategory);
        if (!altName || /^(bald|none)$/i.test(altName)) {
          hairStyle = null;
        } else if (altName.toLowerCase() !== String(hairStyle.name || "").toLowerCase()) {
          hairStyle = hairMap.get(altName.toLowerCase()) || hairStyle;
        }
      }
      if (hairStyle && !cleanModelString(hairStyle.model)) hairStyle = null;
    }

    let beardStyle = null;
    const rawBeardName = String(visual?.beardStyle ?? visual?.beardModel ?? visual?.beard ?? "").trim();
    if (!hideBeard && rawBeardName && !/^(none|bald)$/i.test(rawBeardName) && catalogIndex) {
      beardStyle = catalogIndex.beardMap.get(rawBeardName.toLowerCase()) || null;
      if (beardStyle && !cleanModelString(beardStyle.model)) beardStyle = null;
    }

    return { hairStyle, beardStyle };
  }

  function resolveWornItems(catalogIndex, visual, isFemale, itemsLookup) {
    const rawList = normalizeWornList(visual);
    const resolved = [];

    for (let i = 0; i < rawList.length; i++) {
      const entry = rawList[i];
      const meta = resolveClothingMeta(catalogIndex, entry, itemsLookup);
      const maleModel = cleanModelString(meta?.maleModel ?? meta?.m_MaleModel);
      const femaleModel = cleanModelString(meta?.femaleModel ?? meta?.m_FemaleModel);
      const has3dModel = Boolean(maleModel || femaleModel);
      const chosenModel = isFemale ? (femaleModel || maleModel) : (maleModel || femaleModel);

      const baseTextures = Array.isArray(meta?.baseTextures) ? meta.baseTextures : (Array.isArray(meta?.m_BaseTextures) ? meta.m_BaseTextures : []);
      const textureChoices = Array.isArray(meta?.textureChoices) ? meta.textureChoices : [];
      const rawChoice = entry.textureChoice;
      const rawBaseTex = entry.baseTexture;

      let chosen2dTexture = "";
      if (typeof rawBaseTex === "string" && rawBaseTex.trim() && Number.isNaN(Number(rawBaseTex))) {
        chosen2dTexture = rawBaseTex.trim();
      } else if (rawBaseTex !== undefined && rawBaseTex !== null && Number.isFinite(Number(rawBaseTex))) {
        const bIdx = Math.max(0, Math.floor(Number(rawBaseTex)));
        chosen2dTexture = baseTextures[bIdx] || baseTextures[0] || textureChoices[bIdx] || textureChoices[0] || "";
      } else if (typeof rawChoice === "string" && rawChoice.trim() && Number.isNaN(Number(rawChoice))) {
        chosen2dTexture = rawChoice.trim();
      } else {
        const idx = Math.max(0, Number(rawChoice) || 0);
        chosen2dTexture = baseTextures[idx] || baseTextures[0] || textureChoices[idx] || textureChoices[0] || "";
      }

      let chosen3dTexture = "";
      if (typeof rawChoice === "string" && rawChoice.trim() && Number.isNaN(Number(rawChoice))) {
        chosen3dTexture = rawChoice.trim();
      } else {
        const idx = Math.max(0, Number(rawChoice) || 0);
        chosen3dTexture = textureChoices[idx] || textureChoices[0] || baseTextures[0] || "";
      }

      const bodyLocation = entry.slot || entry.bodyLocation || entry.location || meta?.bodyLocation || meta?.BodyLocation || "";
      const masks = Array.isArray(meta?.masks) ? meta.masks : (Array.isArray(meta?.m_Masks) ? meta.m_Masks : []);
      const isStatic = Boolean(meta?.isStatic || meta?.m_Static || meta?.static) || normalizeModelPath(chosenModel).toLowerCase().startsWith("static/");
      const attachBone = String(meta?.attachBone || meta?.m_AttachBone || "Bip01_Head").trim() || "Bip01_Head";
      const hatCategory = String(meta?.hatCategory || meta?.m_HatCategory || entry.hatCategory || "").trim();

      const hasTint = entry.tint !== undefined && entry.tint !== null && entry.tint !== "";
      const tintColor = hasTint ? normalizeColor(entry.tint, WHITE_COLOR) : null;

      resolved.push({
        orderIndex: i,
        rank: getBodyLocationRank(bodyLocation, entry.clothingItem || entry.fullType),
        entry,
        meta,
        has3dModel,
        modelPath: chosenModel,
        isStatic,
        attachBone,
        hatCategory,
        masks,
        baseTexturePath: chosen2dTexture,
        texture3dPath: chosen3dTexture,
        tintColor
      });
    }

    resolved.sort((a, b) => (a.rank - b.rank) || (a.orderIndex - b.orderIndex));
    return resolved;
  }

  function expandMaskNames(maskIds) {
    const names = [];
    const seen = new Set();
    for (const rawId of maskIds) {
      const id = Number(rawId);
      const parts = BODY_MASK_PARTS[id];
      if (!parts) continue;
      for (const part of parts) {
        if (!seen.has(part)) {
          seen.add(part);
          names.push(part);
        }
      }
    }
    return names;
  }

  // ---------------------------------------------------------------------------
  // Shared Asset Store (Images, Three Textures, Parsed .x Templates & Clips)
  // ---------------------------------------------------------------------------
  const imageCache = new Map();
  const threeTextureCache = new Map();
  const xTemplateCache = new Map();
  const rawClipCache = new Map();
  const threeClipCache = new Map();
  let animCatalogPromise = null;
  let defaultIdleClipIdPromise = null;

  function loadImage(url) {
    if (!url) return Promise.resolve(null);
    if (imageCache.has(url)) return imageCache.get(url);
    const promise = new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
    imageCache.set(url, promise);
    return promise;
  }

  function loadThreeTexture(url) {
    if (!url || !window.THREE) return Promise.resolve(null);
    if (threeTextureCache.has(url)) return threeTextureCache.get(url);
    const promise = new Promise((resolve) => {
      const loader = new THREE.TextureLoader();
      loader.setCrossOrigin("anonymous");
      loader.load(
        url,
        (tex) => {
          tex.encoding = THREE.sRGBEncoding;
          tex.userData = { ...(tex.userData || {}), sharedCache: true, cacheUrl: url };
          tex.needsUpdate = true;
          resolve(tex);
        },
        undefined,
        () => resolve(null)
      );
    });
    threeTextureCache.set(url, promise);
    return promise;
  }

  function loadXRaw(url) {
    return new Promise((resolve, reject) => {
      if (!window.THREE || !THREE.XLoader) {
        reject(new Error("THREE.XLoader indisponível."));
        return;
      }
      const loader = new THREE.XLoader();
      loader.resourcePath = TEXTURE_API_BASE;
      loader.load(
        [url, { putPos: true, putRot: true, putScl: true }],
        (result) => resolve(result),
        undefined,
        (err) => reject(err || new Error(`Falha ao carregar ${url}`))
      );
    });
  }

  function loadXTemplate(url) {
    if (!url) return Promise.resolve(null);
    if (xTemplateCache.has(url)) return xTemplateCache.get(url);
    const promise = loadXRaw(url)
      .then((result) => {
        const model = result && result.models && result.models[0];
        if (!model) return null;
        return model;
      })
      .catch(() => null);
    xTemplateCache.set(url, promise);
    return promise;
  }

  /**
   * Instantiates an independent Mesh or SkinnedMesh from a cached template,
   * sharing immutable BufferGeometry while isolating Skeleton, Bones, and Materials.
   */
  function instantiateXTemplate(templateMesh, options = {}) {
    if (!templateMesh || !window.THREE) return null;
    const clearDefaultMaps = Boolean(options.clearDefaultMaps);
    const side = options.side ?? THREE.FrontSide;

    const cloneMaterial = (srcMat) => {
      const mat = srcMat ? srcMat.clone() : new THREE.MeshPhongMaterial({ color: 0xffffff });
      mat.side = side;
      if (clearDefaultMaps) {
        mat.map = null;
      } else if (mat.map) {
        mat.map.encoding = THREE.sRGBEncoding;
        mat.map.userData = { ...(mat.map.userData || {}), sharedCache: true };
      }
      mat.needsUpdate = true;
      return mat;
    };

    const material = Array.isArray(templateMesh.material)
      ? templateMesh.material.map(cloneMaterial)
      : cloneMaterial(templateMesh.material);

    if (templateMesh.isSkinnedMesh && templateMesh.skeleton) {
      const inst = new THREE.SkinnedMesh(templateMesh.geometry, material);
      inst.name = templateMesh.name;
      inst.frustumCulled = false;
      inst.castShadow = true;
      inst.receiveShadow = true;
      inst.position.copy(templateMesh.position);
      inst.quaternion.copy(templateMesh.quaternion);
      inst.scale.copy(templateMesh.scale);

      const origBones = templateMesh.skeleton.bones;
      const boneMap = new Map();
      const clonedBones = origBones.map((origBone) => {
        const bone = new THREE.Bone();
        bone.name = origBone.name;
        bone.position.copy(origBone.position);
        bone.quaternion.copy(origBone.quaternion);
        bone.scale.copy(origBone.scale);
        boneMap.set(origBone, bone);
        return bone;
      });
      for (let i = 0; i < origBones.length; i++) {
        const origBone = origBones[i];
        const clonedBone = clonedBones[i];
        const parentBone = origBone.parent && boneMap.get(origBone.parent);
        if (parentBone) {
          parentBone.add(clonedBone);
        } else {
          inst.add(clonedBone);
        }
      }
      const clonedInverses = templateMesh.skeleton.boneInverses.map((inv) => inv.clone());
      inst.updateMatrixWorld(true);
      inst.bind(new THREE.Skeleton(clonedBones, clonedInverses), templateMesh.bindMatrix.clone());
      return inst;
    }

    const inst = new THREE.Mesh(templateMesh.geometry, material);
    inst.name = templateMesh.name;
    inst.frustumCulled = false;
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.position.copy(templateMesh.position);
    inst.quaternion.copy(templateMesh.quaternion);
    inst.scale.copy(templateMesh.scale);
    return inst;
  }

  function loadRawClip(animationId) {
    if (!animationId) return Promise.resolve(null);
    if (rawClipCache.has(animationId)) return rawClipCache.get(animationId);
    const url = `${ANIM_API_BASE}/clip?id=${encodeURIComponent(animationId)}`;
    const promise = loadXRaw(url)
      .then((res) => (res && res.animations && res.animations[0]) || null)
      .catch(() => null);
    rawClipCache.set(animationId, promise);
    return promise;
  }

  /**
   * Builds a THREE.AnimationClip cleanly without mutating shared raw XAnimationObj keys
   * (works around XLoader.assignAnimation's shallow copy mutation when bones are missing).
   */
  function buildThreeClip(rawClip, model, cacheKey) {
    if (!rawClip || !model || !model.skeleton || !window.THREE) return null;
    if (cacheKey && threeClipCache.has(cacheKey)) return threeClipCache.get(cacheKey);

    const byBoneName = new Map();
    for (const entry of rawClip.hierarchy || []) {
      if (entry && entry.name) byBoneName.set(entry.name, entry);
    }

    const bones = model.skeleton.bones;
    const put = {
      fps: rawClip.fps || 30,
      name: rawClip.name || "idle",
      length: rawClip.length || 0,
      hierarchy: []
    };

    for (let i = 0; i < bones.length; i++) {
      const bone = bones[i];
      const src = byBoneName.get(bone.name);
      if (src && Array.isArray(src.keys) && src.keys.length > 0) {
        let parentIdx = -1;
        if (bone.parent && bone.parent.isBone) {
          for (let p = 0; p < put.hierarchy.length; p++) {
            if (put.hierarchy[p].name === bone.parent.name) {
              parentIdx = p;
              break;
            }
          }
        }
        let keys = src.keys;
        if (bone.name === "Dummy01") {
          keys = src.keys.map((k) => ({
            time: k.time,
            pos: new THREE.Vector3(0, 0, 0),
            rot: new THREE.Quaternion(0, 0, 0, 1),
            scl: new THREE.Vector3(1, 1, 1)
          }));
        }
        put.hierarchy.push({
          name: bone.name,
          parent: parentIdx,
          keys
        });
      } else {
        put.hierarchy.push({
          name: bone.name,
          parent: -1,
          keys: []
        });
      }
    }

    const threeClip = THREE.AnimationClip.parseAnimation(put, bones);
    if (threeClip && threeClip.tracks && threeClip.tracks.length > 0) {
      if (cacheKey) threeClipCache.set(cacheKey, threeClip);
      return threeClip;
    }
    return null;
  }

  function fetchAnimationCatalog() {
    if (animCatalogPromise) return animCatalogPromise;
    animCatalogPromise = fetch(`${ANIM_API_BASE}/catalog`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => (data && data.ok && Array.isArray(data.animations) ? data.animations : []))
      .catch(() => []);
    return animCatalogPromise;
  }

  function resolvePoseAnimationId(animationId) {
    const raw = String(animationId || "").trim();
    if (!raw || raw === "bind" || raw === "reset") return raw;
    if (raw.includes("/")) return raw;
    const lower = raw.toLowerCase();
    if (lower === "idle") return resolveDefaultIdleClipId();
    const exactMap = {
      walk: "Bob/Bob_Walk",
      run: "Bob/Bob_Run",
      combat: "Bob/Bob_IdleAim1Hand",
      sneak: "Bob/Bob_IdleSneak"
    };
    const patterns = lower === "walk"
      ? ["bob_walk", "walk"]
      : lower === "run"
        ? ["bob_run", "run"]
        : lower === "combat"
          ? ["bob_idleaim1hand", "bob_idleaim", "bob_attack", "aim"]
          : lower === "sneak"
            ? ["bob_idlesneak", "sneak"]
            : [lower];
    return fetchAnimationCatalog().then((catalog) => {
      if (exactMap[lower]) {
        const exactHit = catalog.find((a) => a && String(a.id || "").toLowerCase() === exactMap[lower].toLowerCase());
        if (exactHit) return exactHit.id;
      }
      for (const pat of patterns) {
        const hit = catalog.find((a) => a && a.animationMesh === "Human" && (String(a.id || "").toLowerCase().includes(pat) || String(a.name || "").toLowerCase().includes(pat)));
        if (hit) return hit.id;
      }
      return exactMap[lower] || `Bob/Bob_${raw.charAt(0).toUpperCase()}${raw.slice(1)}`;
    });
  }

  function resolveDefaultIdleClipId() {
    if (defaultIdleClipIdPromise) return defaultIdleClipIdPromise;
    defaultIdleClipIdPromise = loadRawClip("Bob/Bob_Idle").then(async (directClip) => {
      if (directClip) return "Bob/Bob_Idle";
      const catalog = await fetchAnimationCatalog();
      const humanIdle = catalog.find((a) => a && a.animationMesh === "Human" && /idle/i.test(a.name || ""));
      return humanIdle ? humanIdle.id : null;
    });
    return defaultIdleClipIdPromise;
  }

  // ---------------------------------------------------------------------------
  // 2D Body Skin & Clothing Compositor (CharacterSmartTexture Equivalent)
  // ---------------------------------------------------------------------------
  class BodyTextureCompositor {
    constructor() {
      this.canvas = document.createElement("canvas");
      this.canvas.width = 256;
      this.canvas.height = 256;
      this.ctx = this.canvas.getContext("2d");

      this.scratchCanvas = document.createElement("canvas");
      this.scratchCanvas.width = 256;
      this.scratchCanvas.height = 256;
      this.scratchCtx = this.scratchCanvas.getContext("2d", { willReadFrequently: true });

      this.texture = null;
    }

    drawLayer(img, tintColor, width, height) {
      if (!img) return;
      if (!tintColor || isNearWhite(tintColor)) {
        this.ctx.drawImage(img, 0, 0, width, height);
        return;
      }
      if (this.scratchCanvas.width !== width || this.scratchCanvas.height !== height) {
        this.scratchCanvas.width = width;
        this.scratchCanvas.height = height;
      }
      const sctx = this.scratchCtx;
      sctx.clearRect(0, 0, width, height);
      sctx.drawImage(img, 0, 0, width, height);
      const imageData = sctx.getImageData(0, 0, width, height);
      const data = imageData.data;
      const r = tintColor.r;
      const g = tintColor.g;
      const b = tintColor.b;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue;
        data[i] = Math.round(data[i] * r);
        data[i + 1] = Math.round(data[i + 1] * g);
        data[i + 2] = Math.round(data[i + 2] * b);
      }
      sctx.putImageData(imageData, 0, 0);
      this.ctx.drawImage(this.scratchCanvas, 0, 0, width, height);
    }

    async composite({ isFemale, visual, hairColor, beardColor, wornItems }) {
      const rawSkinIdx = visual?.skinIndex ?? visual?.skinColorIndex ?? visual?.skinTextureIndex ?? 0;
      const skinIdx = Math.max(0, Math.min(4, Math.floor(Number(rawSkinIdx) || 0)));
      const chestHairSuffix = !isFemale && visual?.chestHair ? "a" : "";
      const skinUrl = buildDirectBodyTextureUrl(
        `Body/${isFemale ? "FemaleBody0" : "MaleBody0"}${skinIdx + 1}${chestHairSuffix}.png`
      );
      const hairStubbleUrl = visual?.hairStubble
        ? buildDirectBodyTextureUrl(`Body/Stubble/${isFemale ? "F_Hair_Stubble" : "M_Hair_Stubble"}.png`)
        : "";
      const beardStubbleUrl = !isFemale && visual?.beardStubble
        ? buildDirectBodyTextureUrl("Body/Stubble/M_Beard_Stubble.png")
        : "";

      const overlayEntries = [];
      const maskPartUrls = new Map();
      const allMaskNames = new Set();

      for (const item of wornItems) {
        if (!item.has3dModel && item.baseTexturePath) {
          overlayEntries.push({ item, url: buildTextureUrl(item.baseTexturePath) });
        } else if (item.has3dModel && item.masks.length > 0) {
          for (const partName of expandMaskNames(item.masks)) {
            allMaskNames.add(partName);
          }
        }
      }

      const [skinImg, hairStubbleImg, beardStubbleImg] = await Promise.all([
        loadImage(skinUrl),
        loadImage(hairStubbleUrl),
        loadImage(beardStubbleUrl),
        ...overlayEntries.map((entry) => loadImage(entry.url).then((img) => { entry.img = img; })),
        ...[...allMaskNames].map((partName) => loadImage(buildDirectBodyTextureUrl(`Body/Masks/${partName}.png`)).then((img) => {
          if (img) maskPartUrls.set(partName, img);
        }))
      ]);

      let targetW = Math.max(256, skinImg?.naturalWidth || 256);
      let targetH = Math.max(256, skinImg?.naturalHeight || 256);
      for (const entry of overlayEntries) {
        if (entry.img) {
          targetW = Math.max(targetW, entry.img.naturalWidth || 0);
          targetH = Math.max(targetH, entry.img.naturalHeight || 0);
        }
      }

      if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
        this.canvas.width = targetW;
        this.canvas.height = targetH;
        if (this.texture) {
          this.texture.dispose();
          this.texture = null;
        }
      }

      const ctx = this.ctx;
      ctx.globalCompositeOperation = "source-over";
      ctx.clearRect(0, 0, targetW, targetH);

      if (skinImg) {
        const skinTint = visual?.skinColor ? normalizeColor(visual.skinColor, WHITE_COLOR) : WHITE_COLOR;
        this.drawLayer(skinImg, skinTint, targetW, targetH);
      } else {
        ctx.fillStyle = "#c89d7c";
        ctx.fillRect(0, 0, targetW, targetH);
      }

      if (hairStubbleImg) {
        this.drawLayer(hairStubbleImg, hairColor, targetW, targetH);
      }
      if (beardStubbleImg) {
        this.drawLayer(beardStubbleImg, beardColor, targetW, targetH);
      }

      // Apply 2D clothing overlays and 3D garment masks in BodyLocations order
      const overlayByItem = new Map(overlayEntries.map((e) => [e.item, e.img]));
      for (const item of wornItems) {
        if (!item.has3dModel) {
          const img = overlayByItem.get(item);
          if (img) {
            ctx.globalCompositeOperation = "source-over";
            this.drawLayer(img, item.tintColor, targetW, targetH);
          }
        } else if (item.masks.length > 0) {
          ctx.globalCompositeOperation = "destination-out";
          for (const partName of expandMaskNames(item.masks)) {
            const maskImg = maskPartUrls.get(partName);
            if (maskImg) ctx.drawImage(maskImg, 0, 0, targetW, targetH);
          }
          ctx.globalCompositeOperation = "source-over";
        }
      }

      if (!this.texture && window.THREE) {
        this.texture = new THREE.CanvasTexture(this.canvas);
        this.texture.encoding = THREE.sRGBEncoding;
        this.texture.flipY = true;
      }
      if (this.texture) {
        this.texture.needsUpdate = true;
      }
      return this.texture;
    }

    dispose() {
      if (this.texture) {
        this.texture.dispose();
        this.texture = null;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Character Assembly (Body Model, Pose Mixer, Bone-Synced 3D Attachments)
  // ---------------------------------------------------------------------------
  function prepareBodyModel(model) {
    model.skeleton.pose();
    model.updateMatrixWorld(true);
    const initialBox = new THREE.Box3().setFromObject(model);
    const initialSize = initialBox.getSize(new THREE.Vector3());
    const modelHeight = Math.max(initialSize.y, 0.01);
    model.scale.multiplyScalar(1.8 / modelHeight);
    model.position.set(0, 0, 0);
    model.updateMatrixWorld(true);
    model.traverse((object) => {
      if (!object.isMesh) return;
      object.frustumCulled = false;
      object.castShadow = true;
      object.receiveShadow = true;
      const mats = Array.isArray(object.material) ? object.material : [object.material];
      mats.filter(Boolean).forEach((mat) => {
        if (mat.map) mat.map.encoding = THREE.sRGBEncoding;
        mat.color.setHex(0xffffff);
        mat.alphaTest = 0.5;
        mat.transparent = false;
        mat.needsUpdate = true;
      });
    });
    return model;
  }

  function disposeObjectMaterials(object, excludeMap) {
    if (!object) return;
    object.traverse((node) => {
      if (!node.isMesh) return;
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      for (const mat of mats) {
        if (!mat) continue;
        if (mat.map && mat.map !== excludeMap && !mat.map.userData?.sharedCache) {
          // Only dispose non-cached textures (cached textures live in threeTextureCache)
          if (!threeTextureCache.has(mat.map.userData?.cacheUrl)) {
            mat.map.dispose?.();
          }
        }
        mat.dispose?.();
      }
    });
  }

  class CharacterAssembly {
    constructor(scene) {
      this.scene = scene;
      this.root = new THREE.Group();
      this.scene.add(this.root);
      this.compositor = new BodyTextureCompositor();
      this.bodyModel = null;
      this.bodyGender = null;
      this.bodyBonesByName = new Map();
      this.mixer = null;
      this.action = null;
      this.currentAnimationId = undefined;
      this.skinnedAttachments = [];
      this.staticAttachments = [];
    }

    async ensureBodyModel(isFemale) {
      const genderKey = isFemale ? "female" : "male";
      if (this.bodyModel && this.bodyGender === genderKey) return this.bodyModel;

      const meshName = isFemale ? "Skinned/FemaleBody" : "Skinned/MaleBody";
      const url = `${ANIM_API_BASE}/model?mesh=${encodeURIComponent(meshName)}&gender=${encodeURIComponent(genderKey)}`;
      const template = await loadXTemplate(url);
      if (!template) throw new Error(`Falha ao carregar o modelo base ${meshName}.`);

      const body = instantiateXTemplate(template, { clearDefaultMaps: true, side: THREE.FrontSide });
      prepareBodyModel(body);

      this.clearAttachments();
      if (this.mixer) {
        this.mixer.stopAllAction();
        if (this.bodyModel) this.mixer.uncacheRoot(this.bodyModel);
        this.mixer = null;
        this.action = null;
      }
      if (this.bodyModel) {
        this.root.remove(this.bodyModel);
        disposeObjectMaterials(this.bodyModel, this.compositor.texture);
      }

      this.bodyModel = body;
      this.bodyGender = genderKey;
      this.bodyBonesByName = new Map(body.skeleton.bones.map((b) => [b.name, b]));
      this.root.add(body);
      return body;
    }

    applyBodyCanvasTexture(canvasTexture) {
      if (!this.bodyModel || !canvasTexture) return;
      this.bodyModel.traverse((node) => {
        if (!node.isMesh) return;
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        for (const mat of mats) {
          if (!mat) continue;
          mat.map = canvasTexture;
          mat.color.setHex(0xffffff);
          mat.alphaTest = 0.5;
          mat.transparent = false;
          mat.needsUpdate = true;
        }
      });
    }

    clearAttachments() {
      for (const entry of this.skinnedAttachments) {
        if (entry.mesh.parent) entry.mesh.parent.remove(entry.mesh);
        disposeObjectMaterials(entry.mesh);
      }
      for (const mesh of this.staticAttachments) {
        if (mesh.parent) mesh.parent.remove(mesh);
        disposeObjectMaterials(mesh);
      }
      this.skinnedAttachments = [];
      this.staticAttachments = [];
    }

    buildAttachmentSpecs(catalogIndex, visual, isFemale, hairColor, beardColor, wornItems) {
      const specs = [];
      const { hairStyle, beardStyle } = resolveHairAndBeard(catalogIndex, visual, isFemale, wornItems);

      if (hairStyle) {
        specs.push({
          modelPath: hairStyle.model,
          texturePath: hairStyle.texture || "F_Hair_White",
          tintColor: hairColor,
          isStatic: false,
          attachBone: "Bip01_Head"
        });
      }
      if (beardStyle) {
        specs.push({
          modelPath: beardStyle.model,
          texturePath: beardStyle.texture || "F_Hair_White",
          tintColor: beardColor,
          isStatic: false,
          attachBone: "Bip01_Head"
        });
      }
      for (const item of wornItems) {
        if (!item.has3dModel || !item.modelPath) continue;
        specs.push({
          modelPath: item.modelPath,
          texturePath: item.texture3dPath,
          tintColor: item.tintColor || WHITE_COLOR,
          isStatic: item.isStatic,
          attachBone: item.attachBone || "Bip01_Head"
        });
      }
      return specs;
    }

    async loadAttachmentMesh(spec) {
      const modelUrl = buildClothingModelUrl(spec.modelPath);
      if (!modelUrl) return null;
      const texUrl = spec.texturePath ? buildTextureUrl(spec.texturePath) : "";

      const [template, loadedTex] = await Promise.all([
        loadXTemplate(modelUrl),
        texUrl ? loadThreeTexture(texUrl) : Promise.resolve(null)
      ]);
      if (!template) return null;

      const mesh = instantiateXTemplate(template, {
        clearDefaultMaps: Boolean(loadedTex),
        side: THREE.DoubleSide
      });
      if (!mesh) return null;

      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (!mat) continue;
        if (loadedTex) mat.map = loadedTex;
        applyThreeMaterialColor(mat, spec.tintColor);
        mat.needsUpdate = true;
      }

      const isStatic = spec.isStatic || !mesh.isSkinnedMesh || !mesh.skeleton;
      return { mesh, isStatic, attachBone: spec.attachBone };
    }

    attachLoadedMeshes(loadedItems) {
      this.clearAttachments();
      if (!this.bodyModel) return;

      for (const item of loadedItems) {
        if (!item || !item.mesh) continue;
        const { mesh, isStatic, attachBone } = item;

        if (isStatic) {
          const bone = this.bodyBonesByName.get(attachBone) || this.bodyBonesByName.get("Bip01_Head");
          if (!bone) {
            disposeObjectMaterials(mesh);
            continue;
          }
          mesh.position.set(0, 0, 0);
          mesh.rotation.set(0, 0, 0);
          mesh.scale.set(1, 1, 1);
          bone.add(mesh);
          this.staticAttachments.push(mesh);
        } else {
          mesh.position.set(0, 0, 0);
          mesh.rotation.set(0, 0, 0);
          mesh.scale.set(1, 1, 1);
          this.bodyModel.add(mesh);
          const bonePairs = [];
          for (const itemBone of mesh.skeleton.bones) {
            const bodyBone = this.bodyBonesByName.get(itemBone.name);
            if (bodyBone) bonePairs.push([bodyBone, itemBone]);
          }
          this.skinnedAttachments.push({ mesh, bonePairs });
        }
      }
      this.syncSkinnedAttachments();
    }

    syncSkinnedAttachments() {
      if (!this.bodyModel) return;
      for (const attachment of this.skinnedAttachments) {
        for (let i = 0; i < attachment.bonePairs.length; i++) {
          const pair = attachment.bonePairs[i];
          const bodyBone = pair[0];
          const itemBone = pair[1];
          itemBone.position.copy(bodyBone.position);
          itemBone.quaternion.copy(bodyBone.quaternion);
          itemBone.scale.copy(bodyBone.scale);
          itemBone.updateMatrixWorld(true);
        }
        attachment.mesh.updateMatrixWorld(true);
      }
    }

    async applyPose(animationId, options = {}) {
      this.currentAnimationId = animationId;
      if (!this.bodyModel) return;

      if (this.mixer) {
        this.mixer.stopAllAction();
        this.mixer.uncacheRoot(this.bodyModel);
        this.mixer = null;
        this.action = null;
      }

      const resolvedId = await resolvePoseAnimationId(animationId);
      if (!this.bodyModel) return;
      if (!resolvedId || resolvedId === "bind" || resolvedId === "reset") {
        this.bodyModel.skeleton.pose();
        this.bodyModel.updateMatrixWorld(true);
        this.syncSkinnedAttachments();
        return;
      }

      const rawClip = await loadRawClip(resolvedId);
      if (!this.bodyModel) return;
      if (!rawClip) {
        this.bodyModel.skeleton.pose();
        this.bodyModel.updateMatrixWorld(true);
        this.syncSkinnedAttachments();
        return;
      }

      const threeClip = buildThreeClip(rawClip, this.bodyModel, `${resolvedId}|${this.bodyGender}`);
      if (!threeClip) {
        this.bodyModel.skeleton.pose();
        this.bodyModel.updateMatrixWorld(true);
        this.syncSkinnedAttachments();
        return;
      }

      this.bodyModel.skeleton.pose();
      this.mixer = new THREE.AnimationMixer(this.bodyModel);
      this.action = this.mixer.clipAction(threeClip);
      this.action.reset();
      this.action.setLoop(THREE.LoopRepeat, Infinity);
      this.action.timeScale = Number.isFinite(options.timeScale) ? options.timeScale : 1;
      this.action.play();
      this.mixer.update(options.initialTime ?? 0.001);
      this.bodyModel.updateMatrixWorld(true);
      this.syncSkinnedAttachments();
    }

    async updateAppearance(visualInput, genderInput, catalog, options = {}) {
      const shouldAbort = options.shouldAbort || (() => false);
      const { visual, isFemale } = unwrapVisualInput(visualInput, genderInput);
      const catalogIndex = getCatalogIndex(catalog);
      const hairColor = normalizeColor(visual?.hairColor, DEFAULT_HAIR_COLOR);
      const beardColor = normalizeColor(visual?.beardColor, hairColor);

      let wornItems = resolveWornItems(catalogIndex, visual, isFemale, null);
      const hasUnresolvedFullType = wornItems.some((item) => !item.meta && item.entry?.fullType && !item.entry?.baseTexture);
      if (hasUnresolvedFullType) {
        const itemsLookup = await fetchItemsClothingLookup();
        if (shouldAbort()) return;
        wornItems = resolveWornItems(catalogIndex, visual, isFemale, itemsLookup);
      }

      const specs = this.buildAttachmentSpecs(catalogIndex, visual, isFemale, hairColor, beardColor, wornItems);

      const genderChanged = !this.bodyModel || this.bodyGender !== (isFemale ? "female" : "male");
      await this.ensureBodyModel(isFemale);
      if (shouldAbort()) return;

      const [canvasTex, loadedMeshes] = await Promise.all([
        this.compositor.composite({ isFemale, visual, hairColor, beardColor, wornItems }),
        Promise.all(specs.map((spec) => this.loadAttachmentMesh(spec)))
      ]);
      if (shouldAbort()) {
        for (const item of loadedMeshes) {
          if (item?.mesh) disposeObjectMaterials(item.mesh);
        }
        return;
      }

      this.applyBodyCanvasTexture(canvasTex);
      this.attachLoadedMeshes(loadedMeshes.filter(Boolean));

      if (options.skipPose) return;

      if (options.forcePose || genderChanged) {
        const poseId = this.currentAnimationId !== undefined
          ? this.currentAnimationId
          : (options.defaultPose || await resolveDefaultIdleClipId());
        if (shouldAbort()) return;
        await this.applyPose(poseId);
      } else {
        this.bodyModel.updateMatrixWorld(true);
        this.syncSkinnedAttachments();
      }
    }

    dispose() {
      this.clearAttachments();
      if (this.mixer) {
        this.mixer.stopAllAction();
        if (this.bodyModel) this.mixer.uncacheRoot(this.bodyModel);
        this.mixer = null;
        this.action = null;
      }
      if (this.bodyModel) {
        this.root.remove(this.bodyModel);
        disposeObjectMaterials(this.bodyModel, this.compositor.texture);
        this.bodyModel = null;
      }
      this.compositor.dispose();
      this.scene.remove(this.root);
    }
  }

  // ---------------------------------------------------------------------------
  // Scene Lighting & Camera Framing Helpers
  // ---------------------------------------------------------------------------
  function addStandardLighting(scene) {
    scene.add(new THREE.HemisphereLight(0xd7eaff, 0x263142, 1.45));
    const keyLight = new THREE.DirectionalLight(0xffedcf, 2.15);
    keyLight.position.set(-2.5, 3.5, 4.8);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x70b7ff, 1.0);
    rimLight.position.set(2.8, -2.4, 2.4);
    scene.add(rimLight);
  }

  function addSubtleFloorGrid(scene) {
    const grid = new THREE.GridHelper(4, 24, 0x467086, 0x284353);
    grid.rotation.x = Math.PI / 2;
    grid.position.z = 0.002;
    const mats = Array.isArray(grid.material) ? grid.material : [grid.material];
    for (const mat of mats) {
      mat.transparent = true;
      mat.opacity = 0.38;
      mat.depthWrite = false;
    }
    scene.add(grid);
    return grid;
  }

  function frameCharacterCamera(camera, controls, targetZ = 0.86, distanceFactor = 1.42, dirVec = null) {
    const target = new THREE.Vector3(0, 0, targetZ);
    const verticalFov = THREE.MathUtils.degToRad(camera.fov);
    const modelHeight = 1.8;
    const distance = (modelHeight / (2 * Math.tan(verticalFov / 2))) * distanceFactor;
    const direction = (dirVec || new THREE.Vector3(0, 1, 0.08)).clone().normalize();
    camera.position.copy(target).addScaledVector(direction, distance);
    if (controls) {
      controls.target.copy(target);
      controls.update();
    } else {
      camera.lookAt(target);
    }
  }

  // ---------------------------------------------------------------------------
  // Public API 1: Interactive 3D Viewport
  // ---------------------------------------------------------------------------
  function createNoopViewport() {
    const noop = async () => {};
    return {
      updateAppearance: noop,
      setPose: noop,
      rotateBy: () => {},
      resetCamera: () => {},
      resize: () => {},
      dispose: () => {},
      update: noop,
      setNpc: noop,
      setAppearance: noop,
      rotate: () => {},
      rotateLeft: () => {},
      rotateRight: () => {},
      setAnimation: noop,
      destroy: () => {}
    };
  }

  function createViewport(containerEl, options = {}) {
    if (!containerEl || !window.THREE || !THREE.XLoader || !THREE.OrbitControls) {
      return createNoopViewport();
    }

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        preserveDrawingBuffer: false,
        powerPreference: "high-performance"
      });
    } catch (err) {
      options.onError?.(err);
      return createNoopViewport();
    }

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 1, 0.01, 100);
    camera.up.set(0, 0, 1);

    renderer.setPixelRatio(options.pixelRatio || Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.setClearColor(options.clearColor ?? 0x0a111a, options.clearAlpha ?? 0);
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.setAttribute("aria-label", "Prévia 3D do personagem");
    containerEl.insertBefore(renderer.domElement, containerEl.firstChild);

    addStandardLighting(scene);
    if (options.showGrid !== false) {
      addSubtleFloorGrid(scene);
    }

    const controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.075;
    controls.minDistance = 0.55;
    controls.maxDistance = 12;
    controls.maxPolarAngle = Math.PI * 0.94;
    frameCharacterCamera(camera, controls, 0.84, 1.38);

    const assembly = new CharacterAssembly(scene);
    if (options.animationId || options.pose) {
      assembly.currentAnimationId = options.animationId || options.pose;
    }
    const clock = new THREE.Clock();
    let disposed = false;
    let rafId = 0;
    let updateToken = 0;
    let poseToken = 0;
    let lastCatalog = options.catalog || null;
    let initialPoseApplied = false;

    const resize = () => {
      if (disposed || !containerEl) return;
      const width = Math.max(1, containerEl.clientWidth || 1);
      const height = Math.max(1, containerEl.clientHeight || 1);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };

    let resizeObserver = null;
    if (typeof ResizeObserver === "function") {
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(containerEl);
    }
    window.addEventListener("resize", resize);
    resize();

    const tick = () => {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.1);
      if (assembly.mixer) {
        assembly.mixer.update(dt);
        assembly.syncSkinnedAttachments();
      }
      controls.update();
      renderer.render(scene, camera);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    const setPose = async (animationId) => {
      if (disposed) return;
      const token = ++poseToken;
      if (!assembly.bodyModel) {
        assembly.currentAnimationId = animationId;
        return;
      }
      await assembly.applyPose(animationId);
      if (token !== poseToken || disposed) return;
    };

    const initialPoseOption = options.animationId || options.defaultPose || options.pose;
    const updateAppearance = async (visual, gender, catalog) => {
      if (disposed) return;
      const token = ++updateToken;
      const activeCatalog = catalog || lastCatalog || {};
      if (catalog) lastCatalog = catalog;

      const isFirstPose = !initialPoseApplied;
      try {
        await assembly.updateAppearance(visual, gender, activeCatalog, {
          defaultPose: initialPoseOption,
          forcePose: isFirstPose,
          shouldAbort: () => token !== updateToken || disposed
        });
        if (token === updateToken && !disposed) {
          initialPoseApplied = true;
        }
      } catch (err) {
        options.onError?.(err);
      }
    };

    const rotateBy = (rad) => {
      if (disposed) return;
      const delta = Number(rad);
      if (Number.isFinite(delta)) assembly.root.rotation.z += delta;
    };

    const resetCamera = () => {
      if (disposed) return;
      assembly.root.rotation.z = 0;
      frameCharacterCamera(camera, controls, 0.84, 1.38);
    };

    const dispose = () => {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(rafId);
      if (resizeObserver) resizeObserver.disconnect();
      window.removeEventListener("resize", resize);
      assembly.dispose();
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === containerEl) {
        containerEl.removeChild(renderer.domElement);
      }
    };

    if (options.npc) {
      updateAppearance(options.npc, options.npc.gender, options.catalog);
    }

    return {
      updateAppearance,
      setPose,
      rotateBy,
      resetCamera,
      resize,
      dispose,
      update: (npcOrVisual, catalog) => updateAppearance(npcOrVisual, npcOrVisual?.gender, catalog),
      setNpc: (npc, catalog) => updateAppearance(npc, npc?.gender, catalog),
      setAppearance: (visual, clothing, gender) => updateAppearance(clothing ? { ...(visual || {}), clothing } : visual, gender),
      rotate: rotateBy,
      rotateLeft: () => rotateBy(-Math.PI / 6),
      rotateRight: () => rotateBy(Math.PI / 6),
      setAnimation: setPose,
      destroy: dispose
    };
  }

  // ---------------------------------------------------------------------------
  // Public API 2: Singleton Offscreen Thumbnail Renderer (220x220, Queued, Cached)
  // ---------------------------------------------------------------------------
  const thumbnailCache = new Map();
  let thumbnailQueue = Promise.resolve();
  let thumbSingleton = null;
  let thumbWebglUnavailable = false;

  function getThumbnailContext() {
    if (thumbWebglUnavailable) return null;
    if (thumbSingleton) return thumbSingleton;
    if (!window.THREE || !THREE.XLoader) return null;
    try {
      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        preserveDrawingBuffer: true,
        powerPreference: "high-performance"
      });
      renderer.setPixelRatio(1);
      renderer.setSize(THUMBNAIL_SIZE, THUMBNAIL_SIZE, false);
      renderer.outputEncoding = THREE.sRGBEncoding;
      renderer.setClearColor(0x000000, 0);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(32, 1, 0.01, 50);
      camera.up.set(0, 0, 1);
      addStandardLighting(scene);
      frameCharacterCamera(camera, null, 0.86, 1.35, new THREE.Vector3(-0.18, 1, 0.08));

      const assembly = new CharacterAssembly(scene);
      thumbSingleton = { renderer, scene, camera, assembly };
      return thumbSingleton;
    } catch {
      thumbWebglUnavailable = true;
      return null;
    }
  }

  function rememberThumbnail(cacheKey, dataUrl) {
    if (!dataUrl) return;
    if (thumbnailCache.size >= MAX_THUMBNAIL_CACHE) {
      const oldestKey = thumbnailCache.keys().next().value;
      if (oldestKey !== undefined) thumbnailCache.delete(oldestKey);
    }
    thumbnailCache.set(cacheKey, dataUrl);
  }

  function getThumbnailDescriptor(npc, catalog) {
    const { visual, isFemale } = unwrapVisualInput(npc, npc?.gender);
    const genderKey = isFemale ? "female" : "male";
    const hasCatalog = Boolean(catalog && (catalog.clothingMeta || catalog.clothingItems || catalog.clothing || catalog.hairStyles));
    const cacheKey = `${hasCatalog ? "c1" : "c0"}:${computeJsonHash({ gender: genderKey, visual })}`;
    return { visual, genderKey, cacheKey };
  }

  async function renderThumbnailInternal(npc, catalog) {
    const { visual, genderKey, cacheKey } = getThumbnailDescriptor(npc, catalog);
    if (thumbnailCache.has(cacheKey)) {
      return thumbnailCache.get(cacheKey);
    }

    const ctx = getThumbnailContext();
    if (!ctx) return null;
    if (ctx.renderer.getContext()?.isContextLost?.()) {
      ctx.assembly.dispose();
      ctx.renderer.dispose();
      thumbSingleton = null;
      return null;
    }

    await ctx.assembly.updateAppearance(visual, genderKey, catalog || {}, { skipPose: true });
    const poseId = ctx.assembly.currentAnimationId !== undefined
      ? ctx.assembly.currentAnimationId
      : await resolveDefaultIdleClipId();
    await ctx.assembly.applyPose(poseId, { initialTime: 0.001 });

    ctx.scene.updateMatrixWorld(true);
    ctx.renderer.clear();
    ctx.renderer.render(ctx.scene, ctx.camera);

    const dataUrl = ctx.renderer.domElement.toDataURL("image/png");
    rememberThumbnail(cacheKey, dataUrl);
    return dataUrl;
  }

  function renderThumbnail(npc, catalog) {
    const { cacheKey } = getThumbnailDescriptor(npc, catalog);
    if (thumbnailCache.has(cacheKey)) {
      return Promise.resolve(thumbnailCache.get(cacheKey));
    }

    const task = thumbnailQueue.then(() => renderThumbnailInternal(npc, catalog).catch(() => null));
    thumbnailQueue = task.then(() => undefined, () => undefined);
    return task;
  }

  window.NpcStudio3D = {
    createViewport,
    renderThumbnail
  };
})();
