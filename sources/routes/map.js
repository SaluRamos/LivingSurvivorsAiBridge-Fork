/**
 * routes/map.js
 * Rotas do mapa interativo do Project Zomboid Build 42.
 */

const { getMapIndex, getVectorMapData, getZLevelsData, getFloorRooms, describeCoord } = require("../map-data");
const { getConfig } = require("../config-store");

module.exports = async function handleMapRoutes(req, res, url) {
  const config = getConfig();
  // API: Dados do Mapa Build 42 (Cidades e Residencias)
  if (url.pathname === "/api/map/towns" && req.method === "GET") {
    const idx = getMapIndex();
    const counts = {};
    for (const r of (idx.residences || [])) {
      const k = r.baseTown || r.town;
      counts[k] = (counts[k] || 0) + 1;
    }
    const towns = (idx.towns || []).map(t => ({
      ...t,
      residenceCount: counts[t.name] || 0
    }));
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, totalResidences: idx.totalResidences || 0, towns }));
    return true;
  }

  if (url.pathname === "/api/map/residences" && req.method === "GET") {
    const idx = getMapIndex();
    const townQ = String(url.searchParams.get("town") || "").trim().toLowerCase();
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit") || 50)));
    let list = idx.residences || [];
    if (townQ && townQ !== "random" && townQ !== "aleatório") {
      list = list.filter(r =>
        String(r.town || "").toLowerCase().includes(townQ) ||
        String(r.baseTown || "").toLowerCase().includes(townQ)
      );
    }
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, total: list.length, residences: list.slice(0, limit) }));
    return true;
  }

  if (url.pathname === "/api/map/vector" && req.method === "GET") {
    const vec = getVectorMapData();
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, ...vec }));
    return true;
  }

  if (url.pathname === "/api/map/zlevels" && req.method === "GET") {
    const zl = getZLevelsData();
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, minZ: zl.minZ, maxZ: zl.maxZ, floorCounts: zl.floorCounts || {} }));
    return true;
  }

  if (url.pathname === "/api/map/floor" && req.method === "GET") {
    const z = Math.round(Number(url.searchParams.get("z") || 0));
    const rooms = getFloorRooms(z);
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, z, rooms }));
    return true;
  }

  if (url.pathname === "/api/map/describe" && req.method === "GET") {
    const x = Number(url.searchParams.get("x") || 0);
    const y = Number(url.searchParams.get("y") || 0);
    const z = Number(url.searchParams.get("z") || 0);
    const info = describeCoord(x, y, z);
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, ...info }));
    return true;
  }
  return false;
};
