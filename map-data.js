/**
 * Living Survivors AI - map-data.js
 * Indexa as cidades, ruas e residências reais do Project Zomboid Build 42
 * diretamente dos arquivos oficiais do jogo (worldmap.xml, streets.xml, worldmap-annotations.lua).
 */

const fs = require("fs");
const path = require("path");

const DEFAULT_PZ_MAP_DIR = "G:\\Steam\\steamapps\\common\\ProjectZomboid\\media\\maps\\Muldraugh, KY";
const INDEX_FILE = path.join(__dirname, "pz-map-index.json");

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
  if (!best) return { name: "Knox County", dist: 0 };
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
  const streetRe = /<street\s+name="([^"]+)"[^>]*>([\s\S]*?)<\/street>/g;
  const ptRe = /<point\s+x="([\d.]+)"\s+y="([\d.]+)"/g;
  let m;
  while ((m = streetRe.exec(text)) !== null) {
    const name = m[1];
    const body = m[2];
    let sx = 0, sy = 0, count = 0;
    let pm;
    ptRe.lastIndex = 0;
    while ((pm = ptRe.exec(body)) !== null) {
      sx += Number(pm[1]);
      sy += Number(pm[2]);
      count++;
    }
    if (count > 0) {
      streets.push({
        name,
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

function pickRandomResidence(townFilter = "") {
  const idx = getMapIndex();
  const list = idx.residences || [];
  if (list.length === 0) {
    const t = idx.towns?.[0] || FALLBACK_TOWNS[0];
    return { x: t.x, y: t.y, z: 0, town: t.name, baseTown: t.name, street: "Centro", type: "Residential" };
  }
  const clean = String(townFilter || "").trim().toLowerCase();
  let pool = list;
  if (clean && clean !== "random" && clean !== "aleatório" && clean !== "aleatorio") {
    const filtered = list.filter(r =>
      String(r.town || "").toLowerCase() === clean ||
      String(r.baseTown || "").toLowerCase() === clean
    );
    if (filtered.length > 0) pool = filtered;
  }
  return pool[Math.floor(Math.random() * pool.length)];
}

module.exports = {
  buildMapIndex,
  getMapIndex,
  pickRandomResidence,
  FALLBACK_TOWNS
};
