"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const xpMultipliers = require("../resources/public/pz-xp-multipliers.js");

test("PZ B42 XPBoost levels match IsoGameCharacter.AddXP multipliers", () => {
  assert.equal(xpMultipliers.getXpBoostMultiplier("Cooking", 0), 0.25);
  assert.equal(xpMultipliers.getXpBoostMultiplier("Cooking", 1), 1);
  assert.equal(xpMultipliers.getXpBoostMultiplier("Cooking", 2), 1.33);
  assert.equal(xpMultipliers.getXpBoostMultiplier("Cooking", 3), 1.66);
  assert.equal(xpMultipliers.getXpBoostMultiplier("Cooking", 8), 1.66);
  assert.equal(xpMultipliers.getXpBoostMultiplier("Sprinting", 0), 1);
  assert.equal(xpMultipliers.getXpBoostMultiplier("Sprinting", 1), 1.25);
  assert.equal(xpMultipliers.getXpBoostMultiplier("Fitness", 3), 1);
  assert.equal(xpMultipliers.getXpBoostMultiplier("Strength", 3), 1);
});

test("build multipliers use 0.25x as 1x and include the selected XP traits", () => {
  assert.equal(xpMultipliers.getBuildXpMultiplier({ perkId: "Cooking", boostLevel: 0 }), 1);
  assert.equal(xpMultipliers.getBuildXpMultiplier({ perkId: "Cooking", boostLevel: 1 }), 4);
  assert.equal(xpMultipliers.getBuildXpMultiplier({ perkId: "Cooking", boostLevel: 2 }), 1.33 / 0.25);
  assert.equal(xpMultipliers.getBuildXpMultiplier({ perkId: "Cooking", boostLevel: 3 }), 1.66 / 0.25);
  assert.equal(xpMultipliers.getBuildXpMultiplier({ perkId: "Cooking", boostLevel: 10 }), 1.66 / 0.25);
  assert.equal(xpMultipliers.getBuildXpMultiplier({ perkId: "Sprinting", boostLevel: 0 }), 4);
  assert.equal(xpMultipliers.getBuildXpMultiplier({ perkId: "Sprinting", boostLevel: 1 }), 5);
  assert.equal(xpMultipliers.getBuildXpMultiplier({ perkId: "Strength", boostLevel: 5 }), 4);
  assert.equal(xpMultipliers.getBuildXpMultiplier({
    perkId: "Cooking",
    boostLevel: 2,
    traitIds: ["fastlearner", "crafty"]
  }), (1.33 * 1.3 * 1.3) / 0.25);
  assert.equal(xpMultipliers.getBuildXpMultiplier({
    perkId: "SmallBlade",
    boostLevel: 2,
    traitIds: ["pacifist"]
  }), (1.33 * 0.75) / 0.25);
});

test("displayed multipliers correspond to PZ's raw XP rate", () => {
  assert.equal(xpMultipliers.getBuildXpRate({ perkId: "Cooking", boostLevel: 0 }), 0.25);
  assert.equal(xpMultipliers.getBuildXpRate({ perkId: "Cooking", boostLevel: 3 }), 1.66);
  assert.equal(xpMultipliers.formatXpMultiplier(xpMultipliers.getBuildXpMultiplier({ perkId: "Cooking", boostLevel: 0 })), "×1,00");
  assert.equal(xpMultipliers.formatXpMultiplier(xpMultipliers.getBuildXpMultiplier({ perkId: "Cooking", boostLevel: 1 })), "×4,00");
  assert.equal(xpMultipliers.formatXpMultiplier(xpMultipliers.getBuildXpMultiplier({ perkId: "Cooking", boostLevel: 2 })), "×5,32");
  assert.equal(xpMultipliers.formatXpMultiplier(xpMultipliers.getBuildXpMultiplier({ perkId: "Cooking", boostLevel: 3 })), "×6,64");
});
