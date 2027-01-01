/**
 * Contrato seguro de ações de jogo que podem ser pedidas pela LLM.
 * A disponibilidade é enviada junto ao contexto atual do NPC. Este módulo não
 * executa ações, apenas monta o catálogo do prompt e valida o JSON recebido.
 */

const ACTIONS = Object.freeze({
  NONE: Object.freeze({ id: "NONE", label: "Não iniciar uma ação", description: "Continuar sem alterar a atividade atual.", args: Object.freeze({}) }),
  FOLLOW: Object.freeze({ id: "FOLLOW", label: "Seguir o jogador", description: "Acompanhar o jogador quando for seguro e possível.", args: Object.freeze({}) }),
  HIDE: Object.freeze({ id: "HIDE", label: "Se proteger", description: "Procurar proteção e evitar exposição.", args: Object.freeze({}) }),
  WAIT: Object.freeze({ id: "WAIT", label: "Aguardar", description: "Permanecer no local por um período curto.", args: Object.freeze({ durationMinutes: "duration" }) }),
  HEAL: Object.freeze({ id: "HEAL", label: "Tratar ferimentos", description: "Prestar ou buscar primeiros socorros.", args: Object.freeze({ target: "careTarget" }) }),
  TREAT_INJURIES: Object.freeze({ id: "TREAT_INJURIES", label: "Tratar ferimentos", description: "Tratar ferimentos próprios ou do jogador.", args: Object.freeze({ target: "careTarget" }) }),
  REFUSE: Object.freeze({ id: "REFUSE", label: "Recusar", description: "Recusar uma ordem por medo, risco ou discordância.", args: Object.freeze({}) }),
  ATTACK: Object.freeze({ id: "ATTACK", label: "Combater", description: "Atacar uma ameaça próxima quando necessário.", args: Object.freeze({}) }),
  CROUCH: Object.freeze({ id: "CROUCH", label: "Agachar", description: "Mover-se agachado para reduzir exposição e ruído.", args: Object.freeze({}) }),
  SILENCE: Object.freeze({ id: "SILENCE", label: "Fazer silêncio", description: "Parar de produzir ruído deliberadamente.", args: Object.freeze({}) }),
  SCAVENGE: Object.freeze({ id: "SCAVENGE", label: "Procurar suprimentos", description: "Vasculhar a área por suprimentos.", args: Object.freeze({}) }),
  CUT_TREES: Object.freeze({ id: "CUT_TREES", label: "Cortar árvores", description: "Cortar árvores próximas se houver ferramenta e condições seguras. O switch fica ativo por padrão, use enabled=false para desligá-lo.", args: Object.freeze({ enabled: "toggle" }) }),
  GATHER: Object.freeze({ id: "GATHER", label: "Coletar recursos", description: "Coletar recursos disponíveis na área. O switch fica ativo por padrão, use enabled=false para desligá-lo.", args: Object.freeze({ category: "category", enabled: "toggle" }) }),
  LOOT_HOUSE: Object.freeze({ id: "LOOT_HOUSE", label: "Lotear uma residência", description: "Vasculhar uma residência próxima por suprimentos. O switch fica ativo por padrão, use enabled=false para desligá-lo.", args: Object.freeze({ category: "category", enabled: "toggle" }) }),
  FISH: Object.freeze({ id: "FISH", label: "Pescar", description: "Tentar pescar em um ponto próximo apropriado. O switch fica ativo por padrão, use enabled=false para desligá-lo.", args: Object.freeze({ enabled: "toggle" }) }),
  EAT: Object.freeze({ id: "EAT", label: "Comer", description: "Consumir uma comida segura disponível no inventário do NPC, quando apropriado.", args: Object.freeze({}) }),
  DRINK: Object.freeze({ id: "DRINK", label: "Beber de lata ou garrafa", description: "Beber uma bebida segura de uma lata ou garrafa no inventário do NPC, quando apropriado.", args: Object.freeze({}) }),
  IDLE: Object.freeze({ id: "IDLE", label: "Ficar sem fazer nada", description: "Interromper tarefas e descansar/aguardar.", args: Object.freeze({ durationMinutes: "duration" }) }),
  ENTER_VEHICLE: Object.freeze({ id: "ENTER_VEHICLE", label: "Entrar em veículo", description: "Entrar em um veículo próximo e acessível.", args: Object.freeze({}) }),
  EXIT_VEHICLE: Object.freeze({ id: "EXIT_VEHICLE", label: "Sair de veículo", description: "Sair do veículo atual.", args: Object.freeze({}) }),
  RECEIVE_SUPPLIES: Object.freeze({ id: "RECEIVE_SUPPLIES", label: "Receber suprimentos", description: "Receber os suprimentos oferecidos diretamente.", args: Object.freeze({}) })
});

const LEGACY_DEFAULTS = Object.freeze([
  "NONE", "FOLLOW", "HIDE", "WAIT", "HEAL", "REFUSE", "ATTACK", "CROUCH",
  "SILENCE", "SCAVENGE", "ENTER_VEHICLE", "EXIT_VEHICLE", "RECEIVE_SUPPLIES"
]);
const CATEGORY_VALUES = new Set(["ANY", "FOOD", "MEDICAL", "MATERIALS", "FUEL", "WATER"]);
const CARE_TARGETS = new Set(["SELF", "PLAYER"]);

function canonicalActionId(value) {
  return typeof value === "string" ? value.trim().toUpperCase() : "";
}

function readAvailableIds(value) {
  if (Array.isArray(value)) {
    return value.map((item) => {
      if (typeof item === "string") return canonicalActionId(item);
      if (item && typeof item === "object" && item.enabled !== false) return canonicalActionId(item.id || item.action);
      return "";
    }).filter(Boolean);
  }
  if (value && typeof value === "object") {
    return Object.entries(value)
      .filter(([, enabled]) => enabled === true || (enabled && typeof enabled === "object" && enabled.enabled !== false))
      .map(([id]) => canonicalActionId(id))
      .filter(Boolean);
  }
  return null;
}

/**
 * Retorna descritores permitidos pelo contexto.
 * `availableActions` pode ser uma lista de IDs ou um objeto { ID: boolean }.
 * `actionSwitches` sobrescreve a disponibilidade. NONE permanece sempre ativo.
 */
function getAvailableActionCatalog(context = {}) {
  const ctx = context && typeof context === "object" ? context : {};
  const explicit = readAvailableIds(ctx.availableActions);
  const enabled = new Set(explicit === null ? LEGACY_DEFAULTS : explicit);
  const switches = ctx.actionSwitches && typeof ctx.actionSwitches === "object" ? ctx.actionSwitches : {};

  for (const [rawId, value] of Object.entries(switches)) {
    const id = canonicalActionId(rawId);
    if (!ACTIONS[id]) continue;
    const isEnabled = typeof value === "boolean" ? value : Boolean(value && typeof value === "object" && value.enabled === true);
    if (isEnabled) enabled.add(id);
    else enabled.delete(id);
  }

  enabled.add("NONE");
  return [...enabled]
    .filter((id) => ACTIONS[id])
    .map((id) => ({ ...ACTIONS[id], args: { ...ACTIONS[id].args } }));
}

function getAvailableActions(context = {}) {
  return getAvailableActionCatalog(context).map((entry) => entry.id);
}

function buildAvailableActionInstructions(context = {}) {
  const catalog = getAvailableActionCatalog(context);
  const rows = catalog.map((entry) => {
    const args = Object.keys(entry.args);
    const suffix = args.length ? ` Parâmetros permitidos: ${args.join(", ")}.` : " Sem parâmetros.";
    return `- ${entry.id}: ${entry.description}${suffix}`;
  });
  return `AÇÕES DISPONÍVEIS NESTE MOMENTO (use apenas um ID desta lista):\n${rows.join("\n")}\nRetorne também "actionArgs" como objeto JSON. Quando não houver ação, use {"action":"NONE","actionArgs":{}}.`;
}

function validateActionArgs(id, args) {
  const definition = ACTIONS[id];
  const allowedKeys = Object.keys(definition.args);
  const keys = Object.keys(args);
  const unknown = keys.find((key) => !allowedKeys.includes(key));
  if (unknown) return { ok: false, error: `Parâmetro não permitido para ${id}: ${unknown}.` };

  const clean = {};
  for (const key of keys) {
    const kind = definition.args[key];
    const value = args[key];
    if (kind === "duration") {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 1 || n > 240) return { ok: false, error: "durationMinutes deve ser inteiro entre 1 e 240." };
      clean.durationMinutes = n;
    } else if (kind === "category") {
      const category = canonicalActionId(value);
      if (!CATEGORY_VALUES.has(category)) return { ok: false, error: "category inválida. Use ANY, FOOD, MEDICAL, MATERIALS, FUEL ou WATER." };
      clean.category = category;
    } else if (kind === "careTarget") {
      const target = canonicalActionId(value);
      if (!CARE_TARGETS.has(target)) return { ok: false, error: "target inválido. Use SELF ou PLAYER." };
      clean.target = target;
    } else if (kind === "toggle") {
      if (typeof value !== "boolean") return { ok: false, error: "enabled deve ser booleano (true ou false)." };
      clean.enabled = value;
    }
  }
  if (allowedKeys.includes("enabled") && !Object.prototype.hasOwnProperty.call(args, "enabled")) {
    clean.enabled = true;
  }
  return { ok: true, actionArgs: clean };
}

/** Valida e normaliza { action, actionArgs } antes de publicar para o jogo. */
function validateLlmGameAction(response, context = {}) {
  const input = response && typeof response === "object" ? response : {};
  const requested = input.action === undefined || input.action === null || input.action === ""
    ? "NONE"
    : canonicalActionId(input.action);
  const available = new Set(Array.isArray(context) ? context.map(canonicalActionId) : getAvailableActions(context));
  available.add("NONE");

  if (!ACTIONS[requested]) {
    return { ok: false, action: "NONE", actionArgs: {}, requestedAction: requested || null, error: `Ação desconhecida: ${requested || "(vazia)"}.` };
  }
  if (!available.has(requested)) {
    return { ok: false, action: "NONE", actionArgs: {}, requestedAction: requested, error: `Ação ${requested} não está disponível neste contexto.` };
  }

  const args = input.actionArgs === undefined || input.actionArgs === null ? {} : input.actionArgs;
  if (!args || typeof args !== "object" || Array.isArray(args)) {
    return { ok: false, action: "NONE", actionArgs: {}, requestedAction: requested, error: "actionArgs deve ser um objeto JSON." };
  }
  const validatedArgs = validateActionArgs(requested, args);
  if (!validatedArgs.ok) {
    return { ok: false, action: "NONE", actionArgs: {}, requestedAction: requested, error: validatedArgs.error };
  }
  return { ok: true, action: requested, actionArgs: validatedArgs.actionArgs, requestedAction: requested, error: null };
}

module.exports = {
  ACTIONS,
  LEGACY_DEFAULTS,
  getAvailableActionCatalog,
  getAvailableActions,
  buildAvailableActionInstructions,
  validateLlmGameAction
};
