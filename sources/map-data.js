/**
 * Living Survivors AI - map-data.js
 * Indexa as cidades, ruas e residências reais do Project Zomboid Build 42
 * diretamente dos arquivos oficiais do jogo (worldmap.xml, streets.xml, worldmap-annotations.lua).
 */

const fs = require("fs");
const path = require("path");

const DEFAULT_PZ_MAP_DIR = "G:\\Steam\\steamapps\\common\\ProjectZomboid\\media\\maps\\Muldraugh, KY";
const ROOT_DIR = path.join(__dirname, "..");
const RESOURCES_DIR = path.join(ROOT_DIR, "resources");
const INDEX_FILE = path.join(RESOURCES_DIR, "pz-map-index.json");
const VECTOR_FILE = path.join(RESOURCES_DIR, "pz-map-vector.json");
const ZLEVELS_FILE = path.join(RESOURCES_DIR, "pz-map-zlevels.json");

const FALLBACK_TOWNS = [
  { id: "WestPoint", name: "West Point", x: 11654, y: 6864, radius: 1300 },
  { id: "Riverside", name: "Riverside", x: 6450, y: 5430, radius: 1300 },
  { id: "Muldraugh", name: "Muldraugh", x: 10754, y: 9926, radius: 1300 },
  { id: "Brandenburg", name: "Brandenburg", x: 2056, y: 6070, radius: 1100 },
  { id: "Ekron", name: "Ekron", x: 634, y: 9746, radius: 900 },
  { id: "Irvington", name: "Irvington", x: 2427, y: 14185, radius: 1200 },
  { id: "EchoCreek", name: "Echo Creek", x: 3589, y: 10952, radius: 1000 },
  { id: "Louisville", name: "Louisville", x: 13077, y: 2238, radius: 2600 },
  { id: "MarchRidge", name: "March Ridge", x: 10130, y: 12801, radius: 900 },
  { id: "FallasLake", name: "Fallas Lake", x: 7253, y: 8279, radius: 900 },
  { id: "Rosewood", name: "Rosewood", x: 8159, y: 11661, radius: 1100 },
  { id: "ValleyStation", name: "Valley Station", x: 13447, y: 5278, radius: 1400 }
];

function findNearestTown(x, y, towns) {
  let best = null;
  let bestDist = Infinity;
  for (const t of towns) {
    const dx = x - t.x;
    const dy = y - t.y;
    const d = Math.hypot(dx, dy);
    if (d < bestDist) {
      bestDist = d;
      best = t;
    }
  }
  if (!best) return { name: "Knox Country", dist: 0 };
  if (bestDist > (best.radius || 1400)) {
    return { name: `Zona Rural (${best.name})`, dist: Math.round(bestDist), baseTown: best.name };
  }
  return { name: best.name, dist: Math.round(bestDist), baseTown: best.name };
}

function parseTowns(mapDir) {
  const annFile = path.join(mapDir, "worldmap-annotations.lua");
  if (!fs.existsSync(annFile)) return FALLBACK_TOWNS;

  const text = fs.readFileSync(annFile, "utf8");
  const radiusMap = new Map(FALLBACK_TOWNS.map(t => [t.id, t.radius]));
  const nameMap = new Map(FALLBACK_TOWNS.map(t => [t.id, t.name]));
  const towns = [];
  const re = /addUntranslatedText\("MapLabel_([A-Za-z0-9_]+)",\s*"text-town",\s*(\d+),\s*(\d+)\)/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const id = m[1];
    towns.push({
      id,
      name: nameMap.get(id) || id.replace(/([A-Z])/g, " $1").trim(),
      x: Number(m[2]),
      y: Number(m[3]),
      radius: radiusMap.get(id) || 1200
    });
  }
  return towns.length > 0 ? towns : FALLBACK_TOWNS;
}

function parseStreets(mapDir) {
  const streetsFile = path.join(mapDir, "streets.xml");
  if (!fs.existsSync(streetsFile)) return [];
  const text = fs.readFileSync(streetsFile, "utf8");
  const streets = [];
  const streetRe = /<street\s+name="([^"]+)"(?:\s+width="([\d.]+)")?[^>]*>([\s\S]*?)<\/street>/g;
  const ptRe = /<point\s+x="(-?[\d.]+)"\s+y="(-?[\d.]+)"/g;
  let m;
  while ((m = streetRe.exec(text)) !== null) {
    const name = m[1];
    const width = Number(m[2] || 8);
    const body = m[3];
    let sx = 0, sy = 0, count = 0;
    const pts = [];
    let pm;
    ptRe.lastIndex = 0;
    while ((pm = ptRe.exec(body)) !== null) {
      const px = Math.round(Number(pm[1]));
      const py = Math.round(Number(pm[2]));
      pts.push(px, py);
      sx += px;
      sy += py;
      count++;
    }
    if (count > 0) {
      streets.push({
        name,
        width,
        pts,
        x: Math.round(sx / count),
        y: Math.round(sy / count)
      });
    }
  }
  return streets;
}

function findNearestStreet(x, y, streets) {
  let bestName = "";
  let bestDist = Infinity;
  for (const s of streets) {
    const d = Math.abs(x - s.x) + Math.abs(y - s.y);
    if (d < bestDist) {
      bestDist = d;
      bestName = s.name;
    }
  }
  return bestDist <= 650 ? bestName : "";
}

function buildMapIndex(mapDir = DEFAULT_PZ_MAP_DIR) {
  const xmlPath = path.join(mapDir, "worldmap.xml");
  if (!fs.existsSync(xmlPath)) {
    throw new Error(`worldmap.xml não encontrado em: ${mapDir}`);
  }

  const towns = parseTowns(mapDir);
  const streets = parseStreets(mapDir);
  const xml = fs.readFileSync(xmlPath, "utf8");

  const residences = [];
  const landmarks = [];

  // Processa por blocos de <cell x=".." y="..">
  const cellRe = /<cell\s+x="(\d+)"\s+y="(\d+)">([\s\S]*?)<\/cell>/g;
  const featRe = /<feature>([\s\S]*?)<\/feature>/g;
  const ptRe = /<point\s+x="(\d+)"\s+y="(\d+)"\s*\/>/g;
  const bldgRe = /<property\s+name="building"\s+value="([^"]+)"\s*\/>/;

  let cm;
  while ((cm = cellRe.exec(xml)) !== null) {
    const cellX = Number(cm[1]) * 300;
    const cellY = Number(cm[2]) * 300;
    const cellBody = cm[3];

    let fm;
    featRe.lastIndex = 0;
    while ((fm = featRe.exec(cellBody)) !== null) {
      const featBody = fm[1];
      const bm = bldgRe.exec(featBody);
      if (!bm) continue;
      const bType = bm[1];
      if (bType !== "Residential" && bType !== "Medical" && bType !== "CommunityServices" && bType !== "RestaurantsAndEntertainment" && bType !== "RetailAndCommercial") {
        continue;
      }

      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      let count = 0;
      let pm;
      ptRe.lastIndex = 0;
      while ((pm = ptRe.exec(featBody)) !== null) {
        const wx = cellX + Number(pm[1]);
        const wy = cellY + Number(pm[2]);
        if (wx < minX) minX = wx;
        if (wx > maxX) maxX = wx;
        if (wy < minY) minY = wy;
        if (wy > maxY) maxY = wy;
        count++;
      }
      if (count < 3) continue;

      const w = maxX - minX;
      const h = maxY - minY;
      // Filtra estruturas minusculas (galpoes de 1x1 ou muros) para garantir interior spawnavel
      if (w < 4 || h < 4) continue;

      const cx = Math.round((minX + maxX) / 2);
      const cy = Math.round((minY + maxY) / 2);
      const townInfo = findNearestTown(cx, cy, towns);
      const street = findNearestStreet(cx, cy, streets);

      const entry = {
        x: cx,
        y: cy,
        z: 0,
        w,
        h,
        town: townInfo.name,
        baseTown: townInfo.baseTown || townInfo.name,
        street: street || "Estrada Local",
        type: bType
      };

      if (bType === "Residential") {
        residences.push(entry);
      } else {
        landmarks.push(entry);
      }
    }
  }

  const index = {
    version: "B42",
    generatedAt: new Date().toISOString(),
    sourceDir: mapDir,
    towns,
    totalResidences: residences.length,
    totalLandmarks: landmarks.length,
    residences,
    landmarks
  };

  fs.writeFileSync(INDEX_FILE, JSON.stringify(index), "utf8");
  return index;
}

let cachedIndex = null;

function getMapIndex() {
  if (cachedIndex) return cachedIndex;
  if (fs.existsSync(INDEX_FILE)) {
    try {
      cachedIndex = JSON.parse(fs.readFileSync(INDEX_FILE, "utf8"));
      return cachedIndex;
    } catch (e) {}
  }
  if (fs.existsSync(path.join(DEFAULT_PZ_MAP_DIR, "worldmap.xml"))) {
    cachedIndex = buildMapIndex(DEFAULT_PZ_MAP_DIR);
    return cachedIndex;
  }
  return {
    version: "B42-fallback",
    towns: FALLBACK_TOWNS,
    totalResidences: 0,
    totalLandmarks: 0,
    residences: [],
    landmarks: []
  };
}

function pickRandomResidence(townFilter = "", targetZ = null) {
  const idx = getMapIndex();
  const vec = getVectorMapData();
  const clean = String(townFilter || "").trim().toLowerCase();
  const hasCityFilter = clean && clean !== "random" && clean !== "aleatório" && clean !== "aleatorio";
  const zReq = (targetZ !== null && targetZ !== undefined && targetZ !== "") ? Math.round(Number(targetZ)) : null;

  // Se foi pedido um andar especifico diferente de 0, ou aleatoriamente (20%) quando cidade estiver livre
  const tryZ = (zReq !== null && zReq !== 0) ? zReq : (!hasCityFilter && Math.random() < 0.2 ? (Math.random() < 0.5 ? -1 : 1) : 0);
  if (tryZ !== 0) {
    let rooms = getFloorRooms(tryZ);
    if (rooms.length > 0) {
      if (hasCityFilter) {
        const filtered = rooms.filter(rm => {
          const t = findNearestTown(rm[0] + rm[2] / 2, rm[1] + rm[3] / 2, idx.towns || FALLBACK_TOWNS);
          return String(t.baseTown || t.name || "").toLowerCase() === clean;
        });
        if (filtered.length > 0) rooms = filtered;
      }
      const pick = rooms[Math.floor(Math.random() * rooms.length)];
      const cx = Math.round(pick[0] + pick[2] / 2);
      const cy = Math.round(pick[1] + pick[3] / 2);
      const tInfo = findNearestTown(cx, cy, idx.towns || FALLBACK_TOWNS);
      const street = findNearestStreet(cx, cy, vec.streets || []);
      return {
        x: cx,
        y: cy,
        z: tryZ,
        w: pick[2],
        h: pick[3],
        town: tInfo.name,
        baseTown: tInfo.baseTown || tInfo.name,
        street: street || "Estrada Local",
        type: tryZ < 0 ? `Subterrâneo (${pick[4] || "porão"})` : `Andar +${tryZ} (${pick[4] || "sala"})`
      };
    }
  }

  const list = idx.residences || [];
  if (list.length === 0) {
    const t = idx.towns?.[0] || FALLBACK_TOWNS[0];
    return { x: t.x, y: t.y, z: 0, town: t.name, baseTown: t.name, street: "Centro", type: "Residential" };
  }
  let pool = list;
  if (hasCityFilter) {
    const filtered = list.filter(r =>
      String(r.town || "").toLowerCase() === clean ||
      String(r.baseTown || "").toLowerCase() === clean
    );
    if (filtered.length > 0) pool = filtered;
  }
  return pool[Math.floor(Math.random() * pool.length)];
}

function buildVectorMapData(mapDir = DEFAULT_PZ_MAP_DIR) {
  const xmlPath = path.join(mapDir, "worldmap.xml");
  if (!fs.existsSync(xmlPath)) {
    throw new Error(`worldmap.xml não encontrado em: ${mapDir}`);
  }

  const towns = parseTowns(mapDir);
  const streets = parseStreets(mapDir);
  const xml = fs.readFileSync(xmlPath, "utf8");

  const water = [];
  const roads = [];
  const buildings = [];
  let minWX = Infinity, maxWX = -Infinity, minWY = Infinity, maxWY = -Infinity;

  const cellRe = /<cell\s+x="(\d+)"\s+y="(\d+)">([\s\S]*?)<\/cell>/g;
  const featRe = /<feature>([\s\S]*?)<\/feature>/g;
  const geomRe = /<geometry\s+type="([^"]+)">/;
  const coordsRe = /<coordinates>([\s\S]*?)<\/coordinates>/;
  const ptRe = /<point\s+x="(-?\d+(?:\.\d+)?)"\s+y="(-?\d+(?:\.\d+)?)"/g;
  const propRe = /<property\s+name="([^"]+)"\s+value="([^"]+)"\s*\/>/g;

  let cm;
  while ((cm = cellRe.exec(xml)) !== null) {
    const cellX = Number(cm[1]) * 300;
    const cellY = Number(cm[2]) * 300;
    if (cellX < minWX) minWX = cellX;
    if (cellX + 300 > maxWX) maxWX = cellX + 300;
    if (cellY < minWY) minWY = cellY;
    if (cellY + 300 > maxWY) maxWY = cellY + 300;

    const cellBody = cm[3];
    let fm;
    featRe.lastIndex = 0;
    while ((fm = featRe.exec(cellBody)) !== null) {
      const featBody = fm[1];
      let bldg = "", hw = "", wat = "", rail = "";
      let pr;
      propRe.lastIndex = 0;
      while ((pr = propRe.exec(featBody)) !== null) {
        if (pr[1] === "building") bldg = pr[2];
        else if (pr[1] === "highway") hw = pr[2];
        else if (pr[1] === "water") wat = pr[2];
        else if (pr[1] === "railway") rail = pr[2];
      }

      if (!bldg && !hw && !wat && !rail) continue;

      const gm = geomRe.exec(featBody);
      const isLine = (gm && gm[1] === "LineString") ? 1 : 0;
      const cmCoords = coordsRe.exec(featBody);
      const coordBody = cmCoords ? cmCoords[1] : featBody;

      const pts = [];
      let bMinX = Infinity, bMaxX = -Infinity, bMinY = Infinity, bMaxY = -Infinity;
      let pm;
      ptRe.lastIndex = 0;
      while ((pm = ptRe.exec(coordBody)) !== null) {
        const wx = cellX + Number(pm[1]);
        const wy = cellY + Number(pm[2]);
        pts.push(wx, wy);
        if (wx < bMinX) bMinX = wx;
        if (wx > bMaxX) bMaxX = wx;
        if (wy < bMinY) bMinY = wy;
        if (wy > bMaxY) bMaxY = wy;
      }
      if (pts.length < 4) continue;

      if (wat) {
        water.push(pts);
      } else if (hw || rail) {
        const t = rail ? "r" : (hw === "primary" ? "p" : (hw === "secondary" ? "s" : (hw === "tertiary" ? "t" : "l")));
        roads.push([t, pts, isLine]);
      } else if (bldg) {
        const cat = bldg === "Residential" ? 0
          : (bldg === "RetailAndCommercial" || bldg === "RestaurantsAndEntertainment" || bldg === "CommunityServices" || bldg === "Medical" ? 1 : 2);
        buildings.push([bMinX, bMinY, Math.max(1, bMaxX - bMinX), Math.max(1, bMaxY - bMinY), cat]);
      }
    }
  }

  const vec = {
    version: "B42",
    bounds: {
      minX: Number.isFinite(minWX) ? minWX : 0,
      minY: Number.isFinite(minWY) ? minWY : 0,
      maxX: Number.isFinite(maxWX) ? maxWX : 19800,
      maxY: Number.isFinite(maxWY) ? maxWY : 16200
    },
    towns,
    streets: streets.slice(0, 2000).map(s => ({ name: s.name, x: s.x, y: s.y })),
    streetLines: streets.slice(0, 2000).map(s => [s.width, s.pts]),
    water,
    roads,
    buildings
  };
  fs.writeFileSync(VECTOR_FILE, JSON.stringify(vec), "utf8");
  return vec;
}

let cachedVector = null;

function getVectorMapData() {
  if (cachedVector) return cachedVector;
  if (fs.existsSync(VECTOR_FILE)) {
    try {
      cachedVector = JSON.parse(fs.readFileSync(VECTOR_FILE, "utf8"));
      return cachedVector;
    } catch (e) {}
  }
  if (fs.existsSync(path.join(DEFAULT_PZ_MAP_DIR, "worldmap.xml"))) {
    cachedVector = buildVectorMapData(DEFAULT_PZ_MAP_DIR);
    return cachedVector;
  }
  return { version: "fallback", bounds: { minX: 0, minY: 0, maxX: 16000, maxY: 16000 }, towns: FALLBACK_TOWNS, streets: [], water: [], roads: [], buildings: [] };
}

function buildZLevelsData(mapDir = DEFAULT_PZ_MAP_DIR) {
  if (!fs.existsSync(mapDir)) {
    throw new Error(`Diretório do mapa não encontrado: ${mapDir}`);
  }
  const files = fs.readdirSync(mapDir).filter(f => /^\d+_\d+\.lotheader$/.test(f));
  const byZ = {};
  const floorCounts = {};
  let minZ = 0, maxZ = 0;

  for (const f of files) {
    const m = /^(\d+)_(\d+)\.lotheader$/.exec(f);
    if (!m) continue;
    const cx = Number(m[1]) * 256;
    const cy = Number(m[2]) * 256;
    const buf = fs.readFileSync(path.join(mapDir, f));
    if (buf.length < 16 || buf.toString("ascii", 0, 4) !== "LOTH") continue;

    let off = 4;
    const ver = buf.readInt32LE(off); off += 4;
    const tileCount = buf.readInt32LE(off); off += 4;
    for (let i = 0; i < tileCount; i++) {
      const nl = buf.indexOf(0x0a, off);
      if (nl < 0) { off = buf.length; break; }
      off = nl + 1;
    }
    if (off >= buf.length) continue;
    if (ver === 0) off += 1;
    off += 8; // width, height
    if (ver === 0) {
      off += 4;
    } else {
      off += 8; // minLevel, maxLevel
    }
    if (off + 4 > buf.length) continue;

    const roomCount = buf.readInt32LE(off); off += 4;
    for (let r = 0; r < roomCount; r++) {
      const nl = buf.indexOf(0x0a, off);
      if (nl < 0) break;
      const rName = buf.toString("utf8", off, nl).trim();
      off = nl + 1;
      if (off + 8 > buf.length) break;
      const z = buf.readInt32LE(off); off += 4;
      const rectCount = buf.readInt32LE(off); off += 4;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;

      const zKey = String(z);
      if (!byZ[zKey]) {
        byZ[zKey] = [];
        floorCounts[zKey] = 0;
      }

      for (let k = 0; k < rectCount; k++) {
        if (off + 16 > buf.length) break;
        const rx = buf.readInt32LE(off);
        const ry = buf.readInt32LE(off + 4);
        const rw = buf.readInt32LE(off + 8);
        const rh = buf.readInt32LE(off + 12);
        off += 16;
        byZ[zKey].push([cx + rx, cy + ry, rw, rh, rName]);
        floorCounts[zKey]++;
      }
      if (off + 4 > buf.length) break;
      const objCount = buf.readInt32LE(off);
      off += 4 + objCount * 12;
    }
  }

  const data = {
    version: "B42",
    minZ,
    maxZ,
    floorCounts,
    byZ
  };
  fs.writeFileSync(ZLEVELS_FILE, JSON.stringify(data), "utf8");
  return data;
}

let cachedZLevels = null;

function getZLevelsData() {
  if (cachedZLevels) return cachedZLevels;
  if (fs.existsSync(ZLEVELS_FILE)) {
    try {
      cachedZLevels = JSON.parse(fs.readFileSync(ZLEVELS_FILE, "utf8"));
      return cachedZLevels;
    } catch (e) {}
  }
  if (fs.existsSync(DEFAULT_PZ_MAP_DIR)) {
    cachedZLevels = buildZLevelsData(DEFAULT_PZ_MAP_DIR);
    return cachedZLevels;
  }
  return { version: "fallback", minZ: 0, maxZ: 0, floorCounts: { "0": 0 }, byZ: { "0": [] } };
}

function getFloorRooms(z = 0) {
  const zl = getZLevelsData();
  return zl.byZ?.[String(Math.round(Number(z) || 0))] || [];
}

function describeCoord(x, y, z = 0) {
  const idx = getMapIndex();
  const vec = getVectorMapData();
  const zi = Math.round(Number(z) || 0);
  const town = findNearestTown(x, y, idx.towns || FALLBACK_TOWNS);
  const street = findNearestStreet(x, y, vec.streets || []);
  let insideRoom = null;
  for (const rm of getFloorRooms(zi)) {
    if (x >= rm[0] && x <= rm[0] + rm[2] && y >= rm[1] && y <= rm[1] + rm[3]) {
      insideRoom = rm[4] || "Cômodo";
      break;
    }
  }
  let insideBuilding = null;
  let houseNumber = null;
  let isGarage = false;
  for (const b of (vec.buildings || [])) {
    if (x >= b[0] && x <= b[0] + b[2] && y >= b[1] && y <= b[1] + b[3]) {
      isGarage = b[6] === "garagem";
      if (isGarage) {
        insideBuilding = "Garagem da Residência";
      } else {
        insideBuilding = b[4] === 0 ? "Residência" : (b[4] === 1 ? "Comércio / Serviço" : "Industrial / Prédio");
      }
      if (b[5] !== undefined && b[5] !== null) houseNumber = b[5];
      break;
    }
  }
  const buildingWithNum = insideBuilding
    ? (houseNumber !== null ? `${insideBuilding} ${houseNumber}` : insideBuilding)
    : null;
  const buildingLabel = insideRoom
    ? `${buildingWithNum || (zi < 0 ? "Subterrâneo / Bunker" : "Prédio")} · Sala: ${insideRoom}`
    : (buildingWithNum || (zi === 0 ? "Área Externa / Terreno" : `Sem estrutura no Z=${zi}`));
  return {
    x: Math.round(x),
    y: Math.round(y),
    z: zi,
    town: town.name,
    baseTown: town.baseTown || town.name,
    street: street || "Estrada Local",
    roomName: insideRoom || "",
    houseNumber,
    isGarage,
    buildingType: insideBuilding || "",
    buildingLabel
  };
}

function distanceToMapEntry(x, y, entry) {
  const left = Number(entry?.x) || 0;
  const top = Number(entry?.y) || 0;
  const right = left + (Number(entry?.w) || 0);
  const bottom = top + (Number(entry?.h) || 0);
  const dx = x < left ? left - x : (x > right ? x - right : 0);
  const dy = y < top ? top - y : (y > bottom ? y - bottom : 0);
  return Math.hypot(dx, dy);
}

function getNearbyMapLocations(x, y, radius = 500, limit = 12) {
  const px = Number(x);
  const py = Number(y);
  if (!Number.isFinite(px) || !Number.isFinite(py)) return [];

  const maxRadius = Math.max(0, Math.min(5000, Number(radius) || 500));
  const maxItems = Math.max(1, Math.min(50, Math.round(Number(limit) || 12)));
  const index = getMapIndex();
  const entries = [
    ...(Array.isArray(index.landmarks) ? index.landmarks : []).map((entry) => ({ ...entry, mapKind: "landmark" })),
    ...(Array.isArray(index.residences) ? index.residences : []).map((entry) => ({ ...entry, mapKind: "residence" }))
  ];

  return entries
    .map((entry) => ({ ...entry, distance: Math.round(distanceToMapEntry(px, py, entry)) }))
    .filter((entry) => entry.distance <= maxRadius)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, maxItems);
}

module.exports = {
  buildMapIndex,
  getMapIndex,
  pickRandomResidence,
  buildVectorMapData,
  getVectorMapData,
  buildZLevelsData,
  getZLevelsData,
  getFloorRooms,
  describeCoord,
  getNearbyMapLocations,
  FALLBACK_TOWNS
};
