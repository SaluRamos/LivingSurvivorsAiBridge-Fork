const test = require("node:test");
const assert = require("node:assert/strict");

const {
  getAvailableActions,
  getAvailableActionCatalog,
  buildAvailableActionInstructions,
  validateLlmGameAction
} = require("../sources/domain/llm-game-actions");

test("catálogo padrão preserva comandos já usados pelo mod", () => {
  const actions = getAvailableActions({});
  for (const id of ["NONE", "FOLLOW", "HIDE", "WAIT", "HEAL", "REFUSE", "SCAVENGE", "ENTER_VEHICLE", "EXIT_VEHICLE"]) {
    assert.ok(actions.includes(id), `${id} deveria continuar disponível`);
  }
  assert.ok(!actions.includes("CUT_TREES"), "ações novas dependem de disponibilidade explícita");
});

test("contexto limita as ações e switches permitem habilitar ou desabilitar", () => {
  const actions = getAvailableActions({
    availableActions: ["gather", { id: "fish", enabled: true }, { id: "loot_house", enabled: false }],
    actionSwitches: { FISH: false, LOOT_HOUSE: true, CUT_TREES: true }
  });
  assert.deepEqual(actions.sort(), ["CUT_TREES", "GATHER", "LOOT_HOUSE", "NONE"]);
  assert.equal(getAvailableActionCatalog({ availableActions: { FISH: true, GATHER: false } }).some((x) => x.id === "FISH"), true);
});

test("comer e beber ficam disponíveis pelos switches da configuração", () => {
  const actions = getAvailableActions({ actionSwitches: { EAT: true, DRINK: false } });
  assert.ok(actions.includes("EAT"));
  assert.ok(!actions.includes("DRINK"));
  assert.deepEqual(validateLlmGameAction({ action: "EAT" }, { availableActions: ["EAT"] }), {
    ok: true,
    action: "EAT",
    actionArgs: {},
    requestedAction: "EAT",
    error: null
  });
  assert.equal(validateLlmGameAction({ action: "DRINK" }, { availableActions: ["DRINK"] }).ok, true);
});

test("valida action e parâmetros permitidos para execução", () => {
  assert.deepEqual(validateLlmGameAction({ action: "gather", actionArgs: { category: "food" } }, {
    availableActions: ["GATHER"]
  }), {
    ok: true,
    action: "GATHER",
    actionArgs: { category: "FOOD", enabled: true },
    requestedAction: "GATHER",
    error: null
  });
  assert.equal(validateLlmGameAction({ action: "WAIT", actionArgs: { durationMinutes: 30 } }, { availableActions: ["WAIT"] }).ok, true);
});

test("rejeita ações indisponíveis, desconhecidas e argumentos fora do schema", () => {
  const disabled = validateLlmGameAction({ action: "CUT_TREES" }, { availableActions: ["FISH"] });
  assert.equal(disabled.ok, false);
  assert.equal(disabled.action, "NONE");
  assert.match(disabled.error, /não está disponível/);

  assert.equal(validateLlmGameAction({ action: "RUN_SHELL" }, {}).ok, false);
  assert.equal(validateLlmGameAction({ action: "FISH", actionArgs: { command: "x" } }, { availableActions: ["FISH"] }).ok, false);
  assert.equal(validateLlmGameAction({ action: "WAIT", actionArgs: { durationMinutes: 999 } }, { availableActions: ["WAIT"] }).ok, false);
});

test("switches de corte, coleta, loot e pesca ativam por padrão e aceitam enabled booleano", () => {
  for (const action of ["CUT_TREES", "GATHER", "LOOT_HOUSE", "FISH"]) {
    const context = { availableActions: [action] };
    assert.deepEqual(validateLlmGameAction({ action }, context).actionArgs, { enabled: true });
    assert.deepEqual(validateLlmGameAction({ action, actionArgs: { enabled: false } }, context).actionArgs, { enabled: false });
    assert.equal(validateLlmGameAction({ action, actionArgs: { enabled: "false" } }, context).ok, false);
    assert.equal(validateLlmGameAction({ action, actionArgs: { enabled: 0 } }, context).ok, false);
  }
});

test("instrução do prompt enumera somente ações disponíveis e inclui actionArgs", () => {
  const prompt = buildAvailableActionInstructions({ availableActions: ["CUT_TREES", "TREAT_INJURIES"] });
  assert.match(prompt, /CUT_TREES/);
  assert.match(prompt, /TREAT_INJURIES/);
  assert.doesNotMatch(prompt, /FOLLOW:/);
  assert.match(prompt, /"actionArgs"/);
});
