/**
 * Living Survivors AI - sources/domain/relationship-enums.js
 * Enums imutáveis (Object.freeze) dos 3 status independentes de relacionamento,
 * derivados da fonte única de verdade em sources/relationships.js.
 */

const {
  TRUST_LEVELS,
  FRIENDSHIP_LEVELS,
  ROMANCE_LEVELS,
  getRelationshipEnumsCatalog
} = require("../relationships");

function buildEnum(levels) {
  const map = {};
  for (const item of levels) {
    if (item && item.enumName) {
      map[item.enumName] = item.enumName;
    }
  }
  return Object.freeze(map);
}

const TrustEnum = buildEnum(TRUST_LEVELS);
const FriendshipEnum = buildEnum(FRIENDSHIP_LEVELS);
const RomanceEnum = buildEnum(ROMANCE_LEVELS);

module.exports = {
  TrustEnum,
  FriendshipEnum,
  RomanceEnum,
  getRelationshipEnumsCatalog
};
