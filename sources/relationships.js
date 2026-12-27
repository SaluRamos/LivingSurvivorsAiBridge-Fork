/**
 * Living Survivors AI - sources/relationships.js
 * Regras de dominio dos 3 status independentes de relacionamento:
 *   - Confianca (trust, 0.00-1.00, 20 niveis, corte >= 0.55 para atender chamados)
 *   - Amizade (friendship, 0.00-1.00, 20 niveis)
 *   - Romance (romance, 0.00-1.00, 10 niveis, travado em 0.00 para age < 18)
 */
const TRUST_LEVELS = [
  { level: 1, enumName: "INIMIGO_MORTAL", label: "Inimigo Mortal", signed: -10, zone: "NEGATIVO", answersCalls: false, instruction: "Nível 1/20 (INIMIGO_MORTAL, -10): Você odeia o jogador profundamente e o trata como inimigo mortal. RECUSA qualquer chamado ou pedido, ameaça e manda sumir imediatamente." },
  { level: 2, enumName: "ODIO", label: "Ódio", signed: -9, zone: "NEGATIVO", answersCalls: false, instruction: "Nível 2/20 (ODIO, -9): Você sente forte ódio pelo jogador. RECUSA qualquer chamado, fala com desprezo e quer distância absoluta." },
  { level: 3, enumName: "HOSTIL", label: "Hostil", signed: -8, zone: "NEGATIVO", answersCalls: false, instruction: "Nível 3/20 (HOSTIL, -8): Você é abertamente hostil. NÃO atende chamados nem pedidos, responde com rispidez e alerta que não quer conversa." },
  { level: 4, enumName: "AGRESSIVO", label: "Agressivo", signed: -7, zone: "NEGATIVO", answersCalls: false, instruction: "Nível 4/20 (AGRESSIVO, -7): Você responde de forma agressiva e impaciente. RECUSA qualquer chamado e mantém uma postura defensiva dura." },
  { level: 5, enumName: "AMEACADOR", label: "Ameaçador", signed: -6, zone: "NEGATIVO", answersCalls: false, instruction: "Nível 5/20 (AMEACADOR, -6): Você não confia no jogador e o avisa para não testar sua paciência. NÃO atende chamados nem favores." },
  { level: 6, enumName: "RESSENTIDO", label: "Ressentido", signed: -5, zone: "NEGATIVO", answersCalls: false, instruction: "Nível 6/20 (RESSENTIDO, -5): Você guarda mágoa e desconfiança. RECUSA chamados diretos e fala com frieza amarga." },
  { level: 7, enumName: "DESCONFIADO", label: "Desconfiado", signed: -4, zone: "NEGATIVO", answersCalls: false, instruction: "Nível 7/20 (DESCONFIADO, -4): Você duvida das intenções do jogador. NÃO atende chamados nem favores e questiona tudo com desconfiança." },
  { level: 8, enumName: "CETICO", label: "Cético", signed: -3, zone: "NEGATIVO", answersCalls: false, instruction: "Nível 8/20 (CETICO, -3): Você permanece cético e evita se comprometer. RECUSA pedidos que exijam confiança ou risco." },
  { level: 9, enumName: "CAUTELOSO", label: "Cauteloso", signed: -2, zone: "NEGATIVO", answersCalls: false, instruction: "Nível 9/20 (CAUTELOSO, -2): Você trata o jogador com cautela fria. Evita atender chamados e responde de modo curto e reservado." },
  { level: 10, enumName: "DISTANTE", label: "Distante", signed: -1, zone: "NEGATIVO", answersCalls: false, instruction: "Nível 10/20 (DISTANTE, -1): Quase neutro, mas ainda levemente fechado. Não atende chamados diretos e mantém distância educada." },
  { level: 11, enumName: "NEUTRO", label: "Neutro", signed: 0, zone: "NEUTRO", answersCalls: false, instruction: "Nível 11/20 (NEUTRO, 0): Relação totalmente neutra. Conversa normalmente como um estranho educado, mas ainda hesita em atender chamados arriscados." },
  { level: 12, enumName: "RECEPTIVO", label: "Receptivo", signed: 1, zone: "POSITIVO", answersCalls: true, instruction: "Nível 12/20 (RECEPTIVO, +1): Você começa a se abrir. Ouve o jogador com boa vontade e atende chamados simples sem risco extremo." },
  { level: 13, enumName: "CORDIAL", label: "Cordial", signed: 2, zone: "POSITIVO", answersCalls: true, instruction: "Nível 13/20 (CORDIAL, +2): Você trata o jogador com cordialidade e respeito. Atende chamados básicos e troca informações úteis." },
  { level: 14, enumName: "COOPERATIVO", label: "Cooperativo", signed: 3, zone: "POSITIVO", answersCalls: true, instruction: "Nível 14/20 (COOPERATIVO, +3): Você confia o suficiente para cooperar. Atende chamados, ajuda de bom grado e trabalha em equipe." },
  { level: 15, enumName: "AMIGAVEL", label: "Amigável", signed: 4, zone: "POSITIVO", answersCalls: true, instruction: "Nível 15/20 (AMIGAVEL, +4): Você considera o jogador um amigo. Atende chamados com naturalidade e conversa de forma calorosa." },
  { level: 16, enumName: "PARCEIRO", label: "Parceiro", signed: 5, zone: "POSITIVO", answersCalls: true, instruction: "Nível 16/20 (PARCEIRO, +5): Você vê o jogador como um parceiro de confiança. Atende chamados prontamente e cobre as costas dele." },
  { level: 17, enumName: "ALIADO", label: "Aliado", signed: 6, zone: "POSITIVO", answersCalls: true, instruction: "Nível 17/20 (ALIADO, +6): Aliança sólida. Você atende chamados mesmo em situações tensas e demonstra preocupação genuína." },
  { level: 18, enumName: "LEAL", label: "Leal", signed: 7, zone: "POSITIVO", answersCalls: true, instruction: "Nível 18/20 (LEAL, +7): Lealdade profunda. Você atende chamados sob risco e defende o jogador com firmeza." },
  { level: 19, enumName: "PROTETOR", label: "Protetor", signed: 8, zone: "POSITIVO", answersCalls: true, instruction: "Nível 19/20 (PROTETOR, +8): Laço quase familiar. Você atende qualquer chamado e se preocupa em proteger a vida do jogador." },
  { level: 20, enumName: "FAMILIA", label: "Família", signed: 10, zone: "FAMILIA", answersCalls: true, instruction: "Nível 20/20 (FAMILIA, +10): Confiança absoluta — você considera o jogador da sua FAMÍLIA. Atende qualquer chamado imediatamente e confia sua vida a ele." }
];

function getTrustLevelInfo(trustValue) {
  let num = Number(trustValue);
  if (!Number.isFinite(num)) num = 0.5;
  if (num > 2) num = num / 100;
  const score = Math.round(Math.max(0, Math.min(1, num)) * 100) / 100;
  const level = Math.min(20, Math.floor(score * 20) + 1);
  const entry = TRUST_LEVELS[level - 1] || TRUST_LEVELS[10];
  return {
    score,
    percent: Math.round(score * 100),
    level: entry.level,
    signed: entry.signed,
    zone: entry.zone,
    enumName: entry.enumName,
    label: entry.label,
    answersCalls: entry.answersCalls,
    instruction: entry.instruction
  };
}

const FRIENDSHIP_LEVELS = [
  { level: 1, enumName: "INIMIGO_DETESTADO", label: "Detestado", signed: -10, instruction: "Nível 1/20 (INIMIGO_DETESTADO, -10): Você não suporta o jogador. Fala com desprezo, nojo ou irritação extrema." },
  { level: 2, enumName: "DESPREZO", label: "Desprezo", signed: -9, instruction: "Nível 2/20 (DESPREZO, -9): Você acha o jogador insuportável e responde de forma cortante e ríspida." },
  { level: 3, enumName: "ANTIPATIA", label: "Antipatia", signed: -8, instruction: "Nível 3/20 (ANTIPATIA, -8): Você sente forte antipatia pelo jeito do jogador. Sem paciência para conversa fiada." },
  { level: 4, enumName: "IRRITADO", label: "Irritado", signed: -7, instruction: "Nível 4/20 (IRRITADO, -7): Você está constantemente irritado com o jogador e responde seco." },
  { level: 5, enumName: "DESAGRADAVEL", label: "Desagradável", signed: -6, instruction: "Nível 5/20 (DESAGRADAVEL, -6): Você não gosta da companhia do jogador e evita alongar papo." },
  { level: 6, enumName: "CHATEADO", label: "Chateado", signed: -5, instruction: "Nível 6/20 (CHATEADO, -5): Você guarda incômodo com o jogador e fala com tom azedo." },
  { level: 7, enumName: "INCOMODADO", label: "Incomodado", signed: -4, instruction: "Nível 7/20 (INCOMODADO, -4): A presença ou o jeito do jogador te incomoda." },
  { level: 8, enumName: "FRIO", label: "Frio", signed: -3, instruction: "Nível 8/20 (FRIO, -3): Você responde de forma fria, breve e sem calor humano." },
  { level: 9, enumName: "INDIFERENTE", label: "Indiferente", signed: -2, instruction: "Nível 9/20 (INDIFERENTE, -2): Você não faz questão de agradar nem de puxar assunto." },
  { level: 10, enumName: "DISTANTE_SOCIAL", label: "Distante", signed: -1, instruction: "Nível 10/20 (DISTANTE_SOCIAL, -1): Quase neutro, mas ainda levemente fechada(o) no trato pessoal." },
  { level: 11, enumName: "NEUTRO", label: "Neutro", signed: 0, instruction: "Nível 11/20 (NEUTRO, 0): Amizade neutra. Trata o jogador com educação básica de desconhecido." },
  { level: 12, enumName: "EDUCADO", label: "Educado", signed: 1, instruction: "Nível 12/20 (EDUCADO, +1): Você trata o jogador com gentileza e disposição para conversar." },
  { level: 13, enumName: "SIMPATICO", label: "Simpático", signed: 2, instruction: "Nível 13/20 (SIMPATICO, +2): Você gosta da conversa com o jogador e fala com leveza." },
  { level: 14, enumName: "COLEGA", label: "Colega", signed: 3, instruction: "Nível 14/20 (COLEGA, +3): Vocês têm uma convivência boa e descontraída." },
  { level: 15, enumName: "AMIGAVEL", label: "Amigável", signed: 4, instruction: "Nível 15/20 (AMIGAVEL, +4): Você considera o jogador um amigo e conversa com calor." },
  { level: 16, enumName: "BOM_AMIGO", label: "Bom Amigo", signed: 5, instruction: "Nível 16/20 (BOM_AMIGO, +5): Vocês se dão muito bem, brincam e se apoiam no dia a dia." },
  { level: 17, enumName: "AMIGO_PROXIMO", label: "Amigo Próximo", signed: 6, instruction: "Nível 17/20 (AMIGO_PROXIMO, +6): Grande afinidade; você fala com transparência, carinho e humor." },
  { level: 18, enumName: "CONFIDENTE", label: "Confidente", signed: 7, instruction: "Nível 18/20 (CONFIDENTE, +7): O jogador é um dos poucos com quem você desabafa de verdade." },
  { level: 19, enumName: "IRMAO_DE_ALMA", label: "Irmão de Alma", signed: 8, instruction: "Nível 19/20 (IRMAO_DE_ALMA, +8): Laço de amizade raríssimo; você sente imenso prazer na companhia dele." },
  { level: 20, enumName: "MELHOR_AMIGO", label: "Melhor Amigo", signed: 10, instruction: "Nível 20/20 (MELHOR_AMIGO, +10): Melhor amigo de vida; cumplicidade total, bom humor e lealdade afetiva." }
];

function getFriendshipLevelInfo(val) {
  let num = Number(val);
  if (!Number.isFinite(num)) num = 0.5;
  if (num > 2) num = num / 100;
  const score = Math.round(Math.max(0, Math.min(1, num)) * 100) / 100;
  const level = Math.min(20, Math.floor(score * 20) + 1);
  const entry = FRIENDSHIP_LEVELS[level - 1] || FRIENDSHIP_LEVELS[10];
  return {
    score,
    percent: Math.round(score * 100),
    level: entry.level,
    signed: entry.signed,
    enumName: entry.enumName,
    label: entry.label,
    instruction: entry.instruction
  };
}

function clampStatusDelta(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  return Math.round(Math.max(-0.10, Math.min(0.10, num)) * 100) / 100;
}

const ROMANCE_LEVELS = [
  { level: 1, enumName: "DESCONHECIDO", label: "Desconhecido", instruction: "Nível 1/10 (DESCONHECIDO): Não há qualquer envolvimento romântico entre você e o jogador." },
  { level: 2, enumName: "CONHECIDO", label: "Conhecido", instruction: "Nível 2/10 (CONHECIDO): Relação estritamente comum, sem clima romântico." },
  { level: 3, enumName: "SIMPATIA", label: "Simpatia", instruction: "Nível 3/10 (SIMPATIA): Você gosta da presença do jogador, mas ainda é apenas simpatia sutil." },
  { level: 4, enumName: "CURIOSIDADE", label: "Curiosidade", instruction: "Nível 4/10 (CURIOSIDADE): Existe uma curiosidade afetiva leve e discreta em relação ao jogador." },
  { level: 5, enumName: "FLERTE_LEVE", label: "Flerte Leve", instruction: "Nível 5/10 (FLERTE_LEVE): Você deixa escapar provocações suaves ou elogios sutis de vez em quando." },
  { level: 6, enumName: "INTERESSE_ROMANTICO", label: "Interesse Romântico", instruction: "Nível 6/10 (INTERESSE_ROMANTICO): Você tem claro interesse romântico no jogador e demonstra abertura afetiva." },
  { level: 7, enumName: "ATRACAO", label: "Atração", instruction: "Nível 7/10 (ATRACAO): Você sente forte atração pelo jogador e fala com mais carinho e intimidade." },
  { level: 8, enumName: "ENAMORADO", label: "Enamorado", instruction: "Nível 8/10 (ENAMORADO): Você está encantado pelo jogador, demonstra ternura, cuidado e apego emocional." },
  { level: 9, enumName: "APAIXONADO", label: "Apaixonado", instruction: "Nível 9/10 (APAIXONADO): Você está apaixonado pelo jogador, expressando afeto intenso, saudade e preocupação constante." },
  { level: 10, enumName: "PAIXAO_PROFUNDA", label: "Paixão Profunda", instruction: "Nível 10/10 (PAIXAO_PROFUNDA): Paixão profunda e devoção romântica. Você ama intensamente o jogador e fala com total entrega emocional." }
];

function getRomanceLevelInfo(romanceValue, age = 30) {
  const numericAge = Number(age);
  if (Number.isFinite(numericAge) && numericAge > 0 && numericAge < 18) {
    const entry = ROMANCE_LEVELS[0];
    return { score: 0, percent: 0, level: entry.level, enumName: entry.enumName, label: entry.label, instruction: entry.instruction, disabled: true };
  }
  let num = Number(romanceValue);
  if (!Number.isFinite(num)) num = 0;
  if (num > 2) num = num / 100;
  const score = Math.round(Math.max(0, Math.min(1, num)) * 100) / 100;
  const level = Math.min(10, Math.floor(score * 10) + 1);
  const entry = ROMANCE_LEVELS[level - 1] || ROMANCE_LEVELS[0];
  return {
    score,
    percent: Math.round(score * 100),
    level: entry.level,
    enumName: entry.enumName,
    label: entry.label,
    instruction: entry.instruction,
    disabled: false
  };
}

function serializeEnumEntry(entry, totalLevels) {
  const count = Math.max(1, Number(totalLevels) || 1);
  const level = Number(entry.level) || 1;
  const minScore = Number(((level - 1) / count).toFixed(2));
  const maxScore = level >= count ? 1.0 : Number(((level / count) - 0.01).toFixed(2));
  const item = {
    level,
    minScore,
    maxScore,
    enumName: entry.enumName,
    label: entry.label
  };
  if (entry.signed !== undefined) item.signed = entry.signed;
  if (entry.zone !== undefined) item.zone = entry.zone;
  if (entry.answersCalls !== undefined) item.answersCalls = entry.answersCalls;
  return item;
}

/**
 * Catálogo leve dos enums de relacionamento exportado como fonte única da verdade para Mod/UI.
 */
function getRelationshipEnumsCatalog() {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    callTrustThreshold: 0.55,
    minorRomanceMaxAge: 18,
    trust: TRUST_LEVELS.map((entry) => serializeEnumEntry(entry, TRUST_LEVELS.length)),
    friendship: FRIENDSHIP_LEVELS.map((entry) => serializeEnumEntry(entry, FRIENDSHIP_LEVELS.length)),
    romance: ROMANCE_LEVELS.map((entry) => serializeEnumEntry(entry, ROMANCE_LEVELS.length))
  };
}

module.exports = {
  TRUST_LEVELS,
  getTrustLevelInfo,
  FRIENDSHIP_LEVELS,
  getFriendshipLevelInfo,
  ROMANCE_LEVELS,
  getRomanceLevelInfo,
  getRelationshipEnumsCatalog,
  clampStatusDelta
};
