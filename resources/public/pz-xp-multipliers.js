(function (root, factory) {
  "use strict";

  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.PzXpMultipliers = api;
})(typeof window !== "undefined" ? window : null, function () {
  "use strict";

  const SPEED_REDUCTION_EXCLUDED = new Set(["sprinting", "fitness", "strength"]);
  const SPEED_INCREASE_EXCLUDED = new Set(["fitness", "strength"]);
  const PACIFIST_PERKS = new Set([
    "smallblade",
    "longblade",
    "smallblunt",
    "spear",
    "blunt",
    "axe",
    "aiming"
  ]);
  const CRAFTING_PERKS = new Set([
    "masonry",
    "woodwork",
    "pottery",
    "tailoring",
    "cooking",
    "electricity",
    "carving",
    "blacksmith",
    "flintknapping",
    "mechanics",
    "metalwelding",
    "glassmaking"
  ]);

  function normalizeId(value) {
    return String(value || "").trim().replace(/^base:/i, "").toLowerCase();
  }

  // Mirrors IsoGameCharacter.AddXP() in the supplied Build 42 decompilation.
  function getXpBoostMultiplier(perkId, boostLevel) {
    const perk = normalizeId(perkId);
    const level = Math.max(0, Math.floor(Number(boostLevel) || 0));

    if (level === 0) return SPEED_REDUCTION_EXCLUDED.has(perk) ? 1 : 0.25;
    if (level === 1) return perk === "sprinting" ? 1.25 : 1;
    if (level === 2) return SPEED_INCREASE_EXCLUDED.has(perk) ? 1 : 1.33;
    return SPEED_INCREASE_EXCLUDED.has(perk) ? 1 : 1.66;
  }

  function getBuildXpRate({ perkId, boostLevel, traitIds = [] } = {}) {
    const perk = normalizeId(perkId);
    const traits = new Set((Array.isArray(traitIds) ? traitIds : []).map(normalizeId));
    let multiplier = getXpBoostMultiplier(perk, boostLevel);

    if (traits.has("fastlearner") && !SPEED_INCREASE_EXCLUDED.has(perk)) multiplier *= 1.3;
    if (traits.has("slowlearner") && !SPEED_REDUCTION_EXCLUDED.has(perk)) multiplier *= 0.7;
    if (traits.has("pacifist") && PACIFIST_PERKS.has(perk)) multiplier *= 0.75;
    if (traits.has("crafty") && CRAFTING_PERKS.has(perk)) multiplier *= 1.3;

    return multiplier;
  }

  // PZ's ordinary unboosted rate is 0.25x, used as the display's 1.00x base.
  function getBuildXpMultiplier(options = {}) {
    return getBuildXpRate(options) / 0.25;
  }

  function formatXpMultiplier(multiplier) {
    const value = Number(multiplier);
    return Number.isFinite(value)
      ? `×${value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      : "";
  }

  return {
    getXpBoostMultiplier,
    getBuildXpRate,
    getBuildXpMultiplier,
    formatXpMultiplier
  };
});
