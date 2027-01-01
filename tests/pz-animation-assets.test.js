const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const assets = require("../sources/pz-animation-assets");

test("animation mesh definitions keep configured positive and negative prefixes", () => {
  const definitions = assets.readAnimationMeshDefinitions(`
    module Base {
      animationsMesh Human {
        meshFile = Skinned/MaleBody,
        animationDirectory = Bob,
        animationDirectory = Kate,
      }
      animationsMesh Chicken_Hen {
        meshFile = Skinned/Chicken_Hen,
        animationDirectory = Chicken,
        animationPrefix = Chk_,
        animationPrefix = !Chk_Chick_,
      }
    }
  `);

  assert.equal(definitions.length, 2);
  assert.deepEqual(definitions[0].animationDirectories, ["Bob", "Kate"]);
  assert.equal(assets.matchesAnimationPrefixes("Chk_Idle", definitions[1].animationPrefixes), true);
  assert.equal(assets.matchesAnimationPrefixes("Chk_Chick_Idle", definitions[1].animationPrefixes), false);
  assert.equal(assets.matchesAnimationPrefixes("FarmPig_Idle", definitions[1].animationPrefixes), false);
});

test("installed PZ catalog covers the local X animation files and resolves rigs", (t) => {
  assets.resetCache();
  const catalog = assets.getCatalog();
  if (!catalog.ok) {
    t.skip("Project Zomboid media folder is not installed in a supported default location");
    return;
  }

  assert.ok(catalog.animations.length > 2000);
  assert.ok(catalog.animations.some((animation) => animation.id === "Bob/Bob_Idle_Bag"));
  assert.ok(catalog.animations.some((animation) => animation.group === "Zombie"));
  assert.ok(catalog.animations.some((animation) => animation.group === "Cow"));
  assert.ok(assets.getAnimationFile("Bob/Bob_Idle_Bag"));
  assert.equal(assets.getAnimationFile("../../package.json"), null);
  const modRoot = assets.findLocalModRoot();
  if (modRoot) {
    const dance = catalog.animations.find((animation) => animation.id === "preview/Bob/Living_HipHopDance");
    assert.ok(dance);
    assert.equal(dance.name, "Living_HipHopDance · Prévia corrigida");
    assert.equal(dance.group, "Animações do mod");
    assert.equal(catalog.animations.some((animation) => animation.id === "mod/Bob/Living_HipHopDance"), false);
    assert.equal(dance.animationMesh, "Human");
    assert.equal(assets.getAnimationFile(dance.id), path.join(assets.previewRoot, "Bob", "Living_HipHopDance.x"));
  }
  assert.ok(assets.getModelFile("Skinned/MaleBody", "male"));
  assert.ok(assets.getModelFile("Skinned/FemaleBody", "female"));
  assert.ok(assets.getTextureFile("MaleBody02a.png"));
  assert.match(assets.getTextureFile("FootballPants2.png"), /textures[\\/]Body[\\/]FemaleBody01\.png$/i);
  assert.match(assets.getTextureFile("Cow01.png"), /textures[\\/]Body[\\/]Cow_BW_01\.png$/i);
  assert.match(assets.getTextureFile("Male_Scarcrow.png"), /textures[\\/]Body[\\/]Male_Scarecrow\.png$/i);
  assert.equal(assets.getTextureFile("../config.json"), null);
});
