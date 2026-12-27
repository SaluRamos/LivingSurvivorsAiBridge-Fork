const test = require("node:test");
const assert = require("node:assert/strict");

const {
  Character,
  CALL_TRUST_THRESHOLD,
  normalizeUnitScore,
  TrustEnum,
  FriendshipEnum,
  RomanceEnum
} = require("../sources/domain/Character");

test("Relationship enums are frozen and populated", () => {
  assert.ok(Object.isFrozen(TrustEnum));
  assert.ok(Object.isFrozen(FriendshipEnum));
  assert.ok(Object.isFrozen(RomanceEnum));
  assert.ok(Object.keys(TrustEnum).length >= 15);
  assert.ok(Object.keys(FriendshipEnum).length >= 15);
  assert.ok(Object.keys(RomanceEnum).length >= 8);
  assert.equal(TrustEnum.NEUTRO, "NEUTRO");
  assert.equal(FriendshipEnum.NEUTRO, "NEUTRO");
  assert.equal(RomanceEnum.DESCONHECIDO, "DESCONHECIDO");
});

test("normalizeUnitScore uses > 2 rule so 1.05 clamps to 1.00 instead of 0.01", () => {
  assert.equal(normalizeUnitScore(1.05), 1.0);
  assert.equal(normalizeUnitScore(75), 0.75);
  assert.equal(normalizeUnitScore(0.55), 0.55);
  assert.equal(normalizeUnitScore(-0.3), 0.0);
});

test("Character enforces minor romance lock when age < 18", () => {
  const minor = Character.create({ fullname: "Lucas", age: 15, gender: "male", romance: 0.9 });
  assert.equal(minor.isMinor(), true);
  assert.equal(minor.romance, 0);
  minor.setRomance(0.8);
  assert.equal(minor.romance, 0);
  const res = minor.applyDeltas({ trustDelta: 0.05, friendshipDelta: 0.05, romanceDelta: 0.1 });
  assert.equal(res.deltas.romanceDelta, 0);
  assert.equal(minor.romance, 0);
});

test("Character canAnswerCalls respects 0.55 trust threshold", () => {
  const c = Character.create({ fullname: "Ana", age: 28, gender: "female", trust: 0.54 });
  assert.equal(CALL_TRUST_THRESHOLD, 0.55);
  assert.equal(c.canAnswerCalls(), false);
  c.setTrust(0.55);
  assert.equal(c.canAnswerCalls(), true);
});

test("Character applyDeltas clamps deltas to [-0.10, +0.10] per turn", () => {
  const c = Character.create({ fullname: "Marcos", age: 35, trust: 0.5, friendship: 0.5, romance: 0.2 });
  const res = c.applyDeltas({ trustDelta: 0.5, friendshipDelta: -0.5, romanceDelta: 0.2 });
  assert.equal(res.deltas.trustDelta, 0.1);
  assert.equal(res.deltas.friendshipDelta, -0.1);
  assert.equal(res.deltas.romanceDelta, 0.1);
  assert.equal(c.trust, 0.6);
  assert.equal(c.friendship, 0.4);
  assert.equal(c.romance, 0.3);
});

test("Character serializes cleanly to JSON and IPC roster entry", () => {
  const c = Character.create({
    id: "gen_test_1",
    fullname: "Elena Silva",
    age: 26,
    gender: "female",
    profession: "Enfermeira",
    spawnLocation: { town: "Louisville", street: "Main St", x: 12000, y: 3000, z: 0 },
    trust: 0.72,
    friendship: 0.65,
    romance: 0.1
  });
  const json = c.toJSON();
  assert.equal(json.id, "gen_test_1");
  assert.equal(json.trust, 0.72);
  const roster = c.toRosterEntry(1);
  assert.equal(roster.freq, 100300);
  assert.equal(roster.freqText, "100.3 MHz");
  assert.equal(roster.x, 12000);
  assert.equal(roster.y, 3000);
});
