/**
 * API local para o visualizador 3D de assets do Project Zomboid.
 */

const fs = require("fs");
const path = require("path");
const { getCatalog, getAnimationFile, getModelFile, getTextureFile } = require("../pz-animation-assets");

function sendAsset(res, filePath, contentType) {
  res.writeHead(200, {
    "Content-Type": contentType,
    "Cache-Control": "private, max-age=3600",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(fs.readFileSync(filePath));
}

module.exports = async function handleAnimationViewerRoutes(req, res, url) {
  if (req.method !== "GET") return false;

  if (url.pathname === "/api/animation-viewer/catalog") {
    const catalog = getCatalog();
    if (!catalog.ok) {
      res.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(catalog));
      return true;
    }
    const groupCounts = {};
    for (const animation of catalog.animations) groupCounts[animation.group] = (groupCounts[animation.group] || 0) + 1;
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, max-age=300" });
    res.end(JSON.stringify({ ok: true, count: catalog.animations.length, groups: groupCounts, animations: catalog.animations }));
    return true;
  }

  if (url.pathname === "/api/animation-viewer/model") {
    const mesh = String(url.searchParams.get("mesh") || "");
    const gender = String(url.searchParams.get("gender") || "male");
    const filePath = getModelFile(mesh, gender);
    if (!filePath) {
      res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: false, error: "Modelo do PZ não encontrado no catálogo local." }));
      return true;
    }
    sendAsset(res, filePath, "application/octet-stream");
    return true;
  }

  if (url.pathname === "/api/animation-viewer/clip") {
    const filePath = getAnimationFile(url.searchParams.get("id"));
    if (!filePath) {
      res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: false, error: "Animação não encontrada no catálogo local." }));
      return true;
    }
    sendAsset(res, filePath, "application/octet-stream");
    return true;
  }

  const texturePrefix = "/api/animation-viewer/texture/";
  if (url.pathname.startsWith(texturePrefix)) {
    let textureName;
    try {
      textureName = decodeURIComponent(url.pathname.slice(texturePrefix.length));
    } catch {
      textureName = "";
    }
    const filePath = getTextureFile(textureName);
    if (!filePath) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Textura do PZ não encontrada.");
      return true;
    }
    const extension = path.extname(filePath).toLowerCase();
    const contentType = extension === ".dds" ? "image/vnd-ms.dds" : extension === ".jpg" || extension === ".jpeg" ? "image/jpeg" : "image/png";
    sendAsset(res, filePath, contentType);
    return true;
  }

  return false;
};
