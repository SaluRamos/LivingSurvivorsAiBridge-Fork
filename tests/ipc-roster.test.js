const test = require("node:test");
const assert = require("node:assert/strict");

const {
  buildRosterPayload,
  buildRelationshipEnumsPayload,
  checkEnumRequestsFromGame,
  getIpcStatus
} = require("../sources/ipc-bridge");
const { Character } = require("../sources/domain/Character");

test("buildRelationshipEnumsPayload exports non-empty trust, friendship, and romance catalogs", () => {
  const enumsPayload = buildRelationshipEnumsPayload();
  assert.equal(typeof checkEnumRequestsFromGame, "function");
  assert.equal(enumsPayload.trust.length, 20);
  assert.equal(enumsPayload.friendship.length, 20);
  assert.equal(enumsPayload.romance.length, 10);
  assert.equal(enumsPayload.trust[0].minScore, 0);
  assert.equal(enumsPayload.trust[19].maxScore, 1);
  assert.equal(enumsPayload.romance[0].label, "Desconhecido");
});

test("getIpcStatus returns valid IPC state including boolean zomboidProcAlive without ReferenceError", () => {
  const st = getIpcStatus();
  assert.equal(typeof st.zomboidDetected, "boolean");
  assert.equal(typeof st.zomboidProcAlive, "boolean");
  assert.equal(typeof st.activeIpcDir, "string");
  assert.ok(Array.isArray(st.watchedIpcDirs));
});

test("buildRosterPayload converts Character records to compact IPC roster entries", () => {
  const input = [
    Character.create({
      id: "gen_1",
      fullname: "Marcos Silva",
      gender: "male",
      age: 34,
      profession: "Mecânico",
      spawnLocation: { town: "Louisville", street: "Main St", x: 12416, y: 3344, z: 0 },
      trust: 0.72,
      friendship: 0.61,
      romance: 0.15
    }).toJSON(),
    {
      id: "gen_minor",
      fullname: "Lucas Lima",
      gender: "male",
      age: 15,
      profession: "Estudante",
      spawnLocation: { town: "Muldraugh", street: "Oak Rd", x: 10600, y: 9800, z: 0 },
      trust: 1.05,
      friendship: 80,
      romance: 0.9
    },
    {
      // Sem coordenadas válidas -> deve ser ignorado no roster
      id: "gen_no_coords",
      fullname: "Sem Local",
      age: 25
    }
  ];

  const payload = buildRosterPayload(input);
  assert.ok(payload.updatedAt);
  assert.equal(payload.npcs.length, 2);

  const [first, second] = payload.npcs;
  assert.equal(first.id, "gen_1");
  assert.equal(first.freq, 100100);
  assert.equal(first.freqText, "100.1 MHz");
  assert.equal(first.trust, 0.72);
  assert.equal(first.friendship, 0.61);
  assert.equal(first.romance, 0.15);
  assert.ok(typeof first.trustLabel === "string" && first.trustLabel.length > 0);
  assert.ok(typeof first.friendshipLabel === "string" && first.friendshipLabel.length > 0);
  assert.ok(typeof first.romanceLabel === "string" && first.romanceLabel.length > 0);

  assert.equal(second.id, "gen_minor");
  assert.equal(second.freq, 100300);
  assert.equal(second.freqText, "100.3 MHz");
  assert.equal(second.trust, 1.0, "1.05 must clamp to 1.00 (never 0.01)");
  assert.equal(second.friendship, 0.8, "legacy 80 must normalize to 0.80");
  assert.equal(second.romance, 0, "minor romance must stay locked at 0");
  assert.equal(second.romanceLabel, "", "minor romanceLabel must be empty");
});
