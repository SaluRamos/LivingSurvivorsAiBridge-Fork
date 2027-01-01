const path = require("path");

function resolveStaticAssetPath(publicDir, assetFile) {
  return path.isAbsolute(assetFile)
    ? path.resolve(assetFile)
    : path.resolve(publicDir, assetFile);
}

module.exports = { resolveStaticAssetPath };
