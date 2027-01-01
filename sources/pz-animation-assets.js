/**
 * Acesso restrito aos modelos, animações e texturas instalados pelo Project Zomboid.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");

const DEFAULT_MEDIA_DIRS = [
  process.env.PZ_GAME_MEDIA_DIR,
  process.env.PZ_GAME_DIR ? path.join(process.env.PZ_GAME_DIR, "media") : null,
  "G:\\Steam\\steamapps\\common\\ProjectZomboid\\media",
  "C:\\Program Files (x86)\\Steam\\steamapps\\common\\ProjectZomboid\\media"
].filter(Boolean);
const DEFAULT_MOD_ROOTS = [
  process.env.PZ_MOD_ROOT,
  path.join(os.homedir(), "Zomboid", "mods", "LivingSurvivorsAI-Fork")
].filter(Boolean);
const TEXTURE_ALIASES = new Map([
  ["footballpants2.png", "Body/FemaleBody01.png"],
  ["cow01.png", "Body/Cow_BW_01.png"],
  ["rabbit.png", "Body/Rabbit_Cottontail.png"],
  ["chicken01.png", "Body/Chicken.png"],
  ["chick01.png", "Body/Chick.png"],
  ["cockerel01.png", "Body/Cockerel.png"],
  ["farmpig01.png", "Body/FarmPig.png"],
  ["male_scarcrow.png", "Body/Male_Scarecrow.png"],
  ["skeleton_mannequin02.png", "Body/Skeleton_Mannequin.png"]
]);

let cachedMediaDir = null;
let cachedCatalog = null;
let cachedTextureIndex = null;

function findPzMediaDir() {
  if (cachedMediaDir && fs.existsSync(path.join(cachedMediaDir, "anims_X"))) return cachedMediaDir;
  for (const directory of DEFAULT_MEDIA_DIRS) {
    const candidate = path.resolve(directory);
    if (fs.existsSync(path.join(candidate, "anims_X")) && fs.existsSync(path.join(candidate, "models_X"))) {
      cachedMediaDir = candidate;
      return candidate;
    }
  }
  return null;
}

function findLocalModRoot() {
  for (const directory of DEFAULT_MOD_ROOTS) {
    const candidate = path.resolve(directory);
    if (fs.existsSync(path.join(candidate, "42", "media", "anims_X", "Bob"))) return candidate;
  }
  return null;
}

function readAnimationMeshDefinitions(text) {
  const definitions = [];
  const blockRegex = /animationsMesh\s+([\w-]+)\s*\{([^}]*)\}/g;
  for (const match of text.matchAll(blockRegex)) {
    const name = match[1];
    const block = match[2];
    const getValues = (field) => [...block.matchAll(new RegExp(`${field}\\s*=\\s*([^,;\\r\\n]+)`, "g"))]
      .map((value) => value[1].trim());
    const meshFile = getValues("meshFile")[0];
    const animationDirectories = getValues("animationDirectory");
    if (!meshFile || animationDirectories.length === 0) continue;
    definitions.push({
      name,
      meshFile,
      animationDirectories,
      animationPrefixes: getValues("animationPrefix")
    });
  }
  return definitions;
}

function matchesAnimationPrefixes(fileName, prefixes) {
  const required = prefixes.filter((prefix) => !prefix.startsWith("!"));
  const excluded = prefixes.filter((prefix) => prefix.startsWith("!")).map((prefix) => prefix.slice(1));
  if (required.length > 0 && !required.some((prefix) => fileName.startsWith(prefix))) return false;
  return !excluded.some((prefix) => fileName.startsWith(prefix));
}

function listXFiles(directory, animationRoot) {
  const output = [];
  const stack = [directory];
  while (stack.length > 0) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile() && path.extname(entry.name).toLowerCase() === ".x") {
        output.push({
          fullPath,
          fileName: entry.name,
          relativePath: path.relative(animationRoot, fullPath).split(path.sep).join("/")
        });
      }
    }
  }
  return output;
}

const previewRoot = path.resolve(__dirname, "../resources/animation-previews");

function makeModAnimationCatalog(modRoot, preview = false) {
  if (!modRoot && !preview) return [];
  const animationRoot = preview ? previewRoot : path.join(modRoot, "42", "media", "anims_X");
  const humanAnimationDirectory = path.join(animationRoot, "Bob");
  return listXFiles(humanAnimationDirectory, animationRoot).map((file) => ({
    id: `${preview ? "preview" : "mod"}/${file.relativePath.slice(0, -2)}`,
    name: path.parse(file.fileName).name + (preview ? " · Prévia corrigida" : ""),
    group: "Animações do mod",
    animationMesh: "Human",
    mesh: "Skinned/MaleBody",
    source: preview ? "preview" : "mod"
  }));
}

function makeAnimationCatalog(mediaDir, modRoot = findLocalModRoot()) {
  const definitionPath = path.join(mediaDir, "scripts", "generated", "animations_meshes.txt");
  const definitions = readAnimationMeshDefinitions(fs.readFileSync(definitionPath, "utf8"));
  const byId = new Map();
  const availableModels = new Set(["Skinned/FemaleBody"]);
  const definitionsByDirectory = new Map();

  for (const definition of definitions) {
    const modelPath = path.join(mediaDir, "models_X", `${definition.meshFile}.x`);
    if (!fs.existsSync(modelPath)) continue;
    availableModels.add(definition.meshFile);
    for (const directoryName of definition.animationDirectories) {
      if (!definitionsByDirectory.has(directoryName)) definitionsByDirectory.set(directoryName, []);
      definitionsByDirectory.get(directoryName).push(definition);
    }
  }

  // DeerDead has no independent animationsMesh definition. The shipped clips use the stag rig.
  definitionsByDirectory.set("DeerDead", [{
    name: "Deer_Stag",
    meshFile: "Skinned/DeerStag",
    animationPrefixes: []
  }]);

  for (const [directoryName, directoryDefinitions] of definitionsByDirectory) {
    const directoryPath = path.join(mediaDir, "anims_X", directoryName);
    for (const file of listXFiles(directoryPath, path.join(mediaDir, "anims_X"))) {
      const nameWithoutExtension = path.basename(file.fileName, ".x");
      const definition = directoryDefinitions.find((item) => matchesAnimationPrefixes(nameWithoutExtension, item.animationPrefixes))
        || directoryDefinitions[0];
      const id = file.relativePath.slice(0, -2);
      if (byId.has(id)) continue;
      byId.set(id, {
        id,
        name: nameWithoutExtension,
        group: directoryName,
        animationMesh: definition.name,
        mesh: definition.meshFile
      });
    }
  }

  for (const animation of [...makeModAnimationCatalog(modRoot), ...makeModAnimationCatalog(modRoot, true)]) {
    if (animation.source === "mod" && fs.existsSync(path.join(previewRoot, "Bob", `${path.basename(animation.id)}.x`))) continue;
    if (!byId.has(animation.id)) byId.set(animation.id, animation);
  }

  return {
    animations: [...byId.values()].sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name)),
    availableModels
  };
}

function getCatalog() {
  const mediaDir = findPzMediaDir();
  if (!mediaDir) return { ok: false, mediaDir: null, animations: [], error: "Não encontrei a pasta media do Project Zomboid. Defina PZ_GAME_MEDIA_DIR com o caminho local da pasta media." };
  const modRoot = findLocalModRoot();
  if (!cachedCatalog || cachedCatalog.mediaDir !== mediaDir || cachedCatalog.modRoot !== modRoot) {
    try {
      const result = makeAnimationCatalog(mediaDir, modRoot);
      const entryById = new Map(result.animations.map((entry) => [entry.id, entry]));
      cachedCatalog = { mediaDir, modRoot, ...result, entryById };
    } catch (error) {
      return { ok: false, mediaDir, animations: [], error: `Falha ao indexar os assets locais do PZ: ${error.message}` };
    }
  }
  return { ok: true, mediaDir, animations: cachedCatalog.animations };
}

function getAnimationEntry(id) {
  const catalog = getCatalog();
  if (!catalog.ok || !cachedCatalog) return null;
  return cachedCatalog.entryById.get(String(id || "")) || null;
}

function getAnimationFile(id) {
  const entry = getAnimationEntry(id);
  if (!entry || !cachedCatalog) return null;
  if (entry.source === "mod" || entry.source === "preview") {
    const animationRoot = entry.source === "preview" ? previewRoot : path.resolve(cachedCatalog.modRoot, "42", "media", "anims_X");
    const filePath = path.resolve(animationRoot, `${entry.id.slice(entry.source.length + 1)}.x`);
    return filePath.startsWith(animationRoot + path.sep) && fs.existsSync(filePath) ? filePath : null;
  }
  const filePath = path.resolve(cachedCatalog.mediaDir, "anims_X", `${entry.id}.x`);
  const animationRoot = path.resolve(cachedCatalog.mediaDir, "anims_X") + path.sep;
  return filePath.startsWith(animationRoot) && fs.existsSync(filePath) ? filePath : null;
}

function getModelFile(mesh, gender = "male") {
  const entry = getAnimationEntryForMesh(mesh);
  const mediaDir = findPzMediaDir();
  if (!entry || !mediaDir) return null;
  const chosenMesh = entry.animationMesh === "Human" && String(gender).toLowerCase() === "female"
    ? "Skinned/FemaleBody"
    : entry.mesh;
  const filePath = path.resolve(mediaDir, "models_X", `${chosenMesh}.x`);
  const modelRoot = path.resolve(mediaDir, "models_X") + path.sep;
  return filePath.startsWith(modelRoot) && fs.existsSync(filePath) ? filePath : null;
}

function getAnimationEntryForMesh(mesh) {
  const catalog = getCatalog();
  if (!catalog.ok || !cachedCatalog) return null;
  if (mesh === "Skinned/FemaleBody") {
    return { animationMesh: "Human", mesh: "Skinned/MaleBody" };
  }
  if (!cachedCatalog.availableModels.has(mesh)) return null;
  const entry = cachedCatalog.animations.find((item) => item.mesh === mesh);
  return entry || null;
}

function getTextureFile(relativeTexturePath) {
  const mediaDir = findPzMediaDir();
  if (!mediaDir) return null;
  const textureName = String(relativeTexturePath || "").replace(/\\/g, "/");
  if (!textureName || textureName.split("/").some((part) => part === "..") || path.isAbsolute(textureName)) return null;
  const searchRoots = [path.join(mediaDir, "textures"), path.join(mediaDir, "models_X", "Skinned")];
  if (textureName.includes("/")) {
    for (const root of searchRoots) {
      const filePath = path.resolve(root, textureName);
      if (filePath.startsWith(path.resolve(root) + path.sep) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) return filePath;
    }
    return null;
  }
  if (!cachedTextureIndex) {
    cachedTextureIndex = new Map();
    for (const root of searchRoots) {
      for (const file of listAllFiles(root)) {
        if (!cachedTextureIndex.has(path.basename(file).toLowerCase())) cachedTextureIndex.set(path.basename(file).toLowerCase(), file);
      }
    }
  }
  const normalizedName = path.basename(textureName).toLowerCase();
  const exactTexture = cachedTextureIndex.get(normalizedName);
  if (exactTexture) return exactTexture;
  const alias = TEXTURE_ALIASES.get(normalizedName);
  if (!alias) return null;
  const aliasedPath = path.resolve(mediaDir, "textures", alias);
  const textureRoot = path.resolve(mediaDir, "textures") + path.sep;
  return aliasedPath.startsWith(textureRoot) && fs.existsSync(aliasedPath) && fs.statSync(aliasedPath).isFile()
    ? aliasedPath
    : null;
}

function listAllFiles(directory) {
  const files = [];
  const stack = [directory];
  while (stack.length > 0) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const filePath = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(filePath);
      else if (entry.isFile()) files.push(filePath);
    }
  }
  return files;
}

function resetCache() {
  cachedMediaDir = null;
  cachedCatalog = null;
  cachedTextureIndex = null;
}

module.exports = {
  findPzMediaDir,
  findLocalModRoot,
  getCatalog,
  getAnimationFile,
  getAnimationEntry,
  getModelFile,
  getTextureFile,
  readAnimationMeshDefinitions,
  matchesAnimationPrefixes,
  makeModAnimationCatalog,
  makeAnimationCatalog,
  previewRoot,
  resetCache
};
