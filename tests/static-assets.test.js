const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { resolveStaticAssetPath } = require("../sources/static-assets");

test("resolveStaticAssetPath keeps absolute vendor files outside the public directory", () => {
  const publicDir = path.join(process.cwd(), "resources", "public");
  const vendorFile = require.resolve("three/build/three.js");
  const resolved = resolveStaticAssetPath(publicDir, vendorFile);

  assert.equal(resolved, path.resolve(vendorFile));
  assert.equal(fs.existsSync(resolved), true);
});

test("resolveStaticAssetPath resolves bundled public files under the public directory", () => {
  const publicDir = path.join(process.cwd(), "resources", "public");
  assert.equal(
    resolveStaticAssetPath(publicDir, "animation-viewer.js"),
    path.join(publicDir, "animation-viewer.js")
  );
});
