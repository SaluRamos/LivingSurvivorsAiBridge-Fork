const test = require("node:test");
const assert = require("node:assert/strict");

const { enrichWorldTelemetry, summarizeWorldTelemetry } = require("../sources/domain/world-telemetry");

test("world telemetry enrichment combines coordinates with nearby map businesses", () => {
  const enriched = enrichWorldTelemetry({
    schemaVersion: 1,
    center: { x: 12560, y: 1105, z: 0 },
    location: { kind: "business", x: 12560, y: 1105, z: 0, name: "Loja" }
  });

  assert.equal(enriched.location.town, "Louisville");
  assert.ok(enriched.location.buildingType);
  assert.ok(Array.isArray(enriched.nearbyBusinesses));
  assert.ok(enriched.nearbyBusinesses.length > 0);
  assert.ok(enriched.nearbyBusinesses.every((entry) => typeof entry.typeLabel === "string"));
});

test("world telemetry prompt summary includes threats, NPC names, vehicles, and familiarity", () => {
  const summary = summarizeWorldTelemetry({
    center: { x: 12560, y: 1105, z: 0 },
    location: { kind: "business", name: "Mercado", buildingType: "varejo", town: "Louisville", street: "Dixie Highway" },
    zombies: { nearby: 4, pursuing: 2, nearbyWithoutTarget: 2, summary: "2 perseguem o grupo" },
    objects: ["machado", "garrafa de água"],
    nearbyNpcs: [{ id: "npc-2", fullname: "Ana Silva" }, { id: "npc-3", fullname: "João Lima" }],
    groupCount: 3,
    groupMembers: [{ fullname: "Jogador" }, { fullname: "Ana Silva" }, { fullname: "João Lima" }],
    vehicles: [{ name: "Chevalier D6", drivable: true, fuelPct: 55, conditionPct: 82, ownership: "do grupo" }],
    visitedAreas: [{ areaId: "house-1", name: "Casa do rio", visitCount: 9, familiarity: 0.8, isBase: true }]
  });

  assert.match(summary, /2 perseguem o grupo/);
  assert.match(summary, /Ana Silva/);
  assert.match(summary, /Pessoas no grupo observado: 3/);
  assert.match(summary, /Chevalier D6/);
  assert.match(summary, /55% de combustível/);
  assert.match(summary, /Casa do rio/);
  assert.match(summary, /base provável/);
});

test("world telemetry keeps every independent base ahead of ordinary familiar areas", () => {
  const bases = Array.from({ length: 15 }, (_, index) => ({
    areaId: `base-${index + 1}`,
    name: `Abrigo ${index + 1}`,
    visitCount: 5 + index,
    familiarity: 0.6,
    isBase: true,
    evidence: { playerBuilt: 2, stockedContainers: 3, groundItems: 4 }
  }));
  const ordinaryAreas = Array.from({ length: 12 }, (_, index) => ({
    areaId: `area-${index + 1}`,
    name: `Área ${index + 1}`,
    visitCount: 2,
    familiarity: 0.3,
    isBase: false
  }));

  const summary = summarizeWorldTelemetry({ visitedAreas: [...ordinaryAreas, ...bases] });
  for (const base of bases) assert.match(summary, new RegExp(base.name));
  assert.match(summary, /sinais de 2 construções, 3 containers com itens e 4 itens no chão/);
  assert.doesNotMatch(summary, /Área 9/);
});
