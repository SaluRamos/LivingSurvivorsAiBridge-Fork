/**
 * routes/pz-assets.js
 * Rotas HTTP para catálogo de personagem, catálogo de itens, ícones (.pack / avulsos),
 * modelos 3D de roupas (.x), texturas e cálculo de carga/inventário do Project Zomboid.
 */

const fs = require("fs");
const path = require("path");
const { findPzMediaDir, getTextureFile } = require("../pz-animation-assets");
const { getIconPngBuffer } = require("../pz/pz-pack-reader");
const { getCharacterCatalog } = require("../pz/pz-character-data");
const { searchItems, calculateNpcInventoryMetrics } = require("../pz/pz-items-catalog");

const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8" };
const MAX_WEIGHT_BODY_BYTES = 2 * 1024 * 1024;

function sendJson(res, status, payload, extraHeaders = {}) {
  res.writeHead(status, { ...JSON_HEADERS, ...extraHeaders });
  res.end(JSON.stringify(payload));
}

function sendBinary(res, buffer, contentType, maxAgeSec = 3600) {
  res.writeHead(200, {
    "Content-Type": contentType,
    "Cache-Control": `private, max-age=${maxAgeSec}`,
    "X-Content-Type-Options": "nosniff"
  });
  res.end(buffer);
}

async function readJsonBody(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > MAX_WEIGHT_BODY_BYTES) {
      throw new Error("O corpo da requisição ultrapassa o limite permitido.");
    }
  }
  if (!raw.trim()) return {};
  const payload = JSON.parse(raw);
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("O corpo precisa ser um objeto JSON.");
  }
  return payload;
}

function hasUnsafePathSegments(relPath) {
  const normalized = String(relPath || "").replace(/\\/g, "/").trim();
  if (!normalized) return true;
  if (/^[A-Za-z]:/.test(normalized) || normalized.startsWith("/") || path.isAbsolute(normalized)) {
    return true;
  }
  const parts = normalized.split("/");
  return parts.some((part) => part === "" || part === "." || part === "..");
}

function findFileCaseInsensitive(rootDir, relativeSegments) {
  let current = path.resolve(rootDir);
  for (let i = 0; i < relativeSegments.length; i++) {
    const targetLower = relativeSegments[i].toLowerCase();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return null;
    }
    const isLast = i === relativeSegments.length - 1;
    const match = entries.find((entry) =>
      entry.name.toLowerCase() === targetLower && (isLast ? entry.isFile() : entry.isDirectory())
    );
    if (!match) return null;
    current = path.join(current, match.name);
  }
  return current;
}

function resolveFileInsideRoot(rootDir, relNormalized) {
  const absRoot = path.resolve(rootDir);
  const absTarget = path.resolve(absRoot, relNormalized);
  const rootPrefix = absRoot.toLowerCase() + path.sep;
  if (!absTarget.toLowerCase().startsWith(rootPrefix)) {
    return null;
  }
  if (fs.existsSync(absTarget) && fs.statSync(absTarget).isFile()) {
    return absTarget;
  }
  return findFileCaseInsensitive(absRoot, relNormalized.split("/"));
}

function resolveClothingModelRequest(mediaDir, rawQueryPath) {
  const cleaned = String(rawQueryPath || "")
    .trim()
    .replace(/\\/g, "/")
    .replace(/^x:/i, "")
    .replace(/^media\/models_X\//i, "")
    .replace(/^\/+/, "");

  if (!cleaned || hasUnsafePathSegments(cleaned)) {
    return { ok: false, status: 400, error: "Caminho de modelo inválido." };
  }

  const ext = path.posix.extname(cleaned).toLowerCase();
  if (ext && ext !== ".x") {
    return { ok: false, status: 400, error: "Apenas arquivos .x dentro de media/models_X/ são permitidos." };
  }

  const relWithExt = ext ? cleaned : `${cleaned}.x`;
  const modelsRoot = path.join(mediaDir, "models_X");
  const absRoot = path.resolve(modelsRoot);
  const absCandidate = path.resolve(absRoot, relWithExt);
  if (!absCandidate.toLowerCase().startsWith(absRoot.toLowerCase() + path.sep)) {
    return { ok: false, status: 400, error: "Caminho fora de media/models_X/." };
  }

  const filePath = resolveFileInsideRoot(modelsRoot, relWithExt);
  if (!filePath) {
    return { ok: false, status: 404, error: "Modelo 3D de roupa não encontrado." };
  }
  return { ok: true, filePath };
}

const BODY_TEXTURE_ALIASES = new Map([
  ["malebody_full.png", "Body/MaleBody01.png"],
  ["femalebody_full.png", "Body/FemaleBody01.png"],
  ["footballpants2.png", "Body/FemaleBody01.png"]
]);

function resolveTextureRequest(mediaDir, rawRelPath) {
  const cleaned = String(rawRelPath || "")
    .trim()
    .replace(/\\/g, "/")
    .replace(/^media\/textures\//i, "")
    .replace(/^\/+/, "");

  if (!cleaned || hasUnsafePathSegments(cleaned)) {
    return { ok: false, status: 400, error: "Caminho de textura inválido." };
  }

  const ext = path.posix.extname(cleaned).toLowerCase();
  const relWithExt = ext ? cleaned : `${cleaned}.png`;
  const aliasedRel = BODY_TEXTURE_ALIASES.get(relWithExt.toLowerCase()) || relWithExt;
  if (ext && ![".png", ".dds", ".jpg", ".jpeg", ".webp", ".tga"].includes(ext)) {
    return { ok: false, status: 400, error: "Extensão de textura não suportada." };
  }

  const texturesRoot = path.join(mediaDir, "textures");
  const absRoot = path.resolve(texturesRoot);
  const absCandidate = path.resolve(absRoot, aliasedRel);
  if (!absCandidate.toLowerCase().startsWith(absRoot.toLowerCase() + path.sep)) {
    return { ok: false, status: 400, error: "Caminho fora de media/textures/." };
  }

  const direct = resolveFileInsideRoot(texturesRoot, aliasedRel);
  if (direct) return { ok: true, filePath: direct };

  const fallback = getTextureFile(aliasedRel) || (ext ? null : getTextureFile(cleaned));
  if (fallback) return { ok: true, filePath: fallback };

  return { ok: false, status: 404, error: "Textura do PZ não encontrada." };
}

function getTextureContentType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".dds") return "image/vnd-ms.dds";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  return "image/png";
}

async function handlePzAssetsRoutes(req, res, url) {
  if ((url.pathname === "/api/pz/character-catalog" || url.pathname === "/api/pz/catalog") && req.method === "GET") {
    const catalog = getCharacterCatalog();
    if (!catalog.ok) {
      sendJson(res, 503, catalog);
      return true;
    }
    sendJson(res, 200, catalog, { "Cache-Control": "private, max-age=300" });
    return true;
  }

  if (url.pathname === "/api/pz/items" && req.method === "GET") {
    const result = searchItems({
      q: url.searchParams.get("q") || "",
      category: url.searchParams.get("category") || "",
      itemType: url.searchParams.get("itemType") || "",
      fullType: url.searchParams.get("fullType") || ""
    });
    if (!result.ok) {
      sendJson(res, 503, result);
      return true;
    }
    sendJson(res, 200, result, { "Cache-Control": "private, max-age=300" });
    return true;
  }

  const iconPrefix = "/api/pz/icon/";
  if (url.pathname.startsWith(iconPrefix) && req.method === "GET") {
    let iconName;
    try {
      iconName = decodeURIComponent(url.pathname.slice(iconPrefix.length));
    } catch {
      sendJson(res, 400, { ok: false, error: "Nome de ícone malformado." });
      return true;
    }

    if (!iconName || iconName.includes("..")) {
      sendJson(res, 400, { ok: false, error: "Nome de ícone inválido." });
      return true;
    }

    const mediaDir = findPzMediaDir();
    if (!mediaDir) {
      sendJson(res, 503, { ok: false, error: "Pasta media do Project Zomboid não encontrada." });
      return true;
    }

    const fallbackParam = url.searchParams.get("fallback");
    const allowFallback = fallbackParam === "1" || fallbackParam === "true";
    const pngBuffer = getIconPngBuffer(iconName, { fallback: allowFallback });
    if (!pngBuffer) {
      sendJson(res, 404, { ok: false, error: "Ícone não encontrado." });
      return true;
    }

    sendBinary(res, pngBuffer, "image/png", 3600);
    return true;
  }

  if (url.pathname === "/api/pz/clothing-model" && req.method === "GET") {
    const mediaDir = findPzMediaDir();
    if (!mediaDir) {
      sendJson(res, 503, { ok: false, error: "Pasta media do Project Zomboid não encontrada." });
      return true;
    }

    const resolved = resolveClothingModelRequest(mediaDir, url.searchParams.get("path"));
    if (!resolved.ok) {
      sendJson(res, resolved.status, { ok: false, error: resolved.error });
      return true;
    }

    sendBinary(res, fs.readFileSync(resolved.filePath), "application/octet-stream", 3600);
    return true;
  }

  const texturePrefix = "/api/pz/texture/";
  if (url.pathname.startsWith(texturePrefix) && req.method === "GET") {
    let rawTexturePath;
    try {
      rawTexturePath = decodeURIComponent(url.pathname.slice(texturePrefix.length));
    } catch {
      sendJson(res, 400, { ok: false, error: "Caminho de textura malformado." });
      return true;
    }

    const mediaDir = findPzMediaDir();
    if (!mediaDir) {
      sendJson(res, 503, { ok: false, error: "Pasta media do Project Zomboid não encontrada." });
      return true;
    }

    const resolved = resolveTextureRequest(mediaDir, rawTexturePath);
    if (!resolved.ok) {
      sendJson(res, resolved.status, { ok: false, error: resolved.error });
      return true;
    }

    sendBinary(res, fs.readFileSync(resolved.filePath), getTextureContentType(resolved.filePath), 3600);
    return true;
  }

  if (url.pathname === "/api/pz/calculate-weight" && req.method === "POST") {
    let payload;
    try {
      payload = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
      return true;
    }

    const metrics = calculateNpcInventoryMetrics({
      items: payload.items !== undefined ? payload.items : payload.inventory,
      skills: payload.skills,
      strengthLevel: payload.strengthLevel !== undefined ? payload.strengthLevel : payload.strength
    });
    sendJson(res, 200, { ok: true, ...metrics });
    return true;
  }

  return false;
}

handlePzAssetsRoutes.resolveClothingModelRequest = resolveClothingModelRequest;
handlePzAssetsRoutes.resolveTextureRequest = resolveTextureRequest;

module.exports = handlePzAssetsRoutes;
