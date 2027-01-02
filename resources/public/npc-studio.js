/* ============================================================================
   Living Survivors AI — NpcStudio (Editor Avançado de NPCs em 4 Etapas)
   Renderiza dinamicamente dentro de <section id="tabNpcStudio"> via NpcStudio.open().
   Não modifica app.js nem a aba legada NPC's.
   ============================================================================ */

(function () {
  "use strict";

  const ROOT_ID = "tabNpcStudio";

  /* --------------------------------------------------------------------------
   * 1. Catálogos Base Build 42 (Fallback + Mesclagem com /api/pz/catalog)
   * -------------------------------------------------------------------------- */

  const PZ_SKIN_COLORS = [
    { r: 1.0, g: 0.91, b: 0.72, label: "Muito Clara" },
    { r: 0.98, g: 0.79, b: 0.49, label: "Clara" },
    { r: 0.8, g: 0.65, b: 0.45, label: "Média" },
    { r: 0.54, g: 0.38, b: 0.25, label: "Escura" },
    { r: 0.36, g: 0.25, b: 0.14, label: "Muito Escura" }
  ];

  const PZ_HAIR_COLORS = [
    { r: 212 / 255, g: 171 / 255, b: 69 / 255 },
    { r: 169 / 255, g: 133 / 255, b: 81 / 255 },
    { r: 159 / 255, g: 108 / 255, b: 43 / 255 },
    { r: 156 / 255, g: 130 / 255, b: 86 / 255 },
    { r: 152 / 255, g: 112 / 255, b: 76 / 255 },
    { r: 146 / 255, g: 121 / 255, b: 89 / 255 },
    { r: 111 / 255, g: 87 / 255, b: 60 / 255 },
    { r: 86 / 255, g: 67 / 255, b: 45 / 255 },
    { r: 88 / 255, g: 53 / 255, b: 34 / 255 },
    { r: 56 / 255, g: 41 / 255, b: 27 / 255 },
    { r: 52 / 255, g: 49 / 255, b: 48 / 255 },
    { r: 27 / 255, g: 23 / 255, b: 22 / 255 },
    { r: 124 / 255, g: 120 / 255, b: 112 / 255 },
    { r: 166 / 255, g: 158 / 255, b: 128 / 255 },
    { r: 188 / 255, g: 177 / 255, b: 157 / 255 },
    { r: 166 / 255, g: 164 / 255, b: 159 / 255 },
    { r: 190 / 255, g: 133 / 255, b: 103 / 255 },
    { r: 166 / 255, g: 93 / 255, b: 63 / 255 },
    { r: 149 / 255, g: 64 / 255, b: 64 / 255 },
    { r: 134 / 255, g: 66 / 255, b: 48 / 255 }
  ];

  // Mapeamento Perk B42 -> { label PTBR exibido, modKey usado em LivingSurvivorData.DEFAULT_SKILLS }
  const PERK_DEFINITIONS = {
    Fitness: { label: "Aptidão Física", modKey: "Aptidao Fisica" },
    Strength: { label: "Força", modKey: "Forca" },
    Sprinting: { label: "Corrida", modKey: "Corrida" },
    Lightfoot: { label: "Discrição", modKey: "Discricao" },
    Nimble: { label: "Agilidade", modKey: "Agilidade" },
    Sneak: { label: "Furtividade", modKey: "Furtividade" },
    Axe: { label: "Machados", modKey: "Machados" },
    Blunt: { label: "Contundentes Longos", modKey: "Contundentes Longos" },
    SmallBlunt: { label: "Contundentes Curtos", modKey: "Contundentes Curtos" },
    LongBlade: { label: "Lâminas Longas", modKey: "Laminas Longas" },
    SmallBlade: { label: "Lâminas Curtas", modKey: "Laminas Curtas" },
    Spear: { label: "Lanças", modKey: "Lancas" },
    Maintenance: { label: "Manutenção", modKey: "Manutencao" },
    Aiming: { label: "Pontaria", modKey: "Pontaria" },
    Reloading: { label: "Recarga", modKey: "Recarga" },
    Woodwork: { label: "Carpintaria", modKey: "Carpintaria" },
    Cooking: { label: "Culinária", modKey: "Culinaria" },
    Farming: { label: "Agricultura", modKey: "Agricultura" },
    Doctor: { label: "Primeiros Socorros", modKey: "Primeiros Socorros" },
    Electricity: { label: "Elétrica", modKey: "Eletrica" },
    MetalWelding: { label: "Soldagem", modKey: "Soldagem" },
    Mechanics: { label: "Mecânica", modKey: "Mecanica" },
    Tailoring: { label: "Costura", modKey: "Costura" },
    Fishing: { label: "Pesca", modKey: "Pesca" },
    Trapping: { label: "Armadilhas", modKey: "Armadilhas" },
    PlantScavenging: { label: "Coleta", modKey: "Coleta" },
    Husbandry: { label: "Cuidados com Animais", modKey: "Cuidados com Animais" },
    Butchering: { label: "Abate", modKey: "Abate" },
    FlintKnapping: { label: "Lascamento", modKey: "Lascamento" },
    Glassmaking: { label: "Vidraria", modKey: "Vidraria" },
    Carving: { label: "Entalhamento", modKey: "Entalhamento" },
    Masonry: { label: "Alvenaria", modKey: "Alvenaria" },
    Pottery: { label: "Cerâmica", modKey: "Ceramica" },
    Blacksmith: { label: "Ferraria", modKey: "Ferraria" },
    Tracking: { label: "Rastreamento", modKey: "Rastreamento" }
  };

  const DEFAULT_MOD_SKILLS = {
    "Abate": 0,
    "Agricultura": 0,
    "Cuidados com Animais": 0,
    "Pontaria": 0,
    "Recarga": 0,
    "Contundentes Curtos": 0,
    "Contundentes Longos": 0,
    "Lancas": 0,
    "Laminas Curtas": 0,
    "Laminas Longas": 0,
    "Machados": 0,
    "Manutencao": 0,
    "Alvenaria": 0,
    "Carpintaria": 0,
    "Ceramica": 0,
    "Costura": 0,
    "Culinaria": 0,
    "Eletrica": 0,
    "Entalhamento": 0,
    "Ferraria": 0,
    "Lascamento": 0,
    "Mecanica": 0,
    "Soldagem": 0,
    "Vidraria": 0,
    "Agilidade": 0,
    "Aptidao Fisica": 5,
    "Corrida": 0,
    "Discricao": 0,
    "Forca": 5,
    "Furtividade": 0,
    "Armadilhas": 0,
    "Coleta": 0,
    "Pesca": 0,
    "Primeiros Socorros": 0,
    "Rastreamento": 0
  };

  const FALLBACK_PROFESSIONS = [
    { id: "unemployed", cost: 8, label: "Profissão Personalizada", legacyValue: "Desempregado", desc: "Use os pontos de traço livres para criar uma build personalizada para seu personagem.", iconName: "", xpBoosts: {}, grantedTraits: [] },
    { id: "tailor", cost: 2, label: "Alfaiate", legacyValue: "Alfaiate", desc: "", iconName: "profession_tailor", xpBoosts: { Tailoring: 4 }, grantedTraits: [] },
    { id: "fireofficer", cost: 0, label: "Bombeiro", legacyValue: "Bombeiro", desc: "", iconName: "profession_fireofficer2", xpBoosts: { Sprinting: 1, Strength: 1, Fitness: 1, Axe: 1 }, grantedTraits: [] },
    { id: "carpenter", cost: -2, label: "Carpinteiro", legacyValue: "Carpinteiro", desc: "", iconName: "profession_hammer2", xpBoosts: { Woodwork: 4, Carving: 1, SmallBlunt: 1, Masonry: 1, Maintenance: 1 }, grantedTraits: [] },
    { id: "burgerflipper", cost: 2, label: "Chapista", legacyValue: "Chapista", desc: "", iconName: "profession_burgerflipper", xpBoosts: { Cooking: 2, Maintenance: 1, SmallBlade: 1 }, grantedTraits: ["cook2"] },
    { id: "chef", cost: -2, label: "Chef", legacyValue: "Chef", desc: "", iconName: "profession_chef2", xpBoosts: { Cooking: 4, Maintenance: 1, SmallBlade: 1, Butchering: 2 }, grantedTraits: ["cook2"] },
    { id: "electrician", cost: -2, label: "Eletricista", legacyValue: "Eletricista", desc: "Pode operar geradores.", iconName: "profession_electrician", xpBoosts: { Electricity: 5 }, grantedTraits: [] },
    { id: "nurse", cost: 0, label: "Enfermeiro", legacyValue: "Enfermeiro", desc: "", iconName: "profession_nurse", xpBoosts: { Doctor: 3, Lightfoot: 1, Fitness: 1 }, grantedTraits: ["nightowl"] },
    { id: "engineer", cost: -4, label: "Engenheiro", legacyValue: "Engenheiro", desc: "Pode fazer armadilhas e explosivos.<br>Pode operar geradores.", iconName: "profession_engineer", xpBoosts: { Electricity: 1, Woodwork: 1, Masonry: 1 }, grantedTraits: [] },
    { id: "farmer", cost: 0, label: "Fazendeiro", legacyValue: "Fazendeiro", desc: "", iconName: "profession_farmer2", xpBoosts: { Farming: 4, Husbandry: 1, Strength: 1 }, grantedTraits: [] },
    { id: "smither", cost: -6, label: "Ferreiro", legacyValue: "Ferreiro", desc: "Pode construir uma fornalha de pedra e trabalhar metal.", iconName: "profession_smither", xpBoosts: { Blacksmith: 4, Maintenance: 1, SmallBlunt: 1 }, grantedTraits: ["blacksmith2"] },
    { id: "parkranger", cost: -4, label: "Guarda Florestal", legacyValue: "Guarda Florestal", desc: "Movimento muito mais rápido em florestas e bosques.", iconName: "profession_parkranger2", xpBoosts: { Trapping: 1, Doctor: 1, PlantScavenging: 1, FlintKnapping: 1, Carving: 1 }, grantedTraits: ["herbalist_prof"] },
    { id: "fisherman", cost: -2, label: "Guia de Pesca", legacyValue: "Guia de Pesca", desc: "", iconName: "profession_fisher2", xpBoosts: { Fishing: 3, PlantScavenging: 1, Butchering: 1 }, grantedTraits: [] },
    { id: "burglar", cost: -6, label: "Ladrão", legacyValue: "Ladrão", desc: "", iconName: "profession_burglar2", xpBoosts: { Nimble: 2, Sneak: 2, Lightfoot: 2 }, grantedTraits: ["burglar"] },
    { id: "lumberjack", cost: 0, label: "Lenhador", legacyValue: "Lenhador", desc: "Movimento ligeiramente mais rápido em florestas e bosques.<br>Menos tensão muscular ao cortar árvores.", iconName: "profession_lumberjack", xpBoosts: { Axe: 2, Strength: 1, Maintenance: 1 }, grantedTraits: ["axeman"] },
    { id: "mechanics", cost: -4, label: "Mecânico", legacyValue: "Mecânico", desc: "Conhece a manutenção e o conserto de todos os modelos de veículos que circulam pelas estradas de Kentucky.", iconName: "profession_mechanic", xpBoosts: { Mechanics: 4, MetalWelding: 1 }, grantedTraits: ["mechanics2"] },
    { id: "doctor", cost: 0, label: "Médico", legacyValue: "Médico", desc: "", iconName: "profession_doctor2", xpBoosts: { Doctor: 6, SmallBlade: 1 }, grantedTraits: [] },
    { id: "rancher", cost: 0, label: "Pecuarista", legacyValue: "Pecuarista", desc: "", iconName: "profession_rancher", xpBoosts: { Husbandry: 4, Butchering: 3, Fitness: 1 }, grantedTraits: [] },
    { id: "constructionworker", cost: -2, label: "Pedreiro", legacyValue: "Pedreiro", desc: "", iconName: "profession_constructionworker2", xpBoosts: { SmallBlunt: 2, Blunt: 1, Masonry: 2, Woodwork: 1, Maintenance: 1 }, grantedTraits: [] },
    { id: "fitnessInstructor", cost: -6, label: "Personal Trainer", legacyValue: "Personal Trainer", desc: "", iconName: "profession_fitnessinstructor", xpBoosts: { Fitness: 3, Sprinting: 2, Strength: 1 }, grantedTraits: ["nutritionist2"] },
    { id: "policeofficer", cost: -4, label: "Policial", legacyValue: "Policial", desc: "", iconName: "profession_policeofficer2", xpBoosts: { Aiming: 4, Reloading: 1, Nimble: 1 }, grantedTraits: [] },
    { id: "securityguard", cost: -2, label: "Segurança", legacyValue: "Segurança", desc: "", iconName: "profession_securityguard2", xpBoosts: { Sprinting: 2, Lightfoot: 1, SmallBlunt: 1 }, grantedTraits: ["nightowl"] },
    { id: "metalworker", cost: -4, label: "Soldador", legacyValue: "Soldador", desc: "Pode soldar metal recuperado para criar itens e barricadas.", iconName: "profession_metalworker", xpBoosts: { MetalWelding: 4 }, grantedTraits: [] },
    { id: "repairman", cost: -2, label: "Técnico", legacyValue: "Técnico", desc: "", iconName: "profession_repairman2", xpBoosts: { Woodwork: 1, Maintenance: 2, SmallBlunt: 1, Masonry: 1 }, grantedTraits: ["inventive_prof"] },
    { id: "veteran", cost: -8, label: "Veterano", legacyValue: "Veterano", desc: "", iconName: "profession_veteran2", xpBoosts: { Aiming: 2, Reloading: 2 }, grantedTraits: ["desensitized"] }
  ];

  const FALLBACK_TRAITS = [
    { id: "adrenalinejunkie", isFree: false, cost: 4, label: "Viciado em Adrenalina", desc: "Move-se mais rápido quando entra em pânico intenso.", xpBoosts: {}, grantedTraits: [], exclusions: ["agoraphobic", "claustrophobic", "cowardly", "desensitized"] },
    { id: "agoraphobic", isFree: false, cost: -4, label: "Agorafóbico", desc: "Entra em pânico quando está ao ar livre.", xpBoosts: {}, grantedTraits: [], exclusions: ["adrenalinejunkie", "brave", "desensitized", "claustrophobic"] },
    { id: "allthumbs", isFree: false, cost: -2, label: "Desajeitado", desc: "Transfere itens do inventário lentamente. Não consegue fabricar nada enquanto caminha.", xpBoosts: {}, grantedTraits: [], exclusions: ["dextrous"] },
    { id: "artisan", isFree: false, cost: 2, label: "Artesanato", desc: "Melhor em trabalhos com cerâmica e vidro.", xpBoosts: { Glassmaking: 1, Pottery: 1 }, grantedTraits: [], exclusions: [] },
    { id: "asthmatic", isFree: false, cost: -5, label: "Ofegante", desc: "Perde resistência mais rápido.", xpBoosts: {}, grantedTraits: [], exclusions: [] },
    { id: "athletic", isFree: false, cost: 10, label: "Atlético", desc: "Velocidade de corrida maior.<br>Pode correr por mais tempo sem se cansar.", xpBoosts: { Fitness: 4 }, grantedTraits: [], exclusions: ["overweight", "fit", "obese", "out of shape", "unfit", "very underweight", "smoker"] },
    { id: "axeman", isFree: true, cost: 0, label: "Especialista em Machados", desc: "Corta árvores com mais eficiência.<br>Golpeia mais rápido com machados.", xpBoosts: {}, grantedTraits: [], exclusions: [] },
    { id: "baseballplayer", isFree: false, cost: 4, label: "Jogador de Beisebol", desc: "", xpBoosts: { Blunt: 1 }, grantedTraits: [], exclusions: [] },
    { id: "blacksmith", isFree: false, cost: 6, label: "Conhecimento em Ferraria", desc: "Pode usar uma bigorna para criar itens de metal.", xpBoosts: { Blacksmith: 2, Maintenance: 1 }, grantedTraits: [], exclusions: ["blacksmith2"] },
    { id: "blacksmith2", isFree: true, cost: 0, label: "Conhecimento em Ferraria", desc: "Pode usar uma bigorna para criar itens de metal.", xpBoosts: {}, grantedTraits: [], exclusions: ["blacksmith"] },
    { id: "brave", isFree: false, cost: 4, label: "Corajoso", desc: "Menor propensão a entrar em pânico.", xpBoosts: {}, grantedTraits: [], exclusions: ["cowardly", "agoraphobic", "claustrophobic", "desensitized"] },
    { id: "brawler", isFree: false, cost: 6, label: "Brigão", desc: "", xpBoosts: { Axe: 1, Blunt: 1 }, grantedTraits: [], exclusions: [] },
    { id: "burglar", isFree: true, cost: 0, label: "Ladrão", desc: "Pode fazer ligação direta em veículos. Bônus em forçar a abertura de portas e janelas.", xpBoosts: {}, grantedTraits: [], exclusions: [] },
    { id: "claustrophobic", isFree: false, cost: -4, label: "Claustrofóbico", desc: "Entra em pânico em ambientes internos pequenos.", xpBoosts: {}, grantedTraits: [], exclusions: ["adrenalinejunkie", "agoraphobic", "brave", "desensitized"] },
    { id: "clumsy", isFree: false, cost: -2, label: "Desastrado", desc: "Faz mais barulho ao se mover.", xpBoosts: {}, grantedTraits: [], exclusions: ["graceful"] },
    { id: "conspicuous", isFree: false, cost: -4, label: "Chamativo", desc: "Maior chance de chamar a atenção dos zumbis.", xpBoosts: {}, grantedTraits: [], exclusions: ["inconspicuous"] },
    { id: "cook", isFree: false, cost: 3, label: "Cozinheiro", desc: "Conhece receitas culinárias.", xpBoosts: { Cooking: 2, Butchering: 1 }, grantedTraits: [], exclusions: ["cook2"] },
    { id: "cook2", isFree: true, cost: 0, label: "Cozinheiro", desc: "Conhece receitas culinárias.", xpBoosts: {}, grantedTraits: [], exclusions: ["cook"] },
    { id: "cowardly", isFree: false, cost: -2, label: "Covarde", desc: "Propensão muito maior a entrar em pânico.", xpBoosts: {}, grantedTraits: [], exclusions: ["adrenalinejunkie", "brave", "desensitized"] },
    { id: "crafty", isFree: false, cost: 3, label: "Engenhoso", desc: "Ganha mais XP em habilidades de Fabricação.", xpBoosts: {}, grantedTraits: [], exclusions: ["fastlearner", "slowlearner"] },
    { id: "deaf", isFree: false, cost: -12, label: "Surdo", desc: "Não ouve nenhum som.", xpBoosts: {}, grantedTraits: [], exclusions: ["hardofhearing", "keenhearing"] },
    { id: "desensitized", isFree: true, cost: 0, label: "Dessensibilização", desc: "Propensão muito menor ao pânico.<br>Ignora o desconforto.", xpBoosts: {}, grantedTraits: [], exclusions: ["adrenalinejunkie", "agoraphobic", "brave", "claustrophobic", "cowardly", "hemophobic"] },
    { id: "dextrous", isFree: false, cost: 2, label: "Mãos Ágeis", desc: "Transfere itens do inventário rapidamente.", xpBoosts: {}, grantedTraits: [], exclusions: ["allthumbs"] },
    { id: "disorganized", isFree: false, cost: -6, label: "Desorganizado", desc: "Menor capacidade de armazenamento nos recipientes.", xpBoosts: {}, grantedTraits: [], exclusions: ["organized"] },
    { id: "eagleeyed", isFree: false, cost: 4, label: "Olhos de Águia", desc: "Transição de visibilidade mais rápida.<br>Arco de visão maior.", xpBoosts: {}, grantedTraits: [], exclusions: ["shortsighted"] },
    { id: "emaciated", isFree: true, cost: -10, label: "Emaciação", desc: "Pouca força, pouca resistência e maior propensão a lesões.", xpBoosts: {}, grantedTraits: [], exclusions: ["obese", "overweight"] },
    { id: "fasthealer", isFree: false, cost: 6, label: "Cicatrização Rápida", desc: "Se recupera rapidamente de ferimentos e doenças.", xpBoosts: {}, grantedTraits: [], exclusions: ["slowhealer"] },
    { id: "fastlearner", isFree: false, cost: 6, label: "Aprendiz Rápido", desc: "Ganha mais XP.", xpBoosts: {}, grantedTraits: [], exclusions: ["crafty", "slowlearner"] },
    { id: "fastreader", isFree: false, cost: 2, label: "Leitura Dinâmica", desc: "Leva menos tempo para ler livros.", xpBoosts: {}, grantedTraits: [], exclusions: ["slowreader", "illiterate"] },
    { id: "feeble", isFree: false, cost: -6, label: "Fraco", desc: "Menor capacidade de repelir alvos com armas corpo a corpo.<br>Menor capacidade de carga.", xpBoosts: { Strength: -2 }, grantedTraits: [], exclusions: ["stout", "strong", "weak"] },
    { id: "firstaid", isFree: false, cost: 2, label: "Primeiros Socorros", desc: "Fez curso de Primeiros Socorros.", xpBoosts: { Doctor: 1 }, grantedTraits: [], exclusions: [] },
    { id: "fishing", isFree: false, cost: 4, label: "Pescador", desc: "Conhece o básico de Pescaria.", xpBoosts: { Fishing: 1 }, grantedTraits: [], exclusions: [] },
    { id: "fit", isFree: false, cost: 6, label: "Em Forma", desc: "Possui boa aptidão física.", xpBoosts: { Fitness: 2 }, grantedTraits: [], exclusions: ["athletic", "obese", "out of shape", "overweight", "unfit"] },
    { id: "formerscout", isFree: false, cost: 6, label: "Ex-Escoteiro", desc: "Acende fogueiras mais rápido.", xpBoosts: { Doctor: 1, PlantScavenging: 1, Fishing: 1 }, grantedTraits: [], exclusions: [] },
    { id: "gardener", isFree: false, cost: 2, label: "Jardineiro", desc: "Conhece o básico de Agricultura.", xpBoosts: { Farming: 1 }, grantedTraits: [], exclusions: [] },
    { id: "graceful", isFree: false, cost: 4, label: "Gracioso", desc: "Faz menos barulho ao se mover.", xpBoosts: {}, grantedTraits: [], exclusions: ["clumsy"] },
    { id: "gymnast", isFree: false, cost: 5, label: "Ginasta", desc: "", xpBoosts: { Lightfoot: 1, Nimble: 1 }, grantedTraits: [], exclusions: [] },
    { id: "handy", isFree: false, cost: 8, label: "Habilidoso", desc: "Constrói estruturas com mais rapidez e resistência.", xpBoosts: { Carving: 1, Maintenance: 1, Masonry: 1, Woodwork: 1 }, grantedTraits: [], exclusions: [] },
    { id: "hardofhearing", isFree: false, cost: -4, label: "Ruim de Audição", desc: "Raio de percepção menor.<br>Alcance auditivo menor.", xpBoosts: {}, grantedTraits: [], exclusions: ["deaf", "keenhearing"] },
    { id: "heartyappetite", isFree: false, cost: -4, label: "Comilão", desc: "Precisa comer com mais frequência.", xpBoosts: {}, grantedTraits: [], exclusions: ["lighteater", "very underweight"] },
    { id: "hemophobic", isFree: false, cost: -5, label: "Hemofóbico", desc: "Entra em pânico ao prestar primeiros socorros.<br>Fica sob estresse quando coberto de sangue.", xpBoosts: {}, grantedTraits: [], exclusions: ["desensitized"] },
    { id: "herbalist", isFree: false, cost: 4, label: "Herbalista", desc: "Pode encontrar ervas medicinais e usá-las para preparar cataplasmas.", xpBoosts: { PlantScavenging: 1 }, grantedTraits: [], exclusions: ["herbalist_prof"] },
    { id: "herbalist_prof", isFree: true, cost: 0, label: "Herbalista", desc: "Pode encontrar ervas medicinais e usá-las para preparar cataplasmas.", xpBoosts: { PlantScavenging: 1 }, grantedTraits: [], exclusions: ["herbalist"] },
    { id: "highthirst", isFree: false, cost: -2, label: "Sedento", desc: "Precisa de mais água para sobreviver.", xpBoosts: {}, grantedTraits: [], exclusions: ["lowthirst"] },
    { id: "hiker", isFree: false, cost: 5, label: "Trilheiro", desc: "", xpBoosts: { PlantScavenging: 1, Trapping: 1 }, grantedTraits: [], exclusions: [] },
    { id: "hunter", isFree: false, cost: 8, label: "Caçador", desc: "", xpBoosts: { Aiming: 1, Tracking: 1, Sneak: 1, SmallBlade: 1, Butchering: 1 }, grantedTraits: [], exclusions: [] },
    { id: "illiterate", isFree: false, cost: -10, label: "Analfabeto", desc: "Não consegue ler nenhum livro nem texto encontrado no mundo.", xpBoosts: {}, grantedTraits: [], exclusions: ["fastreader", "slowreader"] },
    { id: "inconspicuous", isFree: false, cost: 4, label: "Discreto", desc: "Menor chance de chamar a atenção dos zumbis.", xpBoosts: {}, grantedTraits: [], exclusions: ["conspicuous"] },
    { id: "insomniac", isFree: false, cost: -6, label: "Sono Leve", desc: "Diminui o cansaço mais lentamente ao dormir.", xpBoosts: {}, grantedTraits: [], exclusions: [] },
    { id: "inventive", isFree: false, cost: 2, label: "Inventor", desc: "Precisa de níveis menores para pesquisar receitas a partir de itens.", xpBoosts: {}, grantedTraits: [], exclusions: ["inventive_prof"] },
    { id: "inventive_prof", isFree: true, cost: 0, label: "Inventor", desc: "Precisa de níveis menores para pesquisar receitas a partir de itens.", xpBoosts: {}, grantedTraits: [], exclusions: ["inventive"] },
    { id: "irongut", isFree: false, cost: 2, label: "Estômago de Ferro", desc: "Menor chance de ter intoxicação alimentar.", xpBoosts: {}, grantedTraits: [], exclusions: ["weakstomach"] },
    { id: "jogger", isFree: false, cost: 4, label: "Corredor", desc: "", xpBoosts: { Sprinting: 1 }, grantedTraits: [], exclusions: [] },
    { id: "keenhearing", isFree: false, cost: 6, label: "Audição Aguçada", desc: "Raio de percepção maior.", xpBoosts: {}, grantedTraits: [], exclusions: ["deaf", "hardofhearing"] },
    { id: "lighteater", isFree: false, cost: 2, label: "Estômago Pequeno", desc: "Precisa comer com menos frequência.", xpBoosts: {}, grantedTraits: [], exclusions: ["heartyappetite", "obese"] },
    { id: "lowthirst", isFree: false, cost: 2, label: "Hidratado", desc: "Precisa de menos água para sobreviver.", xpBoosts: {}, grantedTraits: [], exclusions: ["highthirst"] },
    { id: "marksman", isFree: true, cost: 0, label: "Boa Pontaria", desc: "Maior precisão e dano com armas de fogo.<br>Recarga mais rápida.", xpBoosts: {}, grantedTraits: [], exclusions: [] },
    { id: "mason", isFree: false, cost: 2, label: "Alvenaria", desc: "Melhor ao construir estruturas de pedra e tijolo.", xpBoosts: { Masonry: 2 }, grantedTraits: [], exclusions: [] },
    { id: "mechanics", isFree: false, cost: 3, label: "Mecânico Amador", desc: "Conhece modelos de veículos comuns e comerciais, além de saber consertá-los.", xpBoosts: { Mechanics: 1 }, grantedTraits: [], exclusions: ["mechanics2"] },
    { id: "mechanics2", isFree: true, cost: 0, label: "Mecânico Amador", desc: "Conhece modelos de veículos comuns e comerciais.", xpBoosts: {}, grantedTraits: [], exclusions: ["mechanics"] },
    { id: "needslesssleep", isFree: false, cost: 3, label: "Madrugador", desc: "Precisa dormir menos.", xpBoosts: {}, grantedTraits: [], exclusions: ["needsmoresleep"] },
    { id: "needsmoresleep", isFree: false, cost: -4, label: "Dorminhoco", desc: "Precisa dormir mais.", xpBoosts: {}, grantedTraits: [], exclusions: ["needslesssleep"] },
    { id: "nightowl", isFree: true, cost: 0, label: "Coruja da Noite", desc: "Requer pouco sono.<br>Fica mais alerta mesmo dormindo.", xpBoosts: {}, grantedTraits: [], exclusions: [] },
    { id: "nightvision", isFree: false, cost: 3, label: "Olhos de Gato", desc: "Melhor visão noturna.", xpBoosts: {}, grantedTraits: [], exclusions: [] },
    { id: "nutritionist", isFree: false, cost: 2, label: "Nutricionista", desc: "Permite ver os valores nutricionais de qualquer alimento.", xpBoosts: { Cooking: 1 }, grantedTraits: [], exclusions: ["nutritionist2"] },
    { id: "nutritionist2", isFree: true, cost: 0, label: "Nutricionista", desc: "Permite ver os valores nutricionais de qualquer alimento.", xpBoosts: {}, grantedTraits: [], exclusions: ["nutritionist"] },
    { id: "obese", isFree: true, cost: 0, label: "Muito Acima do Peso", desc: "Velocidade de corrida reduzida, resistência muito baixa.", xpBoosts: { Fitness: -2 }, grantedTraits: [], exclusions: ["athletic", "emaciated", "fit", "lighteater", "very underweight", "underweight", "overweight"] },
    { id: "organized", isFree: false, cost: 4, label: "Organizado", desc: "Maior capacidade de armazenamento nos recipientes.", xpBoosts: {}, grantedTraits: [], exclusions: ["disorganized"] },
    { id: "outdoorsman", isFree: false, cost: 2, label: "Andarilho", desc: "Sofre menos com condições climáticas adversas.", xpBoosts: {}, grantedTraits: [], exclusions: [] },
    { id: "out of shape", isFree: false, cost: -6, label: "Fora de Forma", desc: "Pouca resistência e regeneração lenta.", xpBoosts: { Fitness: -2 }, grantedTraits: [], exclusions: ["athletic", "fit", "unfit"] },
    { id: "overweight", isFree: true, cost: 0, label: "Acima do Peso", desc: "Velocidade de corrida reduzida, pouca resistência.", xpBoosts: { Fitness: -1 }, grantedTraits: [], exclusions: ["athletic", "fit", "emaciated", "very underweight", "underweight"] },
    { id: "pacifist", isFree: false, cost: -5, label: "Combatente Relutante", desc: "Ganho reduzido de XP de combate.", xpBoosts: {}, grantedTraits: [], exclusions: [] },
    { id: "pronetoillness", isFree: false, cost: -4, label: "Baixa Imunidade", desc: "Maior propensão a doenças.<br>Zumbificação mais rápida.", xpBoosts: {}, grantedTraits: [], exclusions: ["resilient"] },
    { id: "resilient", isFree: false, cost: 4, label: "Resiliente", desc: "Menor propensão a doenças.<br>Zumbificação mais lenta.", xpBoosts: {}, grantedTraits: [], exclusions: ["pronetoillness"] },
    { id: "shortsighted", isFree: false, cost: -2, label: "Míope", desc: "Menor distância de visão.<br>Miras de armas menos eficazes.", xpBoosts: {}, grantedTraits: [], exclusions: ["eagleeyed"] },
    { id: "slowhealer", isFree: false, cost: -3, label: "Cicatrização Lenta", desc: "Recupera-se lentamente de ferimentos e doenças.", xpBoosts: {}, grantedTraits: [], exclusions: ["fasthealer"] },
    { id: "slowlearner", isFree: false, cost: -6, label: "Aprendiz Lento", desc: "Ganha menos XP.", xpBoosts: {}, grantedTraits: [], exclusions: ["crafty", "fastlearner"] },
    { id: "slowreader", isFree: false, cost: -2, label: "Leitura Lenta", desc: "Demora mais para ler livros e outros textos.", xpBoosts: {}, grantedTraits: [], exclusions: ["fastreader", "illiterate"] },
    { id: "smoker", isFree: false, cost: -3, label: "Fumante", desc: "A tristeza aumenta quando não fuma tabaco.", xpBoosts: {}, grantedTraits: [], exclusions: ["athletic"] },
    { id: "speeddemon", isFree: false, cost: 1, label: "Bom de Volante", desc: "Dirige muito rápido.", xpBoosts: {}, grantedTraits: [], exclusions: ["sundaydriver"] },
    { id: "stout", isFree: false, cost: 6, label: "Forte", desc: "Maior capacidade de repelir alvos.<br>Maior capacidade de carga.", xpBoosts: { Strength: 2 }, grantedTraits: [], exclusions: ["feeble", "strong", "weak"] },
    { id: "strong", isFree: false, cost: 10, label: "Musculoso", desc: "Maior capacidade de repelir alvos.<br>Maior capacidade de carga.", xpBoosts: { Strength: 4 }, grantedTraits: [], exclusions: ["feeble", "stout", "weak"] },
    { id: "sundaydriver", isFree: false, cost: -1, label: "Ruim de Volante", desc: "Dirige muito devagar.", xpBoosts: {}, grantedTraits: [], exclusions: ["speeddemon"] },
    { id: "tailor", isFree: false, cost: 4, label: "Costureiro", desc: "", xpBoosts: { Tailoring: 1 }, grantedTraits: [], exclusions: [] },
    { id: "target_shooter", isFree: false, cost: 5, label: "Atirador de Tiro ao Alvo", desc: "", xpBoosts: { Aiming: 1 }, grantedTraits: [], exclusions: [] },
    { id: "thickskinned", isFree: false, cost: 8, label: "Casca Grossa", desc: "Menor chance de sofrer arranhões ou mordidas.", xpBoosts: {}, grantedTraits: [], exclusions: ["thinskinned"] },
    { id: "thinskinned", isFree: false, cost: -8, label: "Pele Frágil", desc: "Maior chance de sofrer arranhões ou mordidas.", xpBoosts: {}, grantedTraits: [], exclusions: ["thickskinned"] },
    { id: "tinkerer", isFree: false, cost: 4, label: "Faz-tudo", desc: "", xpBoosts: { Maintenance: 1 }, grantedTraits: [], exclusions: [] },
    { id: "underweight", isFree: true, cost: 0, label: "Abaixo do Peso", desc: "Pouca força, pouca resistência.", xpBoosts: { Fitness: -1 }, grantedTraits: [], exclusions: ["obese", "very underweight", "overweight"] },
    { id: "unfit", isFree: false, cost: -10, label: "Sedentário", desc: "Resistência muito baixa e regeneração lenta.", xpBoosts: { Fitness: -4 }, grantedTraits: [], exclusions: ["athletic", "fit", "out of shape"] },
    { id: "very underweight", isFree: true, cost: 0, label: "Muito Abaixo do Peso", desc: "Força e resistência muito baixas.", xpBoosts: { Fitness: -2 }, grantedTraits: [], exclusions: ["athletic", "obese", "overweight", "heartyappetite", "underweight"] },
    { id: "weak", isFree: false, cost: -10, label: "Franzino", desc: "Capacidade de carga extremamente baixa.", xpBoosts: { Strength: -5 }, grantedTraits: [], exclusions: ["feeble", "stout", "strong"] },
    { id: "weakstomach", isFree: false, cost: -2, label: "Estômago Fraco", desc: "Maior chance de ter intoxicação alimentar.", xpBoosts: {}, grantedTraits: [], exclusions: ["irongut"] },
    { id: "weightgain", isFree: false, cost: -2, label: "Metabolismo Lento", desc: "Tendência permanente a ganhar peso.", xpBoosts: {}, grantedTraits: ["overweight"], exclusions: ["weightloss"] },
    { id: "weightloss", isFree: false, cost: -2, label: "Metabolismo Acelerado", desc: "Tendência permanente a perder peso.", xpBoosts: {}, grantedTraits: ["underweight"], exclusions: ["weightgain"] },
    { id: "whittler", isFree: false, cost: 2, label: "Entalhamento", desc: "Pode entalhar itens de madeira e osso.", xpBoosts: { Carving: 2 }, grantedTraits: [], exclusions: [] },
    { id: "wildernessknowledge", isFree: false, cost: 8, label: "Sobrevivencialista", desc: "Pode encontrar ervas medicinais e fabricar ferramentas de pedra e osso.", xpBoosts: { PlantScavenging: 1, FlintKnapping: 1, Maintenance: 1, Carving: 1 }, grantedTraits: [], exclusions: [] }
  ];

  const FALLBACK_HAIR_STYLES = {
    male: [
      { id: "Bald", label: "Careca" },
      { id: "Short", label: "Curto" },
      { id: "CrewCut", label: "Raspado" },
      { id: "Picard", label: "Picard" },
      { id: "Baldspot", label: "Calvo" },
      { id: "Recede", label: "Com Entradas" },
      { id: "Messy", label: "Bagunçado" },
      { id: "MessyCurly", label: "Bagunçado (Cacheado)" },
      { id: "ShortAfroCurly", label: "Curto (Afro)" },
      { id: "Donny", label: "Errol Costello" },
      { id: "CentreParting", label: "Repartido (Centro)" },
      { id: "LeftParting", label: "Repartido (Esquerda)" },
      { id: "RightParting", label: "Repartido (Direita)" },
      { id: "CentrePartingLong", label: "Longo Repartido (Centro)" },
      { id: "GreasedBack", label: "Penteado para Trás" },
      { id: "FlatTop", label: "Corte Reto" },
      { id: "Spike", label: "Rabo de Pato" },
      { id: "Mullet", label: "Mullet" },
      { id: "MulletCurly", label: "Mullet (Cacheado)" },
      { id: "Metal", label: "Longo Liso" },
      { id: "Fabian", label: "Fabian" },
      { id: "FabianCurly", label: "Fabian (Cacheado)" },
      { id: "PonyTail", label: "Rabo de Cavalo" },
      { id: "Cornrows", label: "Tranças Nagô" },
      { id: "Fresh", label: "Moderno" },
      { id: "MohawkShort", label: "Moicano Curto" },
      { id: "MohawkFan", label: "Moicano em Leque" },
      { id: "MohawkSpike", label: "Moicano Espetado" },
      { id: "LibertySpikes", label: "Espetado" },
      { id: "Braids", label: "Tranças" },
      { id: "LongBraids", label: "Tranças Longas" }
    ],
    female: [
      { id: "Bald", label: "Careca" },
      { id: "Demi", label: "Corte Militar" },
      { id: "Spike", label: "Rabo de Pato" },
      { id: "Bob", label: "Chanel" },
      { id: "BobCurly", label: "Chanel (Cacheado)" },
      { id: "OverEye", label: "Sobre o Olho Direito" },
      { id: "OverEyeCurly", label: "Sobre o Olho Direito (Cacheado)" },
      { id: "OverLeftEye", label: "Sobre o Olho Esquerdo" },
      { id: "Bun", label: "Coque" },
      { id: "BunCurly", label: "Coque (Cacheado)" },
      { id: "Back", label: "Preso para Trás" },
      { id: "Long", label: "Lob" },
      { id: "Longcurly", label: "Lob (Cacheado)" },
      { id: "Long2", label: "Longo" },
      { id: "Long2curly", label: "Longo (Cacheado)" },
      { id: "Kate", label: "Mullet" },
      { id: "KateCurly", label: "Mullet (Cacheado)" },
      { id: "Rachel", label: "Raquel" },
      { id: "RachelCurly", label: "Raquel (Cacheado)" },
      { id: "PonyTail", label: "Rabo de Cavalo" },
      { id: "CentreParting", label: "Repartido (Centro)" },
      { id: "LeftParting", label: "Repartido (Esquerda)" },
      { id: "RightParting", label: "Repartido (Direita)" },
      { id: "CentrePartingLong", label: "Longo Repartido (Centro)" },
      { id: "Cornrows", label: "Tranças Nagô" },
      { id: "TopCurls", label: "Cachos no Topo" },
      { id: "MohawkShort", label: "Moicano Curto" },
      { id: "LongBraids", label: "Tranças Longas" }
    ]
  };

  const FALLBACK_BEARD_STYLES = [
    { id: "", label: "Nenhuma" },
    { id: "Chops", label: "Costeletas" },
    { id: "Moustache", label: "Bigode" },
    { id: "Goatee", label: "Cavanhaque" },
    { id: "BeardOnly", label: "Honest Abe" },
    { id: "Full", label: "Cheia" },
    { id: "Long", label: "Barba Longa" },
    { id: "LongScruffy", label: "Por Fazer" },
    { id: "Chin", label: "Barbicha" },
    { id: "PointyChin", label: "Barbicha Pontuda" }
  ];

  const SLOT_LABELS_PT = {
    Belt: "Cinto",
    Hat: "Chapéu",
    FullHat: "Capacete",
    Eyes: "Óculos",
    LeftEye: "Tapa-Olho Esq.",
    RightEye: "Tapa-Olho Dir.",
    Mask: "Máscara",
    MaskEyes: "Máscara (Olhos)",
    MaskFull: "Máscara (Rosto)",
    TankTop: "Regata",
    Shirt: "Camisa",
    ShortSleeveShirt: "Camisa Manga Curta",
    Tshirt: "Camiseta",
    Sweater: "Suéter",
    SweaterHat: "Moletom c/ Capuz",
    Jacket: "Jaqueta",
    JacketBulky: "Casaco Grosso",
    JacketSuit: "Paletó",
    Pants: "Calças",
    ShortPants: "Bermuda",
    ShortsShort: "Shorts",
    Skirt: "Saia",
    LongSkirt: "Saia Longa",
    Dress: "Vestido",
    LongDress: "Vestido Longo",
    Socks: "Meias",
    Shoes: "Sapatos",
    Necklace: "Colar",
    Necklace_Long: "Colar Longo",
    Neck: "Pescoço / Gravata",
    TorsoExtra: "Avental / Colete",
    TorsoExtraVest: "Colete",
    TorsoExtraVestBullet: "Colete Balístico",
    Hands: "Luvas",
    Scarf: "Cachecol",
    FullSuit: "Traje Completo",
    Boilersuit: "Macacão",
    Back: "Mochila (Costas)",
    FannyPackFront: "Pochete (Frente)",
    FannyPackBack: "Pochete (Atrás)",
    LeftWrist: "Pulso Esquerdo",
    RightWrist: "Pulso Direito"
  };

  const DEFAULT_SLOT_ORDER = [
    "Belt", "Hat", "Eyes", "Mask", "MaskFull", "Neck",
    "TankTop", "Shirt", "Tshirt", "Sweater", "Jacket",
    "TorsoExtra", "TorsoExtraVest", "Hands",
    "Pants", "Skirt", "Dress", "Socks", "Shoes", "Necklace"
  ];

  const CORE_DEFAULT_SLOTS_FEMALE = new Set(["Belt", "Hat", "Eyes", "TankTop", "Shirt", "Tshirt", "Pants", "Skirt", "Dress", "Socks", "Shoes", "Necklace"]);
  const CORE_DEFAULT_SLOTS_MALE = new Set(["Belt", "Hat", "Eyes", "TankTop", "Shirt", "Tshirt", "Pants", "Socks", "Shoes", "Necklace"]);
  const EXTRA_SLOTS = [
    "Sweater", "SweaterHat", "Jacket", "JacketBulky", "JacketSuit",
    "FullSuit", "Boilersuit", "TorsoExtra", "TorsoExtraVest", "TorsoExtraVestBullet",
    "Mask", "MaskEyes", "Hands", "Scarf", "Neck",
    "Back", "FannyPackFront", "FannyPackBack", "LeftWrist", "RightWrist"
  ];

  // Exclusões mútuas entre slots de vestuário (BodyLocations.lua)
  const SLOT_EXCLUSIONS = {
    Dress: ["Pants", "Skirt", "ShortPants", "ShortsShort", "LongSkirt", "LongDress", "Shirt", "ShortSleeveShirt"],
    LongDress: ["Pants", "Skirt", "ShortPants", "ShortsShort", "LongSkirt", "Dress", "Shirt", "ShortSleeveShirt"],
    Skirt: ["Pants", "Dress", "LongDress", "ShortPants", "ShortsShort", "LongSkirt"],
    LongSkirt: ["Pants", "Dress", "LongDress", "ShortPants", "ShortsShort", "Skirt"],
    Pants: ["Skirt", "LongSkirt", "Dress", "LongDress"],
    ShortPants: ["Skirt", "LongSkirt", "Dress", "LongDress"],
    ShortsShort: ["Skirt", "LongSkirt", "Dress", "LongDress"],
    MaskEyes: ["Eyes", "LeftEye", "RightEye"],
    MaskFull: ["Eyes", "LeftEye", "RightEye"],
    Eyes: ["MaskEyes", "MaskFull"],
    FullHat: ["Hat", "Mask", "MaskEyes", "MaskFull", "Eyes"],
    FullSuit: ["Sweater", "SweaterHat", "Jacket", "JacketBulky", "JacketSuit", "Dress", "LongDress", "Pants", "Skirt", "TorsoExtra", "TorsoExtraVest", "TorsoExtraVestBullet", "Boilersuit"],
    Boilersuit: ["FullSuit", "Dress", "LongDress", "Pants", "Skirt"]
  };

  // ClothingSelectionDefinitions fallback (usado se /api/pz/catalog ainda não trouxer clothingDefinitions)
  const FALLBACK_CLOTHING_DEFS = {
    default: {
      Female: {
        Belt: { items: ["Base.Belt2"] },
        Hat: { chance: 10, items: ["Base.Hat_BaseballCap", "Base.Hat_BaseballCapTINT", "Base.Hat_BucketHat", "Base.Hat_GolfHat", "Base.Hat_Fedora", "Base.Hat_Visor_WhiteTINT"] },
        Eyes: { chance: 10, items: ["Base.Glasses_Cosmetic_Normal", "Base.Glasses_Reading"] },
        TankTop: { chance: 10, items: ["Base.Vest_DefaultTEXTURE_TINT"] },
        Shirt: { chance: 10, items: ["Base.Shirt_FormalTINT", "Base.Shirt_FormalWhite_ShortSleeveTINT", "Base.Shirt_HawaiianTINT"] },
        Tshirt: { items: ["Base.Tshirt_DefaultTEXTURE_TINT", "Base.Tshirt_WhiteLongSleeveTINT", "Base.Tshirt_PoloStripedTINT", "Base.Tshirt_PoloTINT", "Base.Shirt_CropTopTINT", "Base.Shirt_CropTopNoArmTINT", "Base.BoobTube"] },
        Pants: { items: ["Base.Trousers_DefaultTEXTURE_TINT", "Base.Trousers_Denim", "Base.Shorts_LongDenim", "Base.Shorts_ShortDenim", "Base.Shorts_ShortFormal"] },
        Skirt: { chance: 50, items: ["Base.Skirt_Knees", "Base.Skirt_Long", "Base.Skirt_Mini", "Base.Skirt_Normal"] },
        Dress: { chance: 10, items: ["Base.Dress_Normal", "Base.Dress_Knees", "Base.Dress_Long", "Base.Dress_long_Straps", "Base.Dress_SmallStrapless", "Base.Dress_Straps", "Base.DressKnees_Straps", "Base.Dress_SmallStraps"] },
        Socks: { items: ["Base.Socks_Ankle", "Base.Socks_Long"] },
        Shoes: { items: ["Base.Shoes_Random", "Base.Shoes_TrainerTINT", "Base.Shoes_Strapped"] },
        Necklace: { chance: 0, items: ["Base.Necklace_Crucifix"] }
      },
      Male: {
        Belt: { items: ["Base.Belt2"] },
        Hat: { chance: 10, items: ["Base.Hat_BaseballCap", "Base.Hat_BaseballCapTINT", "Base.Hat_BucketHat", "Base.Hat_GolfHat", "Base.Hat_Fedora", "Base.Hat_Visor_WhiteTINT"] },
        Eyes: { chance: 10, items: ["Base.Glasses_Cosmetic_Normal", "Base.Glasses_Reading"] },
        TankTop: { chance: 30, items: ["Base.Vest_DefaultTEXTURE_TINT"] },
        Shirt: { chance: 10, items: ["Base.Shirt_FormalTINT", "Base.Shirt_FormalWhite_ShortSleeveTINT", "Base.Shirt_HawaiianTINT"] },
        Tshirt: { items: ["Base.Tshirt_DefaultTEXTURE_TINT", "Base.Tshirt_WhiteLongSleeveTINT", "Base.Tshirt_PoloStripedTINT", "Base.Tshirt_PoloTINT"] },
        Pants: { items: ["Base.Trousers_DefaultTEXTURE_TINT", "Base.Trousers_Denim", "Base.Shorts_LongDenim", "Base.Shorts_ShortDenim", "Base.Shorts_ShortFormal"] },
        Socks: { items: ["Base.Socks_Ankle", "Base.Socks_Long"] },
        Shoes: { items: ["Base.Shoes_Random", "Base.Shoes_TrainerTINT"] },
        Necklace: { chance: 0, items: ["Base.Necklace_Crucifix"] }
      }
    },
    fireofficer: {
      Female: {
        Hat: { chance: 10, items: ["Base.Hat_BaseballCap_FireDept"] },
        Tshirt: { items: ["Base.Tshirt_Profession_FiremanBlue", "Base.Tshirt_Profession_FiremanRed", "Base.Tshirt_Profession_FiremanRed02", "Base.Tshirt_Profession_FiremanWhite"] },
        Pants: { items: ["Base.Trousers_Fireman"] },
        Shoes: { items: ["Base.Shoes_Black", "Base.Shoes_ArmyBoots"] }
      }
    },
    policeofficer: {
      Female: {
        Hat: { chance: 10, items: ["Base.Hat_Police", "Base.Hat_BaseballCap_Police"] },
        Eyes: { chance: 10, items: ["Base.Glasses", "Base.Glasses_Aviators"] },
        Shirt: { chance: 20, items: ["Base.Shirt_OfficerWhite", "Base.Shirt_PoliceBlue", "Base.Tshirt_PoliceBlue"] },
        Tshirt: { items: ["Base.Tshirt_Profession_PoliceBlue", "Base.Tshirt_Profession_PoliceWhite"] },
        Pants: { items: ["Base.Trousers_Police"] }
      }
    },
    parkranger: {
      Female: {
        Hat: { chance: 10, items: ["Base.Hat_Ranger"] },
        Shirt: { items: ["Base.Shirt_Ranger", "Base.Tshirt_Ranger"] },
        Tshirt: { items: ["Base.Tshirt_Profession_RangerBrown", "Base.Tshirt_Profession_RangerGreen"] },
        Pants: { items: ["Base.Trousers_Ranger"] }
      }
    },
    constructionworker: {
      Female: {
        Shirt: { items: ["Base.Shirt_Denim"] },
        TorsoExtra: { chance: 30, items: ["Base.Vest_HighViz"] },
        Pants: { items: ["Base.Trousers_JeanBaggy"] }
      }
    },
    securityguard: {
      Female: {
        Shirt: { items: ["Base.Shirt_FormalWhite"] },
        Pants: { items: ["Base.Trousers_Black"] }
      }
    },
    carpenter: {
      Female: {
        Mask: { chance: 5, items: ["Base.Hat_DustMask"] },
        Eyes: { chance: 10, items: ["Base.Glasses_SafetyGoggles"] },
        Shirt: { items: ["Base.Shirt_Denim", "Base.Shirt_Lumberjack"] },
        Pants: { items: ["Base.Trousers_JeanBaggy"] }
      }
    },
    burglar: {
      Female: {
        Hat: { chance: 10, items: ["Base.Hat_Beany"] },
        Mask: { chance: 5, items: ["Base.Hat_BandanaMaskTINT"] },
        MaskFull: { chance: 5, items: ["Base.Hat_BalaclavaFull"] },
        Eyes: { chance: 10, items: ["Base.Glasses_Sun"] },
        Pants: { items: ["Base.Trousers_Denim"] }
      }
    },
    chef: {
      Female: {
        Hat: { chance: 10, items: ["Base.Hat_ChefHat"] },
        Jacket: { chance: 50, items: ["Base.Jacket_Chef"] },
        Pants: { items: ["Base.Trousers_Chef"] }
      }
    },
    repairman: {
      Female: {
        Shirt: { items: ["Base.Shirt_Denim"] },
        Pants: { items: ["Base.Trousers_Denim"] }
      }
    },
    farmer: {
      Female: {
        Hat: { chance: 10, items: ["Base.Hat_Cowboy", "Base.Hat_SummerHat"] },
        Shirt: { items: ["Base.Shirt_Denim", "Base.Shirt_Lumberjack"] },
        Pants: { items: ["Base.Trousers_Denim"] },
        Shoes: { chance: 20, items: ["Base.Shoes_Wellies"] }
      },
      Male: {
        Hat: { chance: 10, items: ["Base.Hat_Cowboy"] },
        Shirt: { items: ["Base.Shirt_Denim", "Base.Shirt_Lumberjack"] },
        Pants: { items: ["Base.Trousers_Denim"] },
        Shoes: { chance: 20, items: ["Base.Shoes_Wellies"] }
      }
    },
    fisherman: {
      Female: {
        Hat: { chance: 10, items: ["Base.Hat_Beany", "Base.Hat_BonnieHat_CamoGreen"] },
        Shirt: { items: ["Base.Shirt_Denim", "Base.Shirt_Lumberjack"] },
        Pants: { items: ["Base.Trousers_JeanBaggy"] },
        Shoes: { chance: 20, items: ["Base.Shoes_Wellies"] }
      }
    },
    doctor: {
      Female: {
        Neck: { chance: 70, items: ["Base.Tie_Full"] },
        Hat: { chance: 5, items: ["Base.Hat_SurgicalMask"] },
        Shirt: { items: ["Base.Shirt_FormalTINT"] },
        Hands: { chance: 5, items: ["Base.Gloves_Surgical"] },
        Pants: { items: ["Base.Trousers_SuitTEXTURE"] }
      }
    },
    veteran: {
      Female: {
        Hat: { chance: 10, items: ["Base.Hat_BaseballCapArmy", "Base.Hat_BeretArmy", "Base.Hat_BonnieHat_CamoGreen", "Base.Hat_Bandana"] },
        Eyes: { chance: 10, items: ["Base.Glasses_Eyepatch_Left", "Base.Glasses_Eyepatch_Right", "Base.Glasses_Shooting"] },
        Shirt: { chance: 10, items: ["Base.Shirt_CamoGreen"] },
        Tshirt: { items: ["Base.Tshirt_Profession_VeterenGreen", "Base.Tshirt_Profession_VeterenRed"] },
        Pants: { items: ["Base.Shorts_CamoGreenLong"] },
        Shoes: { items: ["Base.Shoes_TrainerTINT"] },
        Necklace: { chance: 80, items: ["Base.Necklace_DogTag"] }
      }
    },
    nurse: {
      Female: {
        Hat: { chance: 10, items: ["Base.Hat_SurgicalCap"] },
        Mask: { chance: 5, items: ["Base.Hat_SurgicalMask"] },
        Shirt: { items: ["Base.Shirt_Scrubs"] },
        Hands: { chance: 5, items: ["Base.Gloves_Surgical"] },
        Pants: { items: ["Base.Trousers_Scrubs"] },
        Shoes: { items: ["Base.Shoes_TrainerTINT"] }
      }
    },
    lumberjack: {
      Female: {
        Hat: { chance: 10, items: ["Base.Hat_Beany"] },
        Shirt: { items: ["Base.Shirt_Denim", "Base.Shirt_Lumberjack"] },
        Tshirt: { items: ["Base.Tshirt_McCoys"] },
        Pants: { items: ["Base.Trousers_JeanBaggy"] }
      }
    },
    fitnessInstructor: {
      Female: {
        Hat: { chance: 10, items: ["Base.Hat_Sweatband"] },
        Tshirt: { items: ["Base.Tshirt_Sport"] },
        Hands: { chance: 20, items: ["Base.Gloves_FingerlessGloves"] },
        Pants: { items: ["Base.Shorts_LongSport", "Base.Shorts_ShortSport", "Base.Trousers_Sport"] },
        Shoes: { items: ["Base.Shoes_TrainerTINT"] }
      }
    },
    burgerflipper: {
      Female: {
        Hat: { chance: 10, items: ["Base.Hat_FastFood_Spiffo"] },
        Shirt: { items: [] },
        Tshirt: { items: ["Base.Tshirt_BusinessSpiffo"] },
        Shoes: { items: ["Base.Shoes_TrainerTINT"] },
        Pants: { items: ["Base.Trousers_Denim"] }
      }
    },
    electrician: {
      Female: {
        Mask: { chance: 5, items: ["Base.Hat_DustMask"] },
        Eyes: { chance: 10, items: ["Base.Glasses_SafetyGoggles"] },
        Shirt: { items: ["Base.Shirt_Denim", "Base.Shirt_Lumberjack"] },
        Pants: { items: ["Base.Trousers_Denim"] },
        TorsoExtra: { chance: 30, items: ["Base.Vest_HighViz"] }
      }
    },
    metalworker: {
      Female: {
        Mask: { chance: 5, items: ["Base.Hat_DustMask"] },
        Eyes: { chance: 10, items: ["Base.Glasses_SafetyGoggles"] },
        Shirt: { items: ["Base.Shirt_Denim", "Base.Shirt_Lumberjack"] },
        Pants: { items: ["Base.Trousers_Denim"] },
        TorsoExtra: { chance: 30, items: ["Base.Vest_HighViz"] }
      }
    },
    engineer: {
      Female: {
        Hat: { chance: 5, items: ["Base.Hat_DustMask"] },
        Neck: { chance: 20, items: ["Base.Tie_Full"] },
        Shirt: { items: ["Base.Shirt_FormalTINT"] },
        Pants: { items: ["Base.Trousers_SuitTEXTURE"] },
        TorsoExtra: { chance: 30, items: ["Base.Vest_HighViz"] }
      }
    },
    mechanics: {
      Female: {
        Hat: { chance: 10, items: ["Base.Hat_Bandana"] },
        Mask: { chance: 5, items: ["Base.Hat_DustMask"] },
        Eyes: { chance: 10, items: ["Base.Glasses_SafetyGoggles"] },
        Shirt: { items: ["Base.Shirt_Denim", "Base.Shirt_Lumberjack"] },
        Tshirt: { items: ["Base.Tshirt_Fossoil", "Base.Tshirt_Gas2Go", "Base.Tshirt_ThunderGas"] },
        Pants: { items: ["Base.Trousers_Denim"] }
      }
    },
    traits: {
      gardener: {
        Female: { Hat: { chance: 10, items: ["Base.Hat_SummerHat", "Base.Hat_SummerFlowerHat"] }, Shirt: { chance: 10, items: ["Base.Shirt_Denim"] } },
        Male: { Shirt: { chance: 10, items: ["Base.Shirt_Denim"] } }
      },
      fishing: {
        Female: { Hat: { chance: 10, items: ["Base.Hat_BucketHatFishing", "Base.Hat_BonnieHat"] }, TorsoExtraVest: { chance: 10, items: ["Base.Vest_Hunting_Khaki"] } }
      },
      hiker: {
        Female: { Hat: { chance: 10, items: ["Base.Hat_BonnieHat"] } }
      },
      hunter: {
        Female: {
          Hat: { chance: 10, items: ["Base.Hat_BaseballCapArmy", "Base.Hat_BaseballCap_HuntingCamo", "Base.Hat_BonnieHat_CamoGreen"] },
          Eyes: { chance: 10, items: ["Base.Glasses_Shooting"] },
          TorsoExtraVest: { chance: 10, items: ["Base.Vest_Hunting_Grey", "Base.Vest_Hunting_Orange", "Base.Vest_Hunting_Camo", "Base.Vest_Hunting_CamoGreen"] },
          Shirt: { chance: 10, items: ["Base.Shirt_CamoGreen", "Base.Tshirt_LongSleeve_HuntingCamo"] },
          Tshirt: { chance: 10, items: ["Base.Tshirt_CamoGreen", "Base.Tshirt_HuntingCamo"] },
          Pants: { chance: 10, items: ["Base.Shorts_CamoGreenLong"] }
        }
      },
      wildernessknowledge: {
        Female: {
          Hat: { chance: 10, items: ["Base.Hat_BaseballCapArmy", "Base.Hat_BaseballCap_HuntingCamo", "Base.Hat_BonnieHat_CamoGreen"] },
          TorsoExtraVest: { chance: 10, items: ["Base.Vest_Hunting_Grey", "Base.Vest_Hunting_Orange", "Base.Vest_Hunting_Camo", "Base.Vest_Hunting_CamoGreen"] }
        }
      },
      mechanics: {
        Female: { Hat: { chance: 10, items: ["Base.Hat_Bandana"] } }
      },
      outdoorsman: {
        Female: { Hat: { chance: 10, items: ["Base.Hat_BonnieHat"] } }
      },
      shortsighted: {
        Female: { Eyes: { chance: 100, items: ["Base.Glasses_Normal", "Base.Glasses_Normal_HornRimmed", "Base.Glasses_CatsEye"] } },
        Male: { Eyes: { chance: 100, items: ["Base.Glasses_Normal", "Base.Glasses_Normal_HornRimmed"] } }
      }
    }
  };

  const AGE_RANGE_OPTIONS = [
    { value: "random", label: "Aleatório" },
    { value: "0-12", label: "0 - 12 anos" },
    { value: "12-18", label: "12 - 18 anos" },
    { value: "18-25", label: "18 - 25 anos" },
    { value: "25-35", label: "25 - 35 anos" },
    { value: "35-50", label: "35 - 50 anos" },
    { value: "50-65", label: "50 - 65 anos" },
    { value: "65-90", label: "65 - 90 anos" }
  ];

  const AGE_RANGE_BOUNDS = {
    "0-12": [6, 12],
    "12-18": [12, 17],
    "18-25": [18, 25],
    "25-35": [25, 35],
    "35-50": [35, 50],
    "50-65": [50, 65],
    "65-90": [65, 85]
  };

  const POSE_OPTIONS = [
    { key: "idle", label: "Ocioso", patterns: ["bob_idle", "idle"] },
    { key: "walk", label: "Andando", patterns: ["bob_walk", "walk"] },
    { key: "run", label: "Correndo", patterns: ["bob_run", "run"] },
    { key: "combat", label: "Combate", patterns: ["bob_attack", "bob_aim", "attack", "combat"] }
  ];

  /* --------------------------------------------------------------------------
   * 2. Utilitários de Formatação, Cor e Segurança HTML
   * -------------------------------------------------------------------------- */

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function cleanPzRichText(str) {
    return String(str || "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<LINE>/gi, "\n")
      .replace(/<RGB:[^>]+>/gi, "")
      .trim();
  }

  function iconUrl(iconName) {
    const clean = String(iconName || "").trim();
    if (!clean || clean === "null" || clean === "undefined") {
      return FALLBACK_SVG_DATA;
    }
    return `/api/pz/icon/${encodeURIComponent(clean)}?fallback=1`;
  }

  const FALLBACK_SVG_DATA = "data:image/svg+xml;utf8," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="3" y="3" width="26" height="26" rx="6" fill="#1e293b" stroke="#475569" stroke-width="1.5"/><circle cx="16" cy="16" r="5" fill="#38bdf8" opacity="0.5"/></svg>'
  );

  function bindFallbackImgError(root) {
    if (!root) return;
    root.querySelectorAll("img[data-pz-icon]").forEach((img) => {
      if (img.dataset.errBound) return;
      img.dataset.errBound = "1";
      img.addEventListener("error", () => {
        if (img.dataset.fallbackApplied) return;
        img.dataset.fallbackApplied = "1";
        img.src = FALLBACK_SVG_DATA;
      });
    });
  }

  function rgbObjToCss(c) {
    if (!c) return "rgb(255, 255, 255)";
    if (typeof c === "string") return c;
    const r = Math.round(Math.max(0, Math.min(1, Number(c.r ?? 1))) * 255);
    const g = Math.round(Math.max(0, Math.min(1, Number(c.g ?? 1))) * 255);
    const b = Math.round(Math.max(0, Math.min(1, Number(c.b ?? 1))) * 255);
    return `rgb(${r}, ${g}, ${b})`;
  }

  function rgbToHsb(r, g, b) {
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    const s = max === 0 ? 0 : d / max;
    const v = max;
    if (d !== 0) {
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    return { h: Math.round(h * 360), s: Math.round(s * 100), b: Math.round(v * 100) };
  }

  function hsbToRgb(hDeg, sPct, bPct) {
    const h = ((Number(hDeg) % 360) + 360) % 360 / 60;
    const s = Math.max(0, Math.min(100, Number(sPct))) / 100;
    const v = Math.max(0, Math.min(100, Number(bPct))) / 100;
    const i = Math.floor(h);
    const f = h - i;
    const p = v * (1 - s);
    const q = v * (1 - f * s);
    const t = v * (1 - (1 - f) * s);
    const mod = i % 6;
    const r = [v, q, p, p, t, v][mod];
    const g = [t, v, v, q, p, p][mod];
    const b = [p, p, t, v, v, q][mod];
    return {
      r: Number(r.toFixed(3)),
      g: Number(g.toFixed(3)),
      b: Number(b.toFixed(3))
    };
  }

  function randInt(min, max) {
    return min + Math.floor(Math.random() * (max - min + 1));
  }

  function pickRandom(arr) {
    if (!Array.isArray(arr) || arr.length === 0) return null;
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function normKey(s) {
    return String(s || "").trim().toLowerCase();
  }

  function normId(s) {
    return String(s || "").replace(/^base:/i, "").trim().toLowerCase();
  }

  function formatVoiceLabel(id, provider) {
    const p = String(provider || "").toLowerCase();
    if (p === "neutts-mini") {
      const map = {
        beatriz: "beatriz (PT-BR Fem)", rafael: "rafael (PT-BR Masc)",
        amelia: "amelia (EN Fem)", oscar: "oscar (EN Masc)"
      };
      return map[id] || id;
    }
    if (p === "zonos3-mini") {
      const map = {
        Leonor: "Leonor (PT Fem)", Thiago: "Thiago (PT Masc)",
        Savannah: "Savannah (EN Fem)", Wyatt: "Wyatt (EN Masc)",
        Cillian: "Cillian (EN-IE Masc)", Imogen: "Imogen (EN-UK Fem)",
        Jett: "Jett (EN Masc)", Morgana: "Morgana (EN Fem)",
        Rupert: "Rupert (EN-UK Masc)", Sakura: "Sakura (EN Fem)",
        Thaddeus: "Thaddeus (EN Masc)", Willow: "Willow (EN Fem)",
        Rodrigo: "Rodrigo (ES Masc)", Ximena: "Ximena (ES Fem)",
        Gaspard: "Gaspard (FR Masc)", Liesel: "Liesel (DE Fem)",
        Wolfgang: "Wolfgang (DE Masc)", Ginevra: "Ginevra (IT Fem)",
        Lorenzo: "Lorenzo (IT Masc)", Minjun: "Minjun (KO Masc)",
        Seoyeon: "Seoyeon (KO Fem)", Haoran: "Haoran (ZH Masc)",
        Meilin: "Meilin (ZH Fem)", Ananya: "Ananya (HI Fem)",
        Arjun: "Arjun (HI Masc)", Chaitanya: "Chaitanya (TE Masc)",
        Sravya: "Sravya (TE Fem)"
      };
      if (map[id]) return map[id];
    }
    const prefixMap = {
      pf: "PT-BR Fem", pm: "PT-BR Masc", af: "EN-US Fem", am: "EN-US Masc",
      bf: "EN-UK Fem", bm: "EN-UK Masc", ef: "ES Fem", em: "ES Masc",
      ff: "FR Fem", jf: "JA Fem", jm: "JA Masc", zf: "ZH Fem", zm: "ZH Masc"
    };
    const pref = String(id).slice(0, 2);
    return prefixMap[pref] ? `${id} (${prefixMap[pref]})` : id;
  }

  /* --------------------------------------------------------------------------
   * 3. Estado Central & Normalizadores
   * -------------------------------------------------------------------------- */

  const state = {
    initialized: false,
    screen: 0, // 0=gallery, 1=identity, 2=profession, 3=appearance, 4=inventory, 5=spawn
    editingExisting: false,
    maxStepReached: 1,
    saving: false,

    characters: [],
    gallerySearch: "",
    thumbnailCache: new Map(),

    towns: [],
    totalResidences: 5843,

    voices: ["pf_dora", "pm_alex", "pm_santa"],
    voiceLanguages: ["pt-br"],
    voiceProvider: "kokoro",

    animationsCatalog: [],
    catalogLoaded: false,
    catalog: null, // mesclado (API + fallback)

    itemsLoaded: false,
    itemsLoading: false,
    items: [],
    itemsMap: new Map(),
    itemCategories: [],

    draft: null,

    // UI states específicos por tela
    step1City: "random",
    step1AgeRange: "random",
    step1Gender: "random",
    step1Profession: "random",
    step1Thinking: false,
    step1PromptPreview: "",
    step1Notice: null,
    galleryNotice: null,

    step2Search: "",
    step2SelectedAvailPos: null,
    step2SelectedAvailNeg: null,
    step2SelectedChosen: null,
    step2InspectItem: null,
    step2Notice: null,

    step3ShowAllSlots: false,
    step3ClothesTouched: false,
    step3PoseKey: "idle",
    step3Notice: null,
    viewportCtrl: null,
    viewportResizeObserver: null,

    step4InvSearch: "",
    step4InvView: "grid",
    step4CatSearch: "",
    step4CatCategory: "all",
    step4CatView: "grid",
    step4CatLimit: 120,
    step4WeightResult: null,
    step4Notice: null,

    step5Notice: null,
    map: {
      data: null,
      loading: false,
      cam: { x: 8500, y: 8000, scale: 0.055 },
      z: 0,
      zMeta: { minZ: -17, maxZ: 27, floorCounts: {} },
      roomsCache: {},
      cleanup: null,
      resizeObserver: null
    },

    relEnums: null,
    chatTargetId: null,
    chatSenderKey: "player",
    chatFilter: "all",
    chatTtsEnabled: false,
    chatDetailed: false,
    chatContactSearch: "",
    chatShowRelPanel: true,
    chatSending: false,
    chatError: null,
    groupChat: { history: [], facts: [], loaded: false },
    chatRelationships: {},
    chatInputByTarget: {},
    chatSttMsByTarget: {},
    chatPending: null,
    chatOpenMenuGroupIdx: null,
    chatEditing: null,
    chatPreserveScrollTop: null
  };

  let promptPreviewTimer = null;
  let serverWeightTimer = null;
  let activePopoverCleanup = null;
  let chatMenuDismissCleanup = null;
  let tooltipEl = null;

  /* --------------------------------------------------------------------------
   * 4. Normalização do Catálogo PZ (/api/pz/catalog + /api/pz/items)
   * -------------------------------------------------------------------------- */

  const PERK_REVERSE_MAP = (() => {
    const m = {};
    for (const [perk, def] of Object.entries(PERK_DEFINITIONS)) {
      m[normKey(perk)] = perk;
      if (def.modKey) m[normKey(def.modKey)] = perk;
      if (def.label) m[normKey(def.label)] = perk;
    }
    return m;
  })();

  function normalizeXpBoosts(raw) {
    const out = {};
    if (!raw) return out;
    if (typeof raw === "string") {
      for (const pair of raw.split(";")) {
        const [k, v] = pair.split("=");
        if (k && v !== undefined) {
          const clean = k.replace(/^base:/i, "").trim();
          const canon = PERK_REVERSE_MAP[normKey(clean)] || clean;
          out[canon] = Number(v) || 0;
        }
      }
      return out;
    }
    if (typeof raw === "object") {
      for (const [k, v] of Object.entries(raw)) {
        const clean = k.replace(/^base:/i, "").trim();
        const canon = PERK_REVERSE_MAP[normKey(clean)] || clean;
        out[canon] = Number(v) || 0;
      }
    }
    return out;
  }

  function normalizeTraitIdList(raw) {
    if (!raw) return [];
    const arr = Array.isArray(raw) ? raw : String(raw).split(";");
    return arr.map((s) => String(s || "").replace(/^base:/i, "").trim()).filter(Boolean);
  }

  function buildCatalogFromApi(rawApi) {
    const api = rawApi && typeof rawApi === "object" ? rawApi : {};

    // Professions
    const apiProfs = Array.isArray(api.professions) && api.professions.length > 0 ? api.professions : null;
    const profMap = new Map();
    for (const p of FALLBACK_PROFESSIONS) profMap.set(normId(p.id), { ...p });
    if (apiProfs) {
      for (const ap of apiProfs) {
        const rawId = String(ap.shortId || ap.id || ap.name || "").replace(/^base:/i, "").trim();
        if (!rawId) continue;
        const fb = profMap.get(normId(rawId)) || {};
        const rawXp = normalizeXpBoosts(ap.rawXpBoosts);
        const modXp = normalizeXpBoosts(ap.xpBoosts);
        const xpBoosts = Object.keys(rawXp).length ? rawXp : (Object.keys(modXp).length ? modXp : (fb.xpBoosts || {}));
        profMap.set(normId(rawId), {
          id: fb.id || rawId,
          cost: Number(ap.cost ?? fb.cost ?? 0),
          label: String(ap.label || ap.uiName || ap.name || fb.label || rawId),
          legacyValue: String(ap.legacyValue || fb.legacyValue || ap.label || ap.name || rawId),
          desc: String(ap.description ?? ap.desc ?? fb.desc ?? ""),
          iconName: String(ap.iconName ?? ap.icon ?? fb.iconName ?? ""),
          xpBoosts,
          grantedTraits: normalizeTraitIdList(ap.grantedTraits || ap.freeTraits).length ? normalizeTraitIdList(ap.grantedTraits || ap.freeTraits) : (fb.grantedTraits || []),
          grantedRecipes: Array.isArray(ap.grantedRecipes) ? ap.grantedRecipes : []
        });
      }
    }
    const professions = [...profMap.values()].sort((a, b) => {
      if (normId(a.id) === "unemployed") return -1;
      if (normId(b.id) === "unemployed") return 1;
      return a.label.localeCompare(b.label, "pt-BR");
    });

    // Traits
    const apiTraits = Array.isArray(api.traits) && api.traits.length > 0 ? api.traits : null;
    const traitMap = new Map();
    for (const t of FALLBACK_TRAITS) {
      traitMap.set(normId(t.id), {
        ...t,
        iconName: t.iconName || `trait_${t.id.replace(/\s+/g, "").toLowerCase()}`
      });
    }
    if (apiTraits) {
      for (const at of apiTraits) {
        const rawId = String(at.shortId || at.id || at.name || "").replace(/^base:/i, "").trim();
        if (!rawId) continue;
        const fb = traitMap.get(normId(rawId)) || {};
        const rawXp = normalizeXpBoosts(at.rawXpBoosts);
        const modXp = normalizeXpBoosts(at.xpBoosts);
        const xpBoosts = Object.keys(rawXp).length ? rawXp : (Object.keys(modXp).length ? modXp : (fb.xpBoosts || {}));
        const costVal = Number(at.cost ?? fb.cost ?? 0);
        const isFreeVal = at.isFree !== undefined
          ? Boolean(at.isFree)
          : Boolean(at.isProfessionTrait || (fb.isFree && costVal === 0));
        traitMap.set(normId(rawId), {
          id: fb.id || rawId,
          isFree: isFreeVal,
          cost: costVal,
          label: String(at.label || at.uiName || at.name || fb.label || rawId),
          desc: String(at.description ?? at.desc ?? fb.desc ?? ""),
          iconName: String(at.iconName ?? at.icon ?? fb.iconName ?? `trait_${rawId.replace(/\s+/g, "").toLowerCase()}`),
          xpBoosts,
          grantedTraits: normalizeTraitIdList(at.grantedTraits).length ? normalizeTraitIdList(at.grantedTraits) : (fb.grantedTraits || []),
          exclusions: normalizeTraitIdList(at.exclusions || at.mutuallyExclusiveTraits).length ? normalizeTraitIdList(at.exclusions || at.mutuallyExclusiveTraits) : (fb.exclusions || [])
        });
      }
    }
    // Garante simetria de exclusões mútuas
    for (const t of traitMap.values()) {
      for (const exId of t.exclusions) {
        const target = traitMap.get(normId(exId));
        if (target && !target.exclusions.some((x) => normId(x) === normId(t.id))) {
          target.exclusions.push(t.id);
        }
      }
    }
    const traits = [...traitMap.values()];

    // Hair & Beard styles
    const normalizeStyleList = (list, fbList) => {
      if (!Array.isArray(list) || list.length === 0) return fbList;
      return list
        .filter((s) => s && !s.noChoose)
        .map((s) => ({
          id: String(s.id ?? s.name ?? ""),
          label: String(s.label || s.name || s.id || "Careca"),
          model: s.model || "",
          texture: s.texture || ""
        }));
    };
    const apiHair = api.hairStyles || {};
    const hairStyles = {
      male: normalizeStyleList(apiHair.male || apiHair.Male, FALLBACK_HAIR_STYLES.male),
      female: normalizeStyleList(apiHair.female || apiHair.Female, FALLBACK_HAIR_STYLES.female)
    };
    const beardStyles = normalizeStyleList(api.beardStyles, FALLBACK_BEARD_STYLES).map((b) => ({ ...b }));
    if (!beardStyles.some((b) => b.id === "")) {
      beardStyles.unshift({ id: "", label: "Nenhuma", model: "", texture: "" });
    }

    const skinColors = Array.isArray(api.skinColors) && api.skinColors.length >= 5
      ? api.skinColors.map((sc, idx) => ({ ...sc, label: sc.label || PZ_SKIN_COLORS[idx]?.label || `Tom ${idx + 1}` }))
      : PZ_SKIN_COLORS;
    const hairColors = Array.isArray(api.hairColors) && api.hairColors.length >= 10 ? api.hairColors : PZ_HAIR_COLORS;
    const voiceStyles = Array.isArray(api.voiceStyles)
      ? api.voiceStyles.map((vs) => typeof vs === "string"
        ? { id: vs, label: vs, gender: "" }
        : { ...vs, id: String(vs.id || vs.name || ""), label: String(vs.label || vs.name || vs.id || ""), gender: String(vs.gender || "").toLowerCase() })
      : [];

    return {
      ...api,
      professions,
      profMap,
      traits,
      traitMap,
      hairStyles,
      beardStyles,
      voiceStyles,
      skinColors,
      hairColors,
      clothingDefinitions: api.clothingDefinitions || api.clothingSelection || FALLBACK_CLOTHING_DEFS,
      traitClothingDefinitions: api.traitClothingDefinitions || api.traitClothingSelection || api.clothingDefinitions?.traits || FALLBACK_CLOTHING_DEFS.traits,
      clothingItems: api.clothingItems || api.clothingItemsMap || {},
      perks: api.perks || PERK_DEFINITIONS
    };
  }

  function normalizeItemRecord(raw, keyHint) {
    if (!raw || typeof raw !== "object") return null;
    const rawStats = raw.stats && typeof raw.stats === "object" ? raw.stats : {};
    const merged = { ...rawStats, ...raw };
    const fullType = String(merged.fullType || merged.id || keyHint || "").trim();
    if (!fullType) return null;
    const rawType = String(merged.itemType || merged.rawItemType || merged.type || "normal").replace(/^base:/i, "").toLowerCase();
    const iconsRaw = merged.iconsForTexture || merged.IconsForTexture || "";
    const firstTexIcon = Array.isArray(iconsRaw)
      ? iconsRaw[0]
      : String(iconsRaw || "").split(";").map((x) => x.trim()).filter(Boolean)[0];
    const iconStr = String(merged.icon ?? merged.iconName ?? merged.Icon ?? firstTexIcon ?? "").trim();
    const icon = iconStr || null;
    const bodyLocation = String(merged.bodyLocation || merged.BodyLocation || "").replace(/^base:/i, "").trim();
    const canBeEquipped = String(merged.canBeEquipped || merged.CanBeEquipped || "").replace(/^base:/i, "").trim();
    const category = String(merged.displayCategoryLabel || merged.categoryPtbr || merged.displayCategoryPtbr || merged.category || merged.displayCategory || merged.DisplayCategory || "Geral").trim();

    let normType = rawType;
    if (normType === "weaponpart") normType = "weapon";
    else if (normType === "alarmclockclothing") normType = "clothing";
    else if (normType === "alarmclock") normType = "radio";
    else if (normType === "map") normType = "literature";
    else if (!["weapon", "clothing", "container", "food", "literature", "drainable", "radio", "moveable"].includes(normType)) {
      if (category.toLowerCase().includes("eletr") || category.toLowerCase().includes("comunica")) normType = "radio";
      else normType = "normal";
    }

    const textureChoices = Array.isArray(merged.textureChoices) ? merged.textureChoices : (Array.isArray(merged.baseTextures) ? merged.baseTextures : []);

    return {
      ...merged,
      fullType,
      name: String(merged.ptbrName || merged.displayName || merged.name || fullType.split(".").pop()),
      icon,
      category,
      itemType: rawType,
      filterType: normType,
      weight: Number(merged.weight ?? merged.Weight ?? 0) || 0,
      bodyLocation: bodyLocation || canBeEquipped,
      canBeEquipped: canBeEquipped || bodyLocation,
      clothingItem: merged.clothingItem || null,
      capacity: Number(merged.capacity ?? merged.Capacity ?? 0) || 0,
      weightReduction: Number(merged.weightReduction ?? merged.WeightReduction ?? 0) || 0,
      allowRandomTint: Boolean(merged.allowRandomTint ?? merged.canBeDyed),
      textureChoices,
      baseTextures: Array.isArray(merged.baseTextures) ? merged.baseTextures : textureChoices,
      conditionMax: Number(merged.conditionMax ?? merged.ConditionMax ?? 0) || 0,
      tooltip: cleanPzRichText(merged.tooltipPtbr || merged.tooltip || merged.description || "")
    };
  }

  function normalizeItemsResponse(data) {
    const list = [];
    const seen = new Set();
    let rawArr = [];
    if (Array.isArray(data)) rawArr = data;
    else if (Array.isArray(data?.items)) rawArr = data.items;
    else if (Array.isArray(data?.data)) rawArr = data.data;
    else if (data?.itemsByFullType && typeof data.itemsByFullType === "object") {
      rawArr = Object.entries(data.itemsByFullType).map(([k, v]) => ({ fullType: k, ...v }));
    } else if (data?.items && typeof data.items === "object") {
      rawArr = Object.entries(data.items).map(([k, v]) => ({ fullType: k, ...v }));
    }

    for (const raw of rawArr) {
      const norm = normalizeItemRecord(raw);
      if (!norm || seen.has(norm.fullType)) continue;
      if (raw.hidden === true) continue;
      seen.add(norm.fullType);
      list.push(norm);
    }
    list.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    const cats = [...new Set(list.map((i) => i.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    return { items: list, categories: cats };
  }

  /* --------------------------------------------------------------------------
   * 5. Cliente HTTP
   * -------------------------------------------------------------------------- */

  const ApiClient = {
    async getJson(url, fallback = null) {
      try {
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) return fallback;
        return await res.json();
      } catch {
        return fallback;
      }
    },
    async postJson(url, body) {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body || {})
      });
      let data = null;
      try { data = await res.json(); } catch {}
      if (!res.ok) {
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      return data;
    }
  };

  async function ensureCatalogLoaded() {
    if (state.catalog) return state.catalog;
    let raw = await ApiClient.getJson("/api/pz/character-catalog", null);
    if (!raw) raw = await ApiClient.getJson("/api/pz/catalog", null);
    state.catalog = buildCatalogFromApi(raw?.catalog || raw);
    state.catalogLoaded = true;
    return state.catalog;
  }

  async function ensureItemsLoaded() {
    if (state.itemsLoaded || state.itemsLoading) return;
    state.itemsLoading = true;
    const raw = await ApiClient.getJson("/api/pz/items", null);
    state.itemsLoading = false;
    if (raw) {
      const { items, categories } = normalizeItemsResponse(raw);
      state.items = items;
      state.itemCategories = categories;
      state.itemsMap = new Map(items.map((it) => [it.fullType, it]));
      state.itemsLoaded = true;
      if (state.draft) enrichDraftInventory(state.draft);
      if (state.screen === 3) {
        renderCurrentScreen();
      } else if (state.screen === 4) {
        const root = document.getElementById(ROOT_ID)?.querySelector(".ns-root");
        if (root) {
          const catSel = root.querySelector("#nsCatCategory");
          if (catSel) {
            catSel.innerHTML = `<option value="all" ${state.step4CatCategory === "all" ? "selected" : ""}>Todas as categorias</option>` +
              state.itemCategories.map((c) => `<option value="${esc(c)}" ${state.step4CatCategory === c ? "selected" : ""}>${esc(c)}</option>`).join("");
          }
          renderInventoryListPane(root);
          renderCatalogListPane(root);
          triggerWeightRecalc();
        }
      }
    }
  }

  async function ensureSupportingData() {
    await ensureCatalogLoaded();
    const [charsRes, townsRes, voicesRes, animRes, enumsRes] = await Promise.all([
      ApiClient.getJson("/api/characters", { ok: false, characters: [] }),
      ApiClient.getJson("/api/map/towns", null),
      ApiClient.getJson("/api/voices", null),
      ApiClient.getJson("/api/animation-viewer/catalog", null),
      ApiClient.getJson("/api/relationships/enums", null)
    ]);

    if (charsRes && Array.isArray(charsRes.characters)) {
      state.characters = charsRes.characters;
    }
    if (townsRes?.ok && Array.isArray(townsRes.towns)) {
      state.towns = townsRes.towns;
      state.totalResidences = Number(townsRes.totalResidences) || state.totalResidences;
    }
    if (voicesRes?.ok && Array.isArray(voicesRes.voices)) {
      state.voices = voicesRes.voices.map(String);
      state.voiceLanguages = Array.isArray(voicesRes.languages) && voicesRes.languages.length ? voicesRes.languages : ["pt-br"];
      state.voiceProvider = voicesRes.activeProvider || "kokoro";
    }
    if (animRes?.ok && Array.isArray(animRes.animations)) {
      state.animationsCatalog = animRes.animations;
    }
    if (enumsRes?.ok) {
      state.relEnums = enumsRes;
    }
    // Pré-carrega catálogo completo de itens em segundo plano
    ensureItemsLoaded();
  }

  /* --------------------------------------------------------------------------
   * 6. Lógica de Negócio: Profissões, Traços, Habilidades, Vestuário & Peso
   * -------------------------------------------------------------------------- */

  function findProfessionByIdOrLabel(idOrLabel) {
    const cat = state.catalog || buildCatalogFromApi(null);
    const key = normId(idOrLabel);
    if (!key) return cat.profMap.get("unemployed");
    if (cat.profMap.has(key)) return cat.profMap.get(key);
    for (const p of cat.professions) {
      if (normKey(p.label) === normKey(idOrLabel) || normKey(p.legacyValue) === normKey(idOrLabel)) return p;
    }
    return cat.profMap.get("unemployed");
  }

  function findTrait(id) {
    const cat = state.catalog || buildCatalogFromApi(null);
    return cat.traitMap.get(normId(id)) || null;
  }

  function computeEffectiveTraitsState(professionId, chosenTraitIds) {
    const prof = findProfessionByIdOrLabel(professionId);
    const freeIds = new Set((prof?.grantedTraits || []).map(normId));

    // Traços gratuitos concedidos por traços escolhidos (ex.: weightgain -> overweight)
    const validChosen = [];
    const seenChosen = new Set();
    for (const tid of (chosenTraitIds || [])) {
      const t = findTrait(tid);
      if (!t || t.isFree) continue;
      const k = normId(t.id);
      if (seenChosen.has(k) || freeIds.has(k)) continue;
      // Verifica exclusão mútua contra traços grátis da profissão e já aceitos
      const conflictsFree = [...freeIds].some((fid) => {
        const ft = findTrait(fid);
        return ft && ft.exclusions.some((ex) => normId(ex) === k);
      });
      const conflictsChosen = validChosen.some((cid) => {
        const ct = findTrait(cid);
        return ct && (ct.exclusions.some((ex) => normId(ex) === k) || t.exclusions.some((ex) => normId(ex) === normId(ct.id)));
      });
      if (conflictsFree || conflictsChosen) continue;
      seenChosen.add(k);
      validChosen.push(t.id);
      for (const gt of (t.grantedTraits || [])) {
        freeIds.add(normId(gt));
      }
    }

    const freeTraits = [...freeIds]
      .map((fk) => findTrait(fk)?.id)
      .filter(Boolean);

    const allExcluded = new Set();
    const registerExcl = (t) => {
      if (!t) return;
      allExcluded.add(normId(t.id));
      for (const ex of (t.exclusions || [])) allExcluded.add(normId(ex));
    };
    freeTraits.forEach((id) => registerExcl(findTrait(id)));
    validChosen.forEach((id) => registerExcl(findTrait(id)));

    // Pontos disponíveis = prof.cost - sum(chosen.cost)
    let points = Number(prof?.cost) || 0;
    for (const cid of validChosen) {
      const t = findTrait(cid);
      if (t) points -= Number(t.cost) || 0;
    }

    return { prof, chosenTraits: validChosen, freeTraits, excludedSet: allExcluded, points };
  }

  function computeSkillsAndBoosts(professionId, chosenTraits, freeTraits) {
    const prof = findProfessionByIdOrLabel(professionId);
    const perkLevels = { Fitness: 5, Strength: 5 };

    const addBoosts = (boostMap) => {
      if (!boostMap) return;
      for (const [perk, delta] of Object.entries(boostMap)) {
        const cleanPerk = perk.replace(/^base:/i, "").trim();
        perkLevels[cleanPerk] = (perkLevels[cleanPerk] || 0) + (Number(delta) || 0);
      }
    };

    addBoosts(prof?.xpBoosts);
    for (const tid of [...(chosenTraits || []), ...(freeTraits || [])]) {
      const t = findTrait(tid);
      if (t) addBoosts(t.xpBoosts);
    }

    // Clamp os níveis iniciais e inclui todas as habilidades, mesmo sem XPBoost.
    const majorSkills = [];
    const modSkills = { ...DEFAULT_MOD_SKILLS };
    const activeTraitIds = [...(chosenTraits || []), ...(freeTraits || [])];

    const allPerks = [...Object.keys(PERK_DEFINITIONS)];
    for (const perk of Object.keys(perkLevels)) {
      if (!allPerks.includes(perk)) allPerks.push(perk);
    }

    for (const perk of allPerks) {
      const rawLvl = perkLevels[perk] || 0;
      const level = Math.max(0, Math.min(10, Math.round(rawLvl)));
      const perkDef = PERK_DEFINITIONS[perk] || { label: perk, modKey: perk };
      if (perkDef.modKey && Object.prototype.hasOwnProperty.call(modSkills, perkDef.modKey)) {
        modSkills[perkDef.modKey] = level;
      }
      const xpMultiplier = window.PzXpMultipliers.getBuildXpMultiplier({
        perkId: perk,
        boostLevel: level,
        traitIds: activeTraitIds
      });
      const xpRate = window.PzXpMultipliers.getBuildXpRate({
        perkId: perk,
        boostLevel: level,
        traitIds: activeTraitIds
      });
      majorSkills.push({
        perk,
        label: perkDef.label,
        level,
        xpMultiplier,
        xpMultiplierLabel: window.PzXpMultipliers.formatXpMultiplier(xpMultiplier),
        xpMultiplierTitle: `AddXP da Build 42: ×${xpRate.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} de XP. Na escala 0,25× = ×1,00, isso equivale a ${window.PzXpMultipliers.formatXpMultiplier(xpMultiplier)}. Inclui XPBoost e traços que alteram ganho de XP. Não inclui sandbox nem multiplicadores temporários.`
      });
    }

    majorSkills.sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
    return { majorSkills, modSkills, perkLevels };
  }

  function getItemMeta(fullType) {
    if (!fullType) return null;
    const rawStr = String(fullType).trim();
    const withBase = rawStr.includes(".") ? rawStr : `Base.${rawStr}`;
    const shortName = rawStr.includes(".") ? rawStr.split(".").pop() : rawStr;
    const itemMeta = state.itemsMap.get(rawStr) || state.itemsMap.get(withBase) || null;
    const clothItems = state.catalog?.clothingItems || {};
    const clothKey = itemMeta?.clothingItem || shortName;
    const clothMeta = clothItems[clothKey] || clothItems[shortName] || clothItems[rawStr] || clothItems[withBase] || null;
    if (itemMeta && clothMeta) {
      const textureChoices = Array.isArray(clothMeta.textureChoices) && clothMeta.textureChoices.length
        ? clothMeta.textureChoices
        : (itemMeta.textureChoices || []);
      const baseTextures = Array.isArray(clothMeta.baseTextures) && clothMeta.baseTextures.length
        ? clothMeta.baseTextures
        : (itemMeta.baseTextures || []);
      return {
        ...clothMeta,
        ...itemMeta,
        clothingItem: itemMeta.clothingItem || clothMeta.id || clothKey,
        allowRandomTint: Boolean(clothMeta.allowRandomTint ?? itemMeta.allowRandomTint ?? itemMeta.canBeDyed),
        textureChoices,
        baseTextures
      };
    }
    if (itemMeta) return itemMeta;
    if (clothMeta) return normalizeItemRecord({ ...clothMeta, clothingItem: clothMeta.id || clothKey }, withBase);
    return null;
  }

  function getClothingSlotItemsAndDefs(gender, professionId, chosenTraits, freeTraits, showAllSlots) {
    const cat = state.catalog || buildCatalogFromApi(null);
    const defs = cat.clothingDefinitions || FALLBACK_CLOTHING_DEFS;
    const gKey = gender === "female" ? "Female" : "Male";
    const mergedSlots = new Map(); // slot -> { items: Set, hasExplicitRule: bool }

    const applyDefMap = (sourceDef, replace) => {
      if (!sourceDef || typeof sourceDef !== "object") return;
      const gBlock = sourceDef[gKey] || (gKey === "Male" ? sourceDef.Female : null);
      if (!gBlock || typeof gBlock !== "object") return;
      for (const [slotName, slotCfg] of Object.entries(gBlock)) {
        const list = Array.isArray(slotCfg?.items) ? slotCfg.items : (Array.isArray(slotCfg) ? slotCfg : []);
        if (replace || !mergedSlots.has(slotName)) {
          mergedSlots.set(slotName, new Set(list));
        } else {
          const set = mergedSlots.get(slotName);
          list.forEach((ft) => set.add(ft));
        }
      }
    };

    const defSource = defs.default ? defs : (defs.professions || defs);
    applyDefMap(defSource.default, true);

    // Profissão
    const profKey = Object.keys(defSource).find((k) => normId(k) === normId(professionId));
    if (profKey) applyDefMap(defSource[profKey], false);

    // Traços (B42 TraitClothingSelectionDefinitions)
    const traitDefs = cat.traitClothingDefinitions || defs.traits || FALLBACK_CLOTHING_DEFS.traits || {};
    for (const tid of [...(chosenTraits || []), ...(freeTraits || [])]) {
      const tKey = Object.keys(traitDefs).find((k) => normId(k) === normId(tid));
      if (tKey) applyDefMap(traitDefs[tKey], false);
    }

    // Se mostrar mais slots estiver ativo (ou se algum slot extra já tiver item equipado)
    const equippedMap = state.draft?.visual?.clothing || {};
    const targetSlots = new Set([...mergedSlots.keys()]);
    for (const eqSlot of Object.keys(equippedMap)) {
      if (equippedMap[eqSlot]?.fullType) targetSlots.add(eqSlot);
    }
    if (showAllSlots) {
      EXTRA_SLOTS.forEach((s) => targetSlots.add(s));
    }

    // Indexa itens do catálogo para enriquecer slots extras
    const itemsBySlot = new Map();
    if (showAllSlots && state.itemsLoaded) {
      for (const it of state.items) {
        if (it.filterType !== "clothing" && it.filterType !== "container") continue;
        const loc = it.bodyLocation || it.canBeEquipped;
        if (!loc) continue;
        const lKey = normKey(loc);
        if (!itemsBySlot.has(lKey)) itemsBySlot.set(lKey, []);
        itemsBySlot.get(lKey).push(it.fullType);
      }
    }

    const orderedSlots = [...targetSlots].sort((a, b) => {
      const ia = DEFAULT_SLOT_ORDER.indexOf(a);
      const ib = DEFAULT_SLOT_ORDER.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return (SLOT_LABELS_PT[a] || a).localeCompare(SLOT_LABELS_PT[b] || b, "pt-BR");
    });

    return orderedSlots.map((slot) => {
      const defItems = mergedSlots.get(slot) ? [...mergedSlots.get(slot)] : [];
      const extraItems = showAllSlots ? (itemsBySlot.get(normKey(slot)) || []) : [];
      const combined = [...new Set([...defItems, ...extraItems])];
      if (equippedMap[slot]?.fullType && !combined.includes(equippedMap[slot].fullType)) {
        combined.unshift(equippedMap[slot].fullType);
      }
      const options = combined.map((ft) => {
        const meta = getItemMeta(ft);
        return {
          fullType: ft,
          label: meta?.name || ft.split(".").pop(),
          meta
        };
      }).sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
      return {
        slot,
        label: SLOT_LABELS_PT[slot] || slot,
        options
      };
    });
  }

  function applySlotMutualExclusions(clothingMap, chosenSlot) {
    const conflicts = SLOT_EXCLUSIONS[chosenSlot] || [];
    for (const cSlot of conflicts) {
      if (clothingMap[cSlot]) {
        delete clothingMap[cSlot];
      }
    }
  }

  function buildRandomOutfitForDraft(draft) {
    const cat = state.catalog || buildCatalogFromApi(null);
    const defs = cat.clothingDefinitions || FALLBACK_CLOTHING_DEFS;
    const gKey = draft.gender === "female" ? "Female" : "Male";
    const defSource = defs.default ? defs : (defs.professions || defs);
    const traitDefs = cat.traitClothingDefinitions || defs.traits || FALLBACK_CLOTHING_DEFS.traits || {};

    const nextClothing = {};
    const applyDefs = (block) => {
      if (!block) return;
      const gBlock = block[gKey] || (gKey === "Male" ? block.Female : null);
      if (!gBlock) return;
      for (const [slot, cfg] of Object.entries(gBlock)) {
        const items = Array.isArray(cfg?.items) ? cfg.items : (Array.isArray(cfg) ? cfg : []);
        const chance = cfg?.chance;
        if (chance !== undefined && Math.random() * 100 >= chance) {
          continue;
        }
        const pick = pickRandom(items);
        if (pick) {
          const meta = getItemMeta(pick);
          const randomTint = meta?.allowRandomTint
            ? {
                r: Number((0.2 + Math.random() * 0.75).toFixed(2)),
                g: Number((0.2 + Math.random() * 0.75).toFixed(2)),
                b: Number((0.2 + Math.random() * 0.75).toFixed(2))
              }
            : null;
          const texLen = meta?.textureChoices?.length || meta?.baseTextures?.length || 0;
          nextClothing[slot] = {
            fullType: pick,
            tint: randomTint,
            textureChoice: texLen > 1 ? randInt(0, texLen - 1) : null
          };
          applySlotMutualExclusions(nextClothing, slot);
        } else if (items.length === 0) {
          delete nextClothing[slot];
        }
      }
    };

    applyDefs(defSource.default);
    const profKey = Object.keys(defSource).find((k) => normId(k) === normId(draft.professionId));
    if (profKey) applyDefs(defSource[profKey]);
    for (const tid of [...(draft.traits || []), ...(draft.freeTraits || [])]) {
      const tKey = Object.keys(traitDefs).find((k) => normId(k) === normId(tid));
      if (tKey) applyDefs(traitDefs[tKey]);
    }
    for (const [slot, cfg] of Object.entries(nextClothing)) {
      if (cfg) cfg.slot = slot;
    }
    return nextClothing;
  }

  /**
   * Fórmula exata de peso e capacidade do Mod (LivingNpcInventory.lua):
   * - baseCarry = Math.max(6, 8 + (skills["Forca"] ?? 5))
   * - melhor mochila no inventário: cap + (baseCarry - cap * (1 - red/100))
   * - roupas/bolsas vestidas/equipadas contam 0.3× o peso; demais 1.0×
   */
  function calculateLocalWeight(draft) {
    const skills = draft?.skills || {};
    const strength = Number(skills["Forca"] ?? skills["Strength"] ?? 5);
    const baseCarry = Math.max(6, 8 + (Number.isFinite(strength) ? strength : 5));

    let bestTotal = baseCarry;
    let bestBagName = null;
    let bestBagCapacity = 0;
    let bestBagReduction = 0;
    let totalWeight = 0;
    let totalCount = 0;

    const inv = Array.isArray(draft?.startingInventory) ? draft.startingInventory : [];
    for (const entry of inv) {
      if (!entry || !entry.fullType) continue;
      const meta = getItemMeta(entry.fullType);
      const qty = Math.max(1, Math.round(Number(entry.quantity) || 1));
      const unitWeight = Number(entry.weight ?? meta?.weight ?? 0) || 0;
      const mult = entry.equipped ? 0.3 : 1.0;
      totalWeight += unitWeight * qty * mult;
      totalCount += qty;

      const cap = Number(entry.capacity ?? meta?.capacity ?? 0) || 0;
      const red = Number(entry.weightReduction ?? meta?.weightReduction ?? 0) || 0;
      if (cap > 0) {
        const clampedRed = Math.max(0, Math.min(99, red));
        const bagEffectiveWeight = cap * (1.0 - clampedRed / 100.0);
        const totalCarry = cap + (baseCarry - bagEffectiveWeight);
        if (totalCarry > bestTotal) {
          bestTotal = totalCarry;
          bestBagName = entry.name || meta?.name || entry.fullType;
          bestBagCapacity = cap;
          bestBagReduction = clampedRed;
        }
      }
    }

    const maxCarry = Math.floor(bestTotal * 10 + 0.5) / 10;
    const overloadCarry = Math.floor(bestTotal * 1.5 * 10 + 0.5) / 10;
    const carriedWeight = Math.floor(totalWeight * 10 + 0.5) / 10;
    return {
      baseCarry,
      maxCarry,
      overloadCarry,
      carriedWeight,
      totalCount,
      bestBagName,
      bestBagCapacity,
      bestBagReduction,
      overloaded: carriedWeight > maxCarry + 0.05
    };
  }

  function syncClothingToInventory(draft) {
    const existing = Array.isArray(draft.startingInventory) ? draft.startingInventory : [];
    // Mantém itens não-vestidos ou adicionados manualmente fora do slot de aparência
    const preserved = existing.filter((entry) => !entry.fromAppearanceSlot);
    const clothingEntries = [];
    const clothingMap = draft.visual?.clothing || {};

    for (const [slot, cfg] of Object.entries(clothingMap)) {
      if (!cfg || !cfg.fullType) continue;
      const meta = getItemMeta(cfg.fullType);
      clothingEntries.push({
        fullType: cfg.fullType,
        name: meta?.name || cfg.fullType.split(".").pop(),
        icon: meta?.icon || null,
        weight: Number(meta?.weight ?? 0.5),
        capacity: Number(meta?.capacity ?? 0),
        weightReduction: Number(meta?.weightReduction ?? 0),
        conditionMax: Number(meta?.conditionMax ?? 10) || 10,
        condition: Number(meta?.conditionMax ?? 10) || 10,
        quantity: 1,
        equipped: true,
        slot,
        fromAppearanceSlot: slot,
        tint: cfg.tint ? { ...cfg.tint } : null,
        textureChoice: cfg.textureChoice ?? 0,
        baseTexture: cfg.baseTexture ?? null,
        itemType: meta?.itemType || "clothing"
      });
    }
    draft.startingInventory = [...clothingEntries, ...preserved];
  }

  function enrichDraftInventory(draft) {
    if (!draft || !Array.isArray(draft.startingInventory)) return;
    const clothingMap = draft.visual?.clothing || {};
    draft.startingInventory = draft.startingInventory.map((entry) => {
      if (!entry || !entry.fullType) return entry;
      const meta = getItemMeta(entry.fullType);
      const inferredFromSlot = entry.fromAppearanceSlot
        || (entry.equipped && entry.slot && clothingMap[entry.slot]?.fullType === entry.fullType ? entry.slot : null);
      const condMax = Number(entry.conditionMax ?? meta?.conditionMax ?? 0) || null;
      return {
        ...entry,
        name: entry.name || meta?.name || entry.fullType.split(".").pop(),
        icon: entry.icon || meta?.icon || null,
        weight: entry.weight !== undefined ? Number(entry.weight) : Number(meta?.weight ?? 0),
        capacity: entry.capacity !== undefined ? Number(entry.capacity) : Number(meta?.capacity ?? 0),
        weightReduction: entry.weightReduction !== undefined ? Number(entry.weightReduction) : Number(meta?.weightReduction ?? 0),
        conditionMax: condMax,
        condition: entry.condition ?? condMax,
        itemType: entry.itemType || meta?.itemType || "normal",
        slot: entry.slot || meta?.bodyLocation || meta?.canBeEquipped || null,
        fromAppearanceSlot: inferredFromSlot
      };
    });
  }

  function buildVisualFor3D(source) {
    const gender = String(source?.gender || "").toLowerCase().startsWith("f") ? "female" : "male";
    const vis = source?.visual && typeof source.visual === "object" ? source.visual : {};
    const rawCloth = vis.clothing !== undefined ? vis.clothing : source?.clothing;
    const clothArr = [];
    const entries = Array.isArray(rawCloth)
      ? rawCloth.map((c) => [c?.slot || c?.bodyLocation || "", c])
      : (rawCloth && typeof rawCloth === "object" ? Object.entries(rawCloth) : []);
    for (const [slotKey, cfg] of entries) {
      if (!cfg || !cfg.fullType) continue;
      const meta = getItemMeta(cfg.fullType);
      const shortName = cfg.fullType.includes(".") ? cfg.fullType.split(".").pop() : cfg.fullType;
      clothArr.push({
        fullType: cfg.fullType,
        slot: cfg.slot || slotKey || meta?.bodyLocation || "",
        bodyLocation: cfg.bodyLocation || cfg.slot || slotKey || meta?.bodyLocation || "",
        clothingItem: cfg.clothingItem || meta?.clothingItem || shortName,
        tint: cfg.tint ? { ...cfg.tint } : null,
        textureChoice: cfg.textureChoice ?? 0,
        baseTexture: cfg.baseTexture ?? null
      });
    }
    const hairColor = vis.hairColor ? { ...vis.hairColor } : { ...PZ_HAIR_COLORS[11] };
    const rawSkinIdx = vis.skinIndex !== undefined ? vis.skinIndex : vis.skinColorIndex;
    return {
      skinIndex: Number.isFinite(Number(rawSkinIdx)) ? Math.max(0, Math.min(4, Number(rawSkinIdx))) : 0,
      chestHair: gender === "male" ? Boolean(vis.chestHair) : false,
      hairModel: vis.hairModel !== undefined ? String(vis.hairModel) : (gender === "female" ? "Long2" : "Short"),
      hairColor,
      hairStubble: Boolean(vis.hairStubble),
      beardModel: gender === "male" ? String(vis.beardModel || "") : "",
      beardColor: gender === "male" ? (vis.beardColor ? { ...vis.beardColor } : hairColor) : null,
      beardStubble: gender === "male" ? Boolean(vis.beardStubble) : false,
      pzVoice: String(vis.pzVoice || vis.voiceStyle || ""),
      clothing: clothArr
    };
  }

  /* --------------------------------------------------------------------------
   * 7. Criação & Hidratação de Draft / Payload
   * -------------------------------------------------------------------------- */

  function createEmptyDraft() {
    const profState = computeEffectiveTraitsState("unemployed", []);
    const { modSkills } = computeSkillsAndBoosts("unemployed", [], profState.freeTraits);
    return {
      id: null,
      uuid: null,
      fullname: "",
      nickname: "",
      age: null,
      gender: "male",
      profession: "Profissão Personalizada",
      professionId: "unemployed",
      traits: [],
      freeTraits: profState.freeTraits,
      skills: modSkills,
      personality: { trait: "Sobrevivente pragmático", backstory: "" },
      psychology: { values: "Valoriza lealdade e sobrevivência." },
      spawnLocation: null,
      relationships: [],
      kokoroVoice: "pm_alex",
      pitchFactor: 1.0,
      speed: 1.0,
      lang: "pt-br",
      greeting: "",
      trust: 0.5,
      friendship: 0.5,
      romance: 0,
      visual: {
        skinIndex: 0,
        skinColor: { ...PZ_SKIN_COLORS[0] },
        chestHair: false,
        hairModel: "Short",
        hairColor: { ...PZ_HAIR_COLORS[11] },
        hairStubble: false,
        beardModel: "",
        beardColor: { ...PZ_HAIR_COLORS[11] },
        beardStubble: false,
        pzVoice: "",
        pzVoicePitch: 1.0,
        clothing: {}
      },
      startingInventory: []
    };
  }

  function hydrateDraftFromNpc(npc) {
    const base = createEmptyDraft();
    const prof = findProfessionByIdOrLabel(npc.professionId || npc.profession);
    const profId = prof?.id || "unemployed";
    const rawTraits = Array.isArray(npc.traits) ? npc.traits : [];
    const eff = computeEffectiveTraitsState(profId, rawTraits);
    const { modSkills } = computeSkillsAndBoosts(profId, eff.chosenTraits, eff.freeTraits);

    // Mescla skills já salvas se houver
    const mergedSkills = { ...modSkills };
    if (npc.skills && typeof npc.skills === "object") {
      for (const [k, v] of Object.entries(npc.skills)) {
        if (Object.prototype.hasOwnProperty.call(mergedSkills, k) && Number.isFinite(Number(v))) {
          mergedSkills[k] = Math.max(0, Math.min(10, Math.round(Number(v))));
        }
      }
    }

    const gender = String(npc.gender || "").toLowerCase().startsWith("f") ? "female" : "male";
    const age = Math.max(5, Math.min(90, Math.round(Number(npc.age) || 30)));
    const vis = npc.visual && typeof npc.visual === "object" ? npc.visual : {};
    const rawSkinIdx = vis.skinIndex !== undefined ? vis.skinIndex : vis.skinColorIndex;
    const skinIdx = Number.isFinite(Number(rawSkinIdx))
      ? Math.max(0, Math.min(PZ_SKIN_COLORS.length - 1, Number(rawSkinIdx)))
      : 0;

    const rawClothing = vis.clothing !== undefined ? vis.clothing : npc.clothing;
    const clothing = {};
    if (Array.isArray(rawClothing)) {
      rawClothing.forEach((entry, idx) => {
        if (!entry || !entry.fullType) return;
        const meta = getItemMeta(entry.fullType);
        const slot = String(entry.slot || entry.bodyLocation || meta?.bodyLocation || meta?.canBeEquipped || `Clothing${idx}`).trim();
        clothing[slot] = {
          fullType: entry.fullType,
          slot,
          tint: entry.tint ? { ...entry.tint } : null,
          textureChoice: entry.textureChoice ?? 0,
          baseTexture: entry.baseTexture ?? null
        };
      });
    } else if (rawClothing && typeof rawClothing === "object") {
      for (const [slot, entry] of Object.entries(rawClothing)) {
        if (!entry || !entry.fullType) continue;
        clothing[slot] = {
          fullType: entry.fullType,
          slot: entry.slot || slot,
          tint: entry.tint ? { ...entry.tint } : null,
          textureChoice: entry.textureChoice ?? 0,
          baseTexture: entry.baseTexture ?? null
        };
      }
    }

    const rawInv = Array.isArray(npc.startingInventory)
      ? JSON.parse(JSON.stringify(npc.startingInventory))
      : [];

    const hairColor = vis.hairColor ? { ...vis.hairColor } : { ...PZ_HAIR_COLORS[11] };
    const pitchVal = Number(npc.pitchFactor) || Number(vis.pzVoicePitch) || 1.0;

    const hydrated = {
      ...base,
      ...npc,
      id: npc.id || null,
      fullname: String(npc.fullname || "").trim(),
      age,
      gender,
      professionId: profId,
      profession: String(npc.profession || prof?.label || "Sobrevivente"),
      traits: eff.chosenTraits,
      freeTraits: eff.freeTraits,
      skills: mergedSkills,
      personality: {
        trait: String(npc.personality?.trait || "Sobrevivente pragmático"),
        backstory: String(npc.personality?.backstory || npc.description || "")
      },
      psychology: {
        values: String(npc.psychology?.values || "Valoriza lealdade e sobrevivência.")
      },
      spawnLocation: npc.spawnLocation ? { ...npc.spawnLocation } : null,
      kokoroVoice: String(npc.kokoroVoice || (gender === "female" ? "pf_dora" : "pm_alex")),
      pitchFactor: pitchVal,
      speed: Number(npc.speed) || 1.0,
      lang: String(npc.lang || "pt-br"),
      visual: {
        skinIndex: skinIdx,
        skinColor: vis.skinColor || { ...PZ_SKIN_COLORS[skinIdx] },
        chestHair: gender === "male" ? Boolean(vis.chestHair) : false,
        hairModel: vis.hairModel !== undefined ? String(vis.hairModel) : (gender === "female" ? "Long2" : "Short"),
        hairColor,
        hairStubble: Boolean(vis.hairStubble),
        beardModel: gender === "male" ? String(vis.beardModel || "") : "",
        beardColor: gender === "male" ? (vis.beardColor ? { ...vis.beardColor } : { ...hairColor }) : null,
        beardStubble: gender === "male" ? Boolean(vis.beardStubble) : false,
        pzVoice: String(vis.pzVoice || vis.voiceStyle || ""),
        pzVoicePitch: pitchVal,
        clothing
      },
      startingInventory: rawInv
    };

    enrichDraftInventory(hydrated);

    if (Object.keys(hydrated.visual.clothing).length === 0 && hydrated.startingInventory.length === 0) {
      hydrated.visual.clothing = buildRandomOutfitForDraft(hydrated);
      syncClothingToInventory(hydrated);
    } else if (hydrated.startingInventory.length === 0 && Object.keys(hydrated.visual.clothing).length > 0) {
      syncClothingToInventory(hydrated);
    }

    return hydrated;
  }

  function buildSavePayload(draft) {
    const prof = findProfessionByIdOrLabel(draft.professionId);
    const { modSkills, perkLevels } = computeSkillsAndBoosts(draft.professionId, draft.traits, draft.freeTraits);
    const finalSkills = { ...modSkills, ...(draft.skills || {}) };
    const cleanInv = (draft.startingInventory || []).map((entry) => ({
      fullType: entry.fullType,
      name: entry.name,
      icon: entry.icon,
      weight: Number(entry.weight ?? 0),
      capacity: Number(entry.capacity ?? 0),
      weightReduction: Number(entry.weightReduction ?? 0),
      quantity: Math.max(1, Math.round(Number(entry.quantity) || 1)),
      equipped: Boolean(entry.equipped),
      slot: entry.slot || null,
      fromAppearanceSlot: entry.fromAppearanceSlot || null,
      tint: entry.tint || null,
      textureChoice: entry.textureChoice ?? 0,
      baseTexture: entry.baseTexture ?? null,
      condition: entry.condition ?? null,
      conditionMax: entry.conditionMax ?? null
    }));

    const clothingArr = Object.entries(draft.visual?.clothing || {})
      .filter(([, cfg]) => cfg && cfg.fullType)
      .map(([slot, cfg]) => ({
        fullType: cfg.fullType,
        slot: cfg.slot || slot,
        tint: cfg.tint ? { ...cfg.tint } : null,
        textureChoice: cfg.textureChoice ?? 0,
        baseTexture: cfg.baseTexture ?? null
      }));

    const hairColor = draft.visual?.hairColor ? { ...draft.visual.hairColor } : { ...PZ_HAIR_COLORS[11] };
    const age = Math.max(5, Math.min(90, Math.round(Number(draft.age) || 30)));
    const pitchVal = Number(draft.pitchFactor) || 1.0;

    return {
      ...draft,
      id: draft.id || undefined,
      fullname: String(draft.fullname || "").trim(),
      age,
      gender: draft.gender === "female" ? "female" : "male",
      professionId: prof?.id || draft.professionId || "unemployed",
      profession: draft.profession || prof?.label || "Sobrevivente",
      traits: [...(draft.traits || [])],
      freeTraits: [...(draft.freeTraits || [])],
      skills: finalSkills,
      xpBoosts: perkLevels,
      description: String(draft.personality?.backstory || "").trim() || "Sobrevivente criado no editor avançado.",
      personality: {
        trait: String(draft.personality?.trait || "Sobrevivente pragmático"),
        backstory: String(draft.personality?.backstory || "").trim() || "Sobrevivente criado no editor avançado."
      },
      psychology: {
        values: String(draft.psychology?.values || "Valoriza lealdade e sobrevivência.")
      },
      spawnLocation: draft.spawnLocation || null,
      voice: draft.voice || draft.kokoroVoice || (draft.gender === "female" ? "pf_dora" : "pm_alex"),
      kokoroVoice: draft.voice || draft.kokoroVoice || (draft.gender === "female" ? "pf_dora" : "pm_alex"),
      pitchFactor: pitchVal,
      speed: Number(draft.speed) || 1.0,
      lang: draft.lang || "pt-br",
      romance: age < 18 ? 0 : (Number(draft.romance) || 0),
      visual: {
        skinIndex: Number.isFinite(Number(draft.visual?.skinIndex)) ? Number(draft.visual.skinIndex) : 0,
        skinColor: draft.visual?.skinColor ? { ...draft.visual.skinColor } : { ...PZ_SKIN_COLORS[0] },
        chestHair: draft.gender === "male" ? Boolean(draft.visual?.chestHair) : false,
        hairModel: String(draft.visual?.hairModel || (draft.gender === "female" ? "Long2" : "Short")),
        hairColor,
        hairStubble: Boolean(draft.visual?.hairStubble),
        beardModel: draft.gender === "male" ? String(draft.visual?.beardModel || "") : "",
        beardColor: draft.gender === "male"
          ? (draft.visual?.beardColor ? { ...draft.visual.beardColor } : { ...hairColor })
          : null,
        beardStubble: draft.gender === "male" ? Boolean(draft.visual?.beardStubble) : false,
        pzVoice: String(draft.visual?.pzVoice || ""),
        pzVoicePitch: Number(draft.visual?.pzVoicePitch ?? pitchVal) || 1.0,
        clothing: clothingArr
      },
      startingInventory: cleanInv
    };
  }

  /* --------------------------------------------------------------------------
   * 8. Popovers de Cor, Confirmação Modal & Tooltip Flutuante
   * -------------------------------------------------------------------------- */

  function closeActivePopover() {
    if (typeof activePopoverCleanup === "function") {
      activePopoverCleanup();
      activePopoverCleanup = null;
    }
  }

  function openColorPopover(anchorEl, options) {
    closeActivePopover();
    const pop = document.createElement("div");
    pop.className = "ns-popover";

    const title = options.title || "Selecionar Cor";
    let currentColor = options.color ? { ...options.color } : { r: 1, g: 1, b: 1 };

    if (options.mode === "palette") {
      const palette = options.palette || PZ_HAIR_COLORS;
      pop.innerHTML = `
        <div class="ns-popover-header">
          <span>${esc(title)}</span>
          <button type="button" class="ns-btn ns-btn-xs" data-pop-close>&times;</button>
        </div>
        <div class="ns-hair-palette-grid">
          ${palette.map((c, idx) => `
            <button type="button" class="ns-hair-swatch" data-swatch-idx="${idx}" style="background:${rgbObjToCss(c)};" aria-label="Cor ${idx + 1}"></button>
          `).join("")}
        </div>
      `;
      pop.querySelectorAll("[data-swatch-idx]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const picked = palette[Number(btn.dataset.swatchIdx)];
          if (picked && options.onChange) options.onChange({ ...picked });
          closeActivePopover();
        });
      });
    } else {
      const hsb = rgbToHsb(currentColor.r ?? 1, currentColor.g ?? 1, currentColor.b ?? 1);
      const quickSwatches = [
        { r: 0.95, g: 0.95, b: 0.95 }, { r: 0.2, g: 0.2, b: 0.22 },
        { r: 0.16, g: 0.34, b: 0.62 }, { r: 0.65, g: 0.16, b: 0.18 },
        { r: 0.18, g: 0.45, b: 0.24 }, { r: 0.72, g: 0.56, b: 0.22 },
        { r: 0.45, g: 0.28, b: 0.18 }, { r: 0.48, g: 0.24, b: 0.56 },
        { r: 0.85, g: 0.42, b: 0.16 }, { r: 0.45, g: 0.55, b: 0.62 }
      ];
      pop.innerHTML = `
        <div class="ns-popover-header">
          <span>${esc(title)}</span>
          <button type="button" class="ns-btn ns-btn-xs" data-pop-close>&times;</button>
        </div>
        <div style="display:flex; align-items:center; gap:8px; margin-bottom:8px;">
          <div data-hsb-preview style="width:36px; height:36px; border-radius:7px; border:1px solid rgba(255,255,255,0.3); background:${rgbObjToCss(currentColor)};"></div>
          <div class="ns-hair-palette-grid" style="flex:1;">
            ${quickSwatches.map((c, idx) => `<button type="button" class="ns-hair-swatch" style="height:18px; background:${rgbObjToCss(c)};" data-qswatch="${idx}"></button>`).join("")}
          </div>
        </div>
        <div class="ns-hsb-sliders">
          <div class="ns-hsb-row"><span>H</span><input type="range" min="0" max="359" value="${hsb.h}" data-hsb="h"><span data-hsb-val="h">${hsb.h}°</span></div>
          <div class="ns-hsb-row"><span>S</span><input type="range" min="0" max="100" value="${hsb.s}" data-hsb="s"><span data-hsb-val="s">${hsb.s}%</span></div>
          <div class="ns-hsb-row"><span>B</span><input type="range" min="5" max="100" value="${hsb.b}" data-hsb="b"><span data-hsb-val="b">${hsb.b}%</span></div>
        </div>
      `;
      const updateHsb = () => {
        const h = pop.querySelector('[data-hsb="h"]').value;
        const s = pop.querySelector('[data-hsb="s"]').value;
        const b = pop.querySelector('[data-hsb="b"]').value;
        pop.querySelector('[data-hsb-val="h"]').textContent = `${h}°`;
        pop.querySelector('[data-hsb-val="s"]').textContent = `${s}%`;
        pop.querySelector('[data-hsb-val="b"]').textContent = `${b}%`;
        currentColor = hsbToRgb(h, s, b);
        pop.querySelector("[data-hsb-preview]").style.background = rgbObjToCss(currentColor);
        if (options.onChange) options.onChange(currentColor);
      };
      pop.querySelectorAll("[data-hsb]").forEach((inp) => inp.addEventListener("input", updateHsb));
      pop.querySelectorAll("[data-qswatch]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const picked = quickSwatches[Number(btn.dataset.qswatch)];
          if (!picked) return;
          const next = rgbToHsb(picked.r, picked.g, picked.b);
          pop.querySelector('[data-hsb="h"]').value = next.h;
          pop.querySelector('[data-hsb="s"]').value = next.s;
          pop.querySelector('[data-hsb="b"]').value = next.b;
          currentColor = { ...picked };
          pop.querySelector("[data-hsb-preview]").style.background = rgbObjToCss(currentColor);
          if (options.onChange) options.onChange(currentColor);
        });
      });
    }

    document.body.appendChild(pop);
    const rect = anchorEl.getBoundingClientRect();
    const popRect = pop.getBoundingClientRect();
    const left = Math.min(window.innerWidth - popRect.width - 12, Math.max(12, rect.left));
    const top = (rect.bottom + 8 + popRect.height <= window.innerHeight)
      ? rect.bottom + 8
      : Math.max(12, rect.top - popRect.height - 8);
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;

    pop.querySelector("[data-pop-close]")?.addEventListener("click", closeActivePopover);

    const onDocDown = (e) => {
      if (!pop.contains(e.target) && e.target !== anchorEl && !anchorEl.contains(e.target)) {
        closeActivePopover();
      }
    };
    setTimeout(() => document.addEventListener("mousedown", onDocDown), 0);
    activePopoverCleanup = () => {
      document.removeEventListener("mousedown", onDocDown);
      pop.remove();
    };
  }

  function showConfirmModal({ title, message, confirmLabel = "Confirmar", confirmDanger = true }) {
    return new Promise((resolve) => {
      const backdrop = document.createElement("div");
      backdrop.className = "ns-modal-backdrop";
      backdrop.innerHTML = `
        <div class="ns-modal-card" role="dialog" aria-modal="true">
          <div class="ns-modal-title">${esc(title)}</div>
          <div class="ns-modal-body">${esc(message)}</div>
          <div class="ns-modal-actions">
            <button type="button" class="ns-btn" data-modal-cancel>Cancelar</button>
            <button type="button" class="ns-btn ${confirmDanger ? "ns-btn-danger" : "ns-btn-primary"}" data-modal-ok>${esc(confirmLabel)}</button>
          </div>
        </div>
      `;
      const finish = (ok) => {
        backdrop.remove();
        resolve(ok);
      };
      backdrop.querySelector("[data-modal-cancel]")?.addEventListener("click", () => finish(false));
      backdrop.querySelector("[data-modal-ok]")?.addEventListener("click", () => finish(true));
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) finish(false);
      });
      document.body.appendChild(backdrop);
    });
  }

  function ensureTooltipElement() {
    if (tooltipEl && document.body.contains(tooltipEl)) return tooltipEl;
    tooltipEl = document.createElement("div");
    tooltipEl.className = "ns-tooltip-floating";
    document.body.appendChild(tooltipEl);
    return tooltipEl;
  }

  function hideItemTooltip() {
    if (tooltipEl) tooltipEl.style.display = "none";
  }

  function positionItemTooltip(clientX, clientY) {
    const tt = ensureTooltipElement();
    const w = tt.offsetWidth || 310;
    const h = tt.offsetHeight || 160;
    let x = clientX + 16;
    let y = clientY + 16;
    if (x + w + 12 > window.innerWidth) x = Math.max(10, clientX - w - 14);
    if (y + h + 12 > window.innerHeight) y = Math.max(10, clientY - h - 14);
    tt.style.left = `${x}px`;
    tt.style.top = `${y}px`;
  }

  function buildItemTooltipStats(meta, invEntry) {
    const stats = [];
    const weight = Number(invEntry?.weight ?? meta?.weight ?? 0) || 0;
    if (invEntry?.equipped) {
      stats.push(["Peso (0.3×)", `${(weight * 0.3).toFixed(2)} kg (base ${weight.toFixed(2)})`]);
    } else {
      stats.push(["Peso", `${weight.toFixed(2)} kg`]);
    }
    stats.push(["Categoria", meta?.category || "Geral"]);

    if (!meta) return stats;
    const t = meta.filterType || "";

    if (t === "weapon") {
      if (meta.minDamage !== undefined || meta.maxDamage !== undefined) {
        stats.push(["Dano", `${Number(meta.minDamage ?? 0).toFixed(2)} – ${Number(meta.maxDamage ?? 0).toFixed(2)}`]);
      }
      if (meta.maxRange !== undefined) {
        stats.push(["Alcance", `${Number(meta.minRange ?? 0.6).toFixed(2)} – ${Number(meta.maxRange).toFixed(2)}`]);
      }
      if (meta.criticalChance !== undefined) {
        stats.push(["Crítico", `${meta.criticalChance}% (×${meta.critDmgMultiplier || 2})`]);
      }
      if (meta.ammoType) stats.push(["Munição", String(meta.ammoType).replace(/^Base\./, "")]);
      if (meta.conditionMax) stats.push(["Durabilidade", `${invEntry?.condition ?? meta.conditionMax}/${meta.conditionMax}`]);
    } else if (t === "container") {
      if (meta.capacity) stats.push(["Capacidade", `${meta.capacity} kg`]);
      if (meta.weightReduction) stats.push(["Redução Peso", `${meta.weightReduction}%`]);
      if (meta.canBeEquipped) stats.push(["Equipável em", SLOT_LABELS_PT[meta.canBeEquipped] || meta.canBeEquipped]);
    } else if (t === "clothing") {
      if (meta.bodyLocation) stats.push(["Slot", SLOT_LABELS_PT[meta.bodyLocation] || meta.bodyLocation]);
      if (meta.biteDefense) stats.push(["Def. Mordida", `${meta.biteDefense}%`]);
      if (meta.scratchDefense) stats.push(["Def. Arranhão", `${meta.scratchDefense}%`]);
      if (meta.bulletDefense) stats.push(["Def. Bala", `${meta.bulletDefense}%`]);
      if (meta.insulation) stats.push(["Isolamento", `${Math.round(Number(meta.insulation) * 100)}%`]);
      if (meta.waterResistance) stats.push(["À prova d'água", `${Math.round(Number(meta.waterResistance) * 100)}%`]);
      if (meta.windResistance) stats.push(["Vento", `${Math.round(Number(meta.windResistance) * 100)}%`]);
    } else if (t === "food") {
      if (meta.hungerChange) stats.push(["Fome", `${meta.hungerChange}`]);
      if (meta.thirstChange) stats.push(["Sede", `${meta.thirstChange}`]);
      if (meta.calories) stats.push(["Calorias", `${Math.round(meta.calories)} kcal`]);
      if (meta.daysFresh) stats.push(["Validade", `${meta.daysFresh}d / ${meta.daysTotallyRotten || "?"}d`]);
      if (meta.carbohydrates || meta.proteins || meta.lipids) {
        stats.push(["Macros (C/P/G)", `${Math.round(meta.carbohydrates || 0)}/${Math.round(meta.proteins || 0)}/${Math.round(meta.lipids || 0)}`]);
      }
    } else if (t === "literature") {
      if (meta.skillTrained) stats.push(["Habilidade", String(meta.skillTrained)]);
      if (meta.lvlSkillTrained !== undefined) {
        stats.push(["Níveis", `${meta.lvlSkillTrained}–${Number(meta.lvlSkillTrained) + Number(meta.numLevelsTrained || 1)}`]);
      }
      if (meta.numberOfPages) stats.push(["Páginas", `${meta.numberOfPages}`]);
      if (meta.learnedRecipes) stats.push(["Receitas", `${String(meta.learnedRecipes).split(";").length}`]);
    } else if (t === "drainable") {
      if (meta.useDelta) stats.push(["Usos", `${Math.max(1, Math.round(1 / Number(meta.useDelta)))}`]);
      if (meta.stressChange) stats.push(["Estresse", `${meta.stressChange}`]);
      if (meta.fatigueChange) stats.push(["Fadiga", `${meta.fatigueChange}`]);
    } else if (t === "radio") {
      if (meta.transmitRange) stats.push(["Alcance Rádio", `${meta.transmitRange}m`]);
      if (meta.micRange) stats.push(["Alcance Mic", `${meta.micRange}m`]);
    }
    return stats;
  }

  function showItemTooltip(event, fullType, invEntry = null) {
    const meta = getItemMeta(fullType);
    const name = invEntry?.name || meta?.name || fullType;
    const icon = invEntry?.icon || meta?.icon || "Question_On";
    const stats = buildItemTooltipStats(meta, invEntry);
    const tt = ensureTooltipElement();
    tt.innerHTML = `
      <div class="ns-tt-head">
        <img src="${iconUrl(icon)}" data-pz-icon alt="" />
        <div>
          <div class="ns-tt-title">${esc(name)}</div>
          <div class="ns-tt-id">${esc(fullType)}</div>
        </div>
      </div>
      <div class="ns-tt-stats">
        ${stats.map(([k, v]) => `<div class="ns-tt-stat"><span>${esc(k)}</span><span>${esc(v)}</span></div>`).join("")}
      </div>
      ${meta?.tooltip ? `<div class="ns-tt-desc">${esc(meta.tooltip)}</div>` : ""}
    `;
    bindFallbackImgError(tt);
    tt.style.display = "block";
    positionItemTooltip(event.clientX, event.clientY);
  }

  /* --------------------------------------------------------------------------
   * 9. Renderizadores Compartilhados (Breadcrumb, Footer, Miniatura 3D)
   * -------------------------------------------------------------------------- */

  function disposeViewport3D() {
    if (state.viewportResizeObserver) {
      state.viewportResizeObserver.disconnect();
      state.viewportResizeObserver = null;
    }
    if (state.viewportCtrl) {
      try {
        if (typeof state.viewportCtrl.dispose === "function") state.viewportCtrl.dispose();
        else if (typeof state.viewportCtrl.destroy === "function") state.viewportCtrl.destroy();
      } catch {}
      state.viewportCtrl = null;
    }
  }

  function navigateToScreen(nextScreen) {
    closeActivePopover();
    hideItemTooltip();
    if (state.screen === 3 && nextScreen !== 3) {
      disposeViewport3D();
    }
    if (state.screen === 5 && nextScreen !== 5) {
      disposeSpawnMap();
    }
    if (state.screen === "chat" && nextScreen !== "chat") {
      window.LivingTranscriber?.stopExternal?.({ flushPending: false });
    }
    state.screen = nextScreen;
    if (typeof nextScreen === "number" && nextScreen > 0) {
      state.maxStepReached = Math.max(state.maxStepReached, nextScreen);
    }
    renderCurrentScreen();
  }

  function renderWizardTopBar(currentStep) {
    const d = state.draft;
    const steps = [
      { n: 1, label: "1. Identidade" },
      { n: 2, label: "2. Profissão e Traços" },
      { n: 3, label: "3. Aparência e Vestuário" },
      { n: 4, label: "4. Inventário Inicial" },
      { n: 5, label: "5. Local de Spawn" }
    ];
    const genderLabel = d?.gender === "female" ? "Feminino" : "Masculino";
    const ageLabel = Number.isFinite(Number(d?.age)) ? `${d.age}a` : "Idade aleat.";
    const summaryText = d?.fullname
      ? `${d.fullname} · ${ageLabel} · ${genderLabel}`
      : (state.editingExisting ? "Editando NPC" : "Novo NPC");

    return `
      <div class="ns-wizard-topbar">
        <button type="button" class="ns-btn ns-btn-sm" data-ns-action="back-gallery">
          &larr; Voltar à Lista
        </button>
        <div class="ns-breadcrumbs" role="navigation" aria-label="Etapas do Editor">
          ${steps.map((s, idx) => {
            const isActive = s.n === currentStep;
            const isUnlocked = state.editingExisting || s.n <= state.maxStepReached || (s.n > 1 && Boolean(d?.fullname?.trim()));
            const isDone = s.n < currentStep;
            return `
              ${idx > 0 ? '<span class="ns-step-sep">&rarr;</span>' : ""}
              <button
                type="button"
                class="ns-step-crumb ${isActive ? "is-active" : ""} ${isDone ? "is-done" : ""}"
                data-ns-step="${s.n}"
                ${isUnlocked ? "" : "disabled"}
              >${esc(s.label)}</button>
            `;
          }).join("")}
        </div>
        <div class="ns-npc-pill-summary">
          <span>${esc(summaryText)}</span>
        </div>
      </div>
    `;
  }

  function bindWizardTopBar(container) {
    container.querySelector('[data-ns-action="back-gallery"]')?.addEventListener("click", () => {
      navigateToScreen(0);
    });
    container.querySelectorAll("[data-ns-step]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const targetStep = Number(btn.dataset.nsStep);
        if (targetStep === state.screen) return;
        if (state.screen === 1 && targetStep > 1) {
          const ok = await commitStep1AndProceed(targetStep);
          if (!ok) return;
          return;
        }
        if (state.screen === 3 && targetStep >= 4) {
          syncClothingToInventory(state.draft);
        }
        navigateToScreen(targetStep);
      });
    });
  }

  function getThumbnailCacheKey(npc) {
    return `${npc.id || "draft"}|${npc.gender}|${npc.professionId || npc.profession}|${JSON.stringify(npc.visual || {})}`;
  }

  async function populateNpcCardThumbnail(cardEl, npc) {
    const imgEl = cardEl.querySelector(".ns-card-thumb");
    const shimmerEl = cardEl.querySelector(".ns-card-shimmer");
    const silEl = cardEl.querySelector(".ns-card-silhouette");
    if (!imgEl) return;

    const cacheKey = getThumbnailCacheKey(npc);
    const showImage = (url) => {
      imgEl.onload = () => {
        imgEl.classList.add("is-loaded");
        if (shimmerEl) shimmerEl.style.display = "none";
        if (silEl) silEl.style.display = "none";
      };
      imgEl.onerror = () => {
        if (shimmerEl) shimmerEl.style.display = "none";
      };
      imgEl.src = url;
    };

    if (state.thumbnailCache.has(cacheKey)) {
      const cached = state.thumbnailCache.get(cacheKey);
      if (cached) {
        showImage(cached);
        return;
      }
    }

    if (!window.NpcStudio3D || typeof window.NpcStudio3D.renderThumbnail !== "function") {
      if (shimmerEl) shimmerEl.style.display = "none";
      return;
    }

    try {
      const npcFor3D = { ...npc, visual: buildVisualFor3D(npc) };
      const result = await window.NpcStudio3D.renderThumbnail(npcFor3D, state.catalog);
      const url = typeof result === "string"
        ? result
        : (result?.dataUrl || result?.url || result?.src || "");
      if (url && document.body.contains(cardEl)) {
        state.thumbnailCache.set(cacheKey, url);
        showImage(url);
      } else if (shimmerEl) {
        shimmerEl.style.display = "none";
      }
    } catch {
      if (shimmerEl) shimmerEl.style.display = "none";
    }
  }

  /* --------------------------------------------------------------------------
   * 10. TELA 0: Galeria em Grade de NPCs + Quadrado "+"
   * -------------------------------------------------------------------------- */

  function renderSilhouetteSvg(gender) {
    const isFemale = String(gender || "").toLowerCase().startsWith("f");
    return isFemale
      ? '<svg viewBox="0 0 64 64" fill="currentColor" aria-hidden="true"><circle cx="32" cy="17" r="9"/><path d="M20 56l4-20-4-6c2-7 6-11 12-11s10 4 12 11l-4 6 4 20H20z"/></svg>'
      : '<svg viewBox="0 0 64 64" fill="currentColor" aria-hidden="true"><circle cx="32" cy="16" r="9"/><path d="M18 56V32c0-7 6-12 14-12s14 5 14 12v24H18z"/></svg>';
  }

  function renderScreenGallery(container) {
    const q = normKey(state.gallerySearch);
    const filtered = state.characters.filter((c) => {
      if (!q) return true;
      return normKey(c.fullname).includes(q)
        || normKey(c.profession).includes(q)
        || normKey(c.spawnLocation?.town).includes(q);
    });

    container.innerHTML = `
      <div class="ns-panel">
        <div class="ns-gallery-header">
          <div class="ns-gallery-title-wrap">
            <div class="ns-gallery-title">
              <span>NPC's</span>
              <span class="ns-badge">${state.characters.length} NPCs</span>
            </div>
            <div class="ns-gallery-sub">Crie um novo sobrevivente em 5 etapas (Identidade, Profissão &amp; Traços, Aparência 3D, Inventário e Spawn) ou use o chat/edição em qualquer card.</div>
          </div>
          <div class="ns-gallery-toolbar">
            <div class="ns-search-wrap">
              <span class="ns-search-icon">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
              </span>
              <input type="text" id="nsGallerySearch" class="ns-input" placeholder="Buscar por nome, profissão ou cidade..." value="${esc(state.gallerySearch)}" />
            </div>
            <button type="button" class="ns-btn ns-btn-sm" id="nsBtnRefreshGallery" title="Recarregar lista">&#8635; Atualizar</button>
          </div>
        </div>
        ${state.galleryNotice ? `<div class="ns-alert ns-alert-${state.galleryNotice.type}" style="margin-top:12px;"><span>${esc(state.galleryNotice.text)}</span><button type="button" class="ns-btn ns-btn-xs" id="nsDismissGalleryNotice">&times;</button></div>` : ""}
      </div>

      <div class="ns-npc-grid" id="nsNpcGrid">
        <div class="ns-npc-card ns-npc-card-create" id="nsCardCreateNew" role="button" tabindex="0" aria-label="Criar Novo NPC">
          <div class="ns-create-plus">+</div>
          <div class="ns-create-title">Criar Novo NPC</div>
          <div class="ns-create-sub">Editor em 5 etapas</div>
        </div>
        ${filtered.map((c) => {
          const profLabel = findProfessionByIdOrLabel(c.professionId || c.profession)?.label || c.profession || "Sobrevivente";
          const town = c.spawnLocation?.town || "";
          return `
            <div class="ns-npc-card" data-npc-id="${esc(c.id)}" role="button" tabindex="0" aria-label="Editar ${esc(c.fullname)}">
              <div class="ns-card-media">
                <div class="ns-card-shimmer"></div>
                <div class="ns-card-silhouette">${renderSilhouetteSvg(c.gender)}</div>
                <img class="ns-card-thumb" alt="${esc(c.fullname)}" />
              </div>
              ${town ? `<span class="ns-card-top-badge">${esc(town)}</span>` : ""}
              <div class="ns-card-actions">
                <button type="button" class="ns-icon-btn is-chat" data-card-chat="${esc(c.id)}" title="Conversar com ${esc(c.fullname)}" aria-label="Chat com ${esc(c.fullname)}">
                  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                </button>
                <button type="button" class="ns-icon-btn" data-card-edit="${esc(c.id)}" title="Editar NPC" aria-label="Editar ${esc(c.fullname)}">
                  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
                </button>
                <button type="button" class="ns-icon-btn is-delete" data-card-delete="${esc(c.id)}" title="Excluir NPC" aria-label="Excluir ${esc(c.fullname)}">
                  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                </button>
              </div>
              <div class="ns-card-overlay">
                <div class="ns-card-name">${esc(c.fullname || "Sem Nome")}</div>
                <div class="ns-card-meta">${Number(c.age) || 30} anos &middot; ${esc(profLabel)}</div>
              </div>
            </div>
          `;
        }).join("")}
      </div>
    `;

    const searchInput = container.querySelector("#nsGallerySearch");
    searchInput?.addEventListener("input", (e) => {
      state.gallerySearch = e.target.value;
      const pos = e.target.selectionStart;
      renderScreenGallery(container);
      const nextInp = container.querySelector("#nsGallerySearch");
      if (nextInp) {
        nextInp.focus();
        try { nextInp.setSelectionRange(pos, pos); } catch {}
      }
    });

    container.querySelector("#nsBtnRefreshGallery")?.addEventListener("click", async () => {
      const res = await ApiClient.getJson("/api/characters", null);
      if (res && Array.isArray(res.characters)) {
        state.characters = res.characters;
      }
      renderScreenGallery(container);
    });

    container.querySelector("#nsDismissGalleryNotice")?.addEventListener("click", () => {
      state.galleryNotice = null;
      renderScreenGallery(container);
    });

    const startCreateNew = () => {
      state.draft = createEmptyDraft();
      state.editingExisting = false;
      state.maxStepReached = 1;
      state.step1City = "random";
      state.step1AgeRange = "random";
      state.step1Gender = "random";
      state.step1Profession = "random";
      state.step1Notice = null;
      state.galleryNotice = null;
      state.step2Notice = null;
      state.step3Notice = null;
      state.step3ClothesTouched = false;
      state.step4Notice = null;
      state.step5Notice = null;
      state.map.z = 0;
      state.step1PromptPreview = "";
      navigateToScreen(1);
    };

    const createCard = container.querySelector("#nsCardCreateNew");
    createCard?.addEventListener("click", startCreateNew);
    createCard?.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        startCreateNew();
      }
    });

    container.querySelectorAll("[data-npc-id]").forEach((card) => {
      const npcId = card.dataset.npcId;
      const npcObj = state.characters.find((c) => c.id === npcId);
      if (npcObj) populateNpcCardThumbnail(card, npcObj);

      card.addEventListener("click", (e) => {
        if (e.target.closest("[data-card-chat]") || e.target.closest("[data-card-delete]") || e.target.closest("[data-card-edit]")) return;
        openExistingNpcById(npcId);
      });
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openExistingNpcById(npcId);
        }
      });
    });

    container.querySelectorAll("[data-card-chat]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        openNpcChat(btn.dataset.cardChat);
      });
    });

    container.querySelectorAll("[data-card-edit]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        openExistingNpcById(btn.dataset.cardEdit);
      });
    });

    container.querySelectorAll("[data-card-delete]").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const npcId = btn.dataset.cardDelete;
        const npcObj = state.characters.find((c) => c.id === npcId);
        const confirmed = await showConfirmModal({
          title: "Excluir NPC",
          message: `Tem certeza que deseja excluir "${npcObj?.fullname || npcId}" permanentemente?`,
          confirmLabel: "Excluir",
          confirmDanger: true
        });
        if (!confirmed) return;
        try {
          const data = await ApiClient.postJson("/api/characters/delete", { characterId: npcId });
          if (data?.ok) {
            state.characters = Array.isArray(data.characters) ? data.characters : state.characters.filter((c) => c.id !== npcId);
            renderScreenGallery(container);
          }
        } catch (err) {
          await showConfirmModal({ title: "Erro ao excluir", message: err.message, confirmLabel: "OK", confirmDanger: false });
        }
      });
    });
  }

  /* --------------------------------------------------------------------------
   * 11. TELA 1: Identidade & Background (Etapa 1)
   * -------------------------------------------------------------------------- */

  function autoFitTextareaHeight(el, minHeight = 140) {
    if (!el) return;
    el.style.height = "auto";
    const h = el.scrollHeight > 0 ? Math.max(minHeight, el.scrollHeight + 6) : minHeight;
    el.style.height = `${h}px`;
  }

  async function refreshStep1PromptPreview(container) {
    const box = container?.querySelector("#nsPromptPreview");
    if (!state.draft) return;
    const loc = state.draft.spawnLocation;
    const payload = {
      city: loc?.baseTown || loc?.town || "random",
      gender: state.step1Gender || "random",
      ageRange: state.step1AgeRange || "random",
      profession: "random",
      fullname: state.draft.fullname || "",
      description: state.draft.personality?.backstory || "",
      z: loc?.z ?? 0,
      fixedLocation: loc || null
    };
    const data = await ApiClient.postJson("/api/characters/preview-prompt", payload).catch(() => null);
    if (data?.ok && data.fullPrompt) {
      state.step1PromptPreview = data.fullPrompt;
      if (!state.draft.spawnLocation && data.residence) {
        state._lastPreviewResidence = data.residence;
      }
      if (box && state.screen === 1) {
        box.value = data.fullPrompt;
      }
    }
  }

  function scheduleStep1PromptPreview(container) {
    clearTimeout(promptPreviewTimer);
    promptPreviewTimer = setTimeout(() => refreshStep1PromptPreview(container), 220);
  }

  async function resolveSpawnLocationForStep1() {
    if (state.draft.spawnLocation && Number.isFinite(Number(state.draft.spawnLocation.x))) {
      return state.draft.spawnLocation;
    }
    const townParam = state.step1City && state.step1City !== "random" ? state.step1City : "";
    const res = await ApiClient.getJson(`/api/map/residences?town=${encodeURIComponent(townParam)}&limit=50`, null);
    if (res?.ok && Array.isArray(res.residences) && res.residences.length > 0) {
      const r = pickRandom(res.residences);
      return {
        town: r.town,
        baseTown: r.baseTown || r.town,
        street: r.street || "",
        x: r.x,
        y: r.y,
        z: r.z || 0,
        buildingType: r.type || r.buildingLabel || "Residential"
      };
    }
    if (state._lastPreviewResidence) {
      const r = state._lastPreviewResidence;
      return {
        town: r.town,
        baseTown: r.baseTown || r.town,
        street: r.street || "",
        x: r.x,
        y: r.y,
        z: r.z || 0,
        buildingType: r.type || "Residential"
      };
    }
    const prev = await ApiClient.postJson("/api/characters/preview-prompt", {
      city: state.step1City || "random",
      gender: state.step1Gender || "random",
      ageRange: state.step1AgeRange || "random",
      profession: state.step1Profession || "random"
    }).catch(() => null);
    if (prev?.residence) {
      const r = prev.residence;
      return {
        town: r.town,
        baseTown: r.baseTown || r.town,
        street: r.street || "",
        x: r.x,
        y: r.y,
        z: r.z || 0,
        buildingType: r.type || "Residential"
      };
    }
    return null;
  }

  async function commitStep1AndProceed(targetStep = 2) {
    const d = state.draft;
    const name = String(d.fullname || "").trim();
    if (!name) {
      state.step1Notice = { type: "error", text: "Digite um Nome do Personagem antes de avançar." };
      renderCurrentScreen();
      document.querySelector("#nsStep1Name")?.focus();
      return false;
    }

    // Resolve sexo concreto
    const prevGender = d.gender;
    if (state.step1Gender === "male" || state.step1Gender === "female") {
      d.gender = state.step1Gender;
    } else if (!state.editingExisting) {
      d.gender = Math.random() < 0.5 ? "male" : "female";
      state.step1Gender = d.gender;
    } else if (!["male", "female"].includes(d.gender)) {
      d.gender = "male";
    }
    if (prevGender !== d.gender && !state.step3ClothesTouched) {
      d.visual.clothing = {};
    }

    // Resolve idade concreta
    const rawAgeInput = document.querySelector("#nsStep1ExactAge")?.value;
    if (rawAgeInput !== undefined && rawAgeInput !== "") {
      d.age = Math.max(5, Math.min(90, Math.round(Number(rawAgeInput) || 28)));
    } else if (!Number.isFinite(Number(d.age)) || d.age === null || state.step1AgeRange !== "random") {
      const bounds = AGE_RANGE_BOUNDS[state.step1AgeRange] || [18, 55];
      d.age = randInt(bounds[0], bounds[1]);
    }
    if (d.age < 18) d.romance = 0;

    // Garante hairModel compatível com o sexo resolvido
    const cat = state.catalog || buildCatalogFromApi(null);
    const allowedHair = d.gender === "female" ? cat.hairStyles.female : cat.hairStyles.male;
    if (!allowedHair.some((h) => normKey(h.id) === normKey(d.visual?.hairModel))) {
      d.visual.hairModel = d.gender === "female" ? "Long2" : "Short";
    }

    // Resolve voz compatível se ainda padrão
    if (!state.editingExisting && (!d.kokoroVoice || d.kokoroVoice === "pm_alex" || d.kokoroVoice === "pf_dora")) {
      d.kokoroVoice = d.gender === "female" ? "pf_dora" : "pm_alex";
    }
    if (d.gender === "female") {
      d.visual.chestHair = false;
      d.visual.beardModel = "";
      d.visual.beardStubble = false;
    }

    // Mantém a profissão escolhida na Etapa 2 (ou padrão inicial) sem sobrescrever na Etapa 1
    if (!d.professionId) {
      applyProfessionSelection("unemployed", true);
    }

    state.step1Notice = null;
    navigateToScreen(targetStep);
    return true;
  }

  function renderScreenIdentity(container) {
    const d = state.draft;

    container.innerHTML = `
      ${renderWizardTopBar(1)}
      <div class="ns-panel">
        <div class="card-title" style="margin-bottom:4px;">Criador de NPCs</div>
        <p class="card-desc" style="margin-bottom:16px;">Defina a identidade e o histórico do sobrevivente ou gere um rascunho aleatório com a IA.</p>

        <div style="margin-bottom:12px;">
          <label class="ns-label" for="nsStep1Name">Nome do Personagem:</label>
          <input type="text" id="nsStep1Name" class="ns-input" value="${esc(d.fullname)}" placeholder="Ex: Marcos Silva..." />
        </div>

        <div class="ns-form-grid-2">
          <div>
            <label class="ns-label" for="nsStep1AgeRange">Faixa de Idade (Aleatório):</label>
            <div class="ns-age-pair">
              <select id="nsStep1AgeRange" class="ns-select">
                ${AGE_RANGE_OPTIONS.map((opt) => `
                  <option value="${opt.value}" ${state.step1AgeRange === opt.value ? "selected" : ""}>${esc(opt.label)}</option>
                `).join("")}
              </select>
              <input type="number" id="nsStep1ExactAge" class="ns-input" min="5" max="90" value="${Number.isFinite(Number(d.age)) ? Number(d.age) : ""}" placeholder="Idade" title="Idade exata (5 a 90)" />
            </div>
          </div>
          <div>
            <label class="ns-label" for="nsStep1Gender">Sexo (Aleatório):</label>
            <select id="nsStep1Gender" class="ns-select">
              <option value="random" ${state.step1Gender === "random" ? "selected" : ""}>Aleatório</option>
              <option value="male" ${state.step1Gender === "male" ? "selected" : ""}>Masculino</option>
              <option value="female" ${state.step1Gender === "female" ? "selected" : ""}>Feminino</option>
            </select>
          </div>
        </div>

        <div class="ns-thinking-box">
          <label class="ns-checkbox-row" for="nsStep1Thinking">
            <input type="checkbox" id="nsStep1Thinking" ${state.step1Thinking ? "checked" : ""} />
            <span>Usar modo thinking ao gerar personagens</span>
          </label>
          <div style="margin:4px 0 0 25px; font-size:12px; color:#94a3b8;">Aplica aos rascunhos e à geração de NPCs quando o modelo oferece suporte. Conversas usam thinking desligado.</div>
        </div>

        <div style="margin-bottom:12px;">
          <label class="ns-label" for="nsStep1Desc">Descrição / Background do NPC:</label>
          <textarea id="nsStep1Desc" class="ns-textarea ns-textarea-autosize" rows="6" placeholder="História, personalidade, aparência, estilo caricato ou base para gerar com 'Aleatório'...">${esc(d.personality?.backstory || "")}</textarea>
        </div>

        <div>
          <label class="ns-label" for="nsPromptPreview">Prompt enviado para a LLM (prévia antes de gerar):</label>
          <textarea id="nsPromptPreview" class="ns-textarea ns-textarea-mono" rows="12" readonly>${esc(state.step1PromptPreview)}</textarea>
        </div>

        ${state.step1Notice ? `<div class="ns-alert ns-alert-${state.step1Notice.type}" style="margin-top:14px;"><span>${esc(state.step1Notice.text)}</span></div>` : ""}
      </div>

      <div class="ns-wizard-footer">
        <div class="ns-footer-left">
          <button type="button" class="ns-btn" id="nsBtnStep1Random">Aleatório</button>
        </div>
        <div class="ns-footer-right">
          <button type="button" class="ns-btn ns-btn-primary" id="nsBtnStep1Next">Avançar &rarr;</button>
        </div>
      </div>
    `;

    bindWizardTopBar(container);
    const descEl = container.querySelector("#nsStep1Desc");
    autoFitTextareaHeight(descEl, 140);
    requestAnimationFrame(() => autoFitTextareaHeight(descEl, 140));
    if (!state.step1PromptPreview) scheduleStep1PromptPreview(container);

    container.querySelector("#nsStep1Name")?.addEventListener("input", (e) => {
      state.draft.fullname = e.target.value;
      scheduleStep1PromptPreview(container);
    });
    container.querySelector("#nsStep1AgeRange")?.addEventListener("change", (e) => {
      state.step1AgeRange = e.target.value;
      if (AGE_RANGE_BOUNDS[state.step1AgeRange]) {
        const [minA, maxA] = AGE_RANGE_BOUNDS[state.step1AgeRange];
        state.draft.age = randInt(minA, maxA);
        const exactEl = container.querySelector("#nsStep1ExactAge");
        if (exactEl) exactEl.value = String(state.draft.age);
      }
      scheduleStep1PromptPreview(container);
    });
    container.querySelector("#nsStep1ExactAge")?.addEventListener("input", (e) => {
      const val = Number(e.target.value);
      if (Number.isFinite(val) && val >= 5 && val <= 90) {
        state.draft.age = Math.round(val);
      }
    });
    container.querySelector("#nsStep1Gender")?.addEventListener("change", (e) => {
      state.step1Gender = e.target.value;
      if (e.target.value === "male" || e.target.value === "female") {
        state.draft.gender = e.target.value;
      }
      scheduleStep1PromptPreview(container);
    });
    container.querySelector("#nsStep1Thinking")?.addEventListener("change", (e) => {
      state.step1Thinking = e.target.checked;
    });
    descEl?.addEventListener("input", (e) => {
      autoFitTextareaHeight(e.target, 140);
      state.draft.personality = { ...(state.draft.personality || {}), backstory: e.target.value };
      scheduleStep1PromptPreview(container);
    });

    container.querySelector("#nsBtnStep1Random")?.addEventListener("click", async () => {
      const btn = container.querySelector("#nsBtnStep1Random");
      if (btn) { btn.disabled = true; btn.textContent = "Gerando..."; }
      state.step1Notice = { type: "info", text: "Gerando rascunho completo com a IA conectada..." };
      renderCurrentScreen();

      try {
        const data = await ApiClient.postJson("/api/characters/generate-draft", {
          city: "random",
          gender: state.step1Gender || "random",
          ageRange: state.step1AgeRange || "random",
          profession: "random",
          fullname: String(state.draft.fullname || "").trim(),
          description: String(state.draft.personality?.backstory || "").trim(),
          z: state.draft.spawnLocation?.z ?? 0,
          thinking: state.step1Thinking
        });
        if (!data?.ok || !data.character) throw new Error(data?.error || "Falha ao gerar rascunho.");
        const c = data.character;
        state.draft.fullname = c.fullname || state.draft.fullname;
        state.draft.age = Number(c.age) || 28;
        state.draft.gender = String(c.gender || "").toLowerCase().startsWith("f") ? "female" : "male";
        const prof = findProfessionByIdOrLabel(c.professionId || c.profession);
        state.draft.professionId = prof?.id || "unemployed";
        state.draft.profession = c.profession || prof?.label || "Sobrevivente";
        applyProfessionSelection(state.draft.professionId);
        state.draft.personality = {
          trait: c.personality?.trait || "Sobrevivente pragmático",
          backstory: c.llmJson ? JSON.stringify(c.llmJson, null, 2) : (c.personality?.backstory || "")
        };
        state.draft.psychology = c.psychology || state.draft.psychology;
        state.draft.spawnLocation = c.spawnLocation || state.draft.spawnLocation;
        state.draft.kokoroVoice = c.kokoroVoice || (state.draft.gender === "female" ? "pf_dora" : "pm_alex");
        state.draft.pitchFactor = Number(c.pitchFactor) || 1.0;
        state.draft.greeting = c.greeting || "";
        state.step1Gender = state.draft.gender;
        state.step1Profession = prof?.legacyValue || prof?.label || "random";
        if (c.promptSent) state.step1PromptPreview = c.promptSent;
        state.step1Notice = { type: "success", text: `Rascunho gerado: ${state.draft.fullname} (${state.draft.age} anos, ${state.draft.profession}).` };
      } catch (err) {
        state.step1Notice = { type: "error", text: `Erro ao gerar rascunho: ${err.message}` };
      }
      renderCurrentScreen();
    });

    container.querySelector("#nsBtnStep1Next")?.addEventListener("click", () => {
      commitStep1AndProceed(2);
    });
  }

  /* --------------------------------------------------------------------------
   * 12. TELA 2: Profissão e Traços (Etapa 2)
   * -------------------------------------------------------------------------- */

  function applyProfessionSelection(professionId, updateLabel = true) {
    const d = state.draft;
    const eff = computeEffectiveTraitsState(professionId, d.traits);
    d.professionId = eff.prof.id;
    if (updateLabel || !d.profession) {
      d.profession = eff.prof.label;
    }
    d.traits = eff.chosenTraits;
    d.freeTraits = eff.freeTraits;
    const { modSkills } = computeSkillsAndBoosts(d.professionId, d.traits, d.freeTraits);
    d.skills = modSkills;
    state.step2SelectedChosen = null;
  }

  function addTraitToDraft(traitId) {
    const t = findTrait(traitId);
    if (!t || t.isFree) return;
    const d = state.draft;
    if (!d.traits.some((id) => normKey(id) === normKey(t.id))) {
      d.traits = [...d.traits, t.id];
    }
    const eff = computeEffectiveTraitsState(d.professionId, d.traits);
    d.traits = eff.chosenTraits;
    d.freeTraits = eff.freeTraits;
    d.skills = computeSkillsAndBoosts(d.professionId, d.traits, d.freeTraits).modSkills;
    state.step2SelectedAvailPos = null;
    state.step2SelectedAvailNeg = null;
    state.step2InspectItem = { kind: "trait", item: t };
    state.step2Notice = null;
  }

  function removeTraitFromDraft(traitId) {
    const t = findTrait(traitId);
    if (!t || t.isFree) return;
    const d = state.draft;
    d.traits = d.traits.filter((id) => normKey(id) !== normKey(t.id));
    const eff = computeEffectiveTraitsState(d.professionId, d.traits);
    d.traits = eff.chosenTraits;
    d.freeTraits = eff.freeTraits;
    d.skills = computeSkillsAndBoosts(d.professionId, d.traits, d.freeTraits).modSkills;
    state.step2SelectedChosen = null;
    state.step2Notice = null;
  }

  function randomizeProfessionAndTraits() {
    const cat = state.catalog || buildCatalogFromApi(null);
    const prof = pickRandom(cat.professions) || cat.professions[0];
    state.draft.professionId = prof.id;
    state.draft.profession = prof.label;
    state.draft.traits = [];

    const posPool = cat.traits.filter((t) => !t.isFree && t.cost > 0);
    const negPool = cat.traits.filter((t) => !t.isFree && t.cost < 0);

    const posCount = randInt(1, 4);
    for (let i = 0; i < posCount; i++) {
      const candidate = pickRandom(posPool);
      if (candidate) addTraitToDraft(candidate.id);
    }
    const negCount = randInt(1, 4);
    for (let i = 0; i < negCount; i++) {
      const candidate = pickRandom(negPool);
      if (candidate) addTraitToDraft(candidate.id);
    }

    // Balanceia pontos para ficar entre 0 e 4
    let safety = 120;
    while (safety-- > 0) {
      const eff = computeEffectiveTraitsState(state.draft.professionId, state.draft.traits);
      if (eff.points >= 0 && eff.points <= 4) break;
      if (eff.points < 0) {
        // Remove um positivo ou adiciona um negativo
        if (Math.random() < 0.5) {
          const chosenPos = eff.chosenTraits.filter((id) => (findTrait(id)?.cost || 0) > 0);
          if (chosenPos.length > 0) {
            removeTraitFromDraft(pickRandom(chosenPos));
            continue;
          }
        }
        const availNeg = negPool.filter((t) => !eff.excludedSet.has(normKey(t.id)));
        if (availNeg.length > 0) addTraitToDraft(pickRandom(availNeg).id);
      } else {
        const availPos = posPool.filter((t) => !eff.excludedSet.has(normKey(t.id)) && t.cost <= eff.points + 2);
        if (availPos.length > 0) {
          addTraitToDraft(pickRandom(availPos).id);
        } else {
          const chosenNeg = eff.chosenTraits.filter((id) => (findTrait(id)?.cost || 0) < 0 && Math.abs(findTrait(id).cost) <= eff.points);
          if (chosenNeg.length > 0) removeTraitFromDraft(pickRandom(chosenNeg));
          else break;
        }
      }
    }
  }

  function formatInspectorHtml(inspectObj) {
    if (!inspectObj) {
      return '<div style="color:#64748b;">Selecione ou passe o mouse sobre uma profissão ou traço para ver a descrição, bônus de XP e exclusões mútuas.</div>';
    }
    if (inspectObj.kind === "prof") {
      const p = inspectObj.item;
      const boosts = Object.entries(p.xpBoosts || {}).map(([k, v]) => `+${v} ${PERK_DEFINITIONS[k]?.label || k}`);
      const granted = (p.grantedTraits || []).map((id) => findTrait(id)?.label || id);
      const costStr = p.cost > 0 ? `+${p.cost} pts` : (p.cost < 0 ? `${p.cost} pts` : "0 pts");
      return `
        <div class="ns-trait-inspector-title" style="color:#fbbf24;">Profissão: ${esc(p.label)} (${costStr})</div>
        <div>${esc(cleanPzRichText(p.desc)) || "Sem descrição adicional."}</div>
        <div class="ns-trait-inspector-meta">
          ${boosts.length ? `<span><strong>XP:</strong> ${esc(boosts.join(", "))}</span>` : ""}
          ${granted.length ? `<span><strong>Traços gratuitos:</strong> ${esc(granted.join(", "))}</span>` : ""}
        </div>
      `;
    }
    const t = inspectObj.item;
    const boosts = Object.entries(t.xpBoosts || {}).map(([k, v]) => `${v > 0 ? "+" : ""}${v} ${PERK_DEFINITIONS[k]?.label || k}`);
    const exclLabels = (t.exclusions || []).map((id) => findTrait(id)?.label || id);
    const titleColor = t.isFree ? "#f8fafc" : (t.cost > 0 ? "#4ade80" : "#f87171");
    const costTag = t.isFree ? "Grátis" : (t.cost > 0 ? `-${t.cost}` : `+${Math.abs(t.cost)}`);
    return `
      <div class="ns-trait-inspector-title" style="color:${titleColor};">${esc(t.label)} (${costTag})</div>
      <div>${esc(cleanPzRichText(t.desc)) || "Traço de personalidade/habilidade do Project Zomboid."}</div>
      <div class="ns-trait-inspector-meta">
        ${boosts.length ? `<span><strong>Bônus XP:</strong> ${esc(boosts.join(", "))}</span>` : ""}
        ${exclLabels.length ? `<span><strong>Incompatível com:</strong> ${esc(exclLabels.join(", "))}</span>` : ""}
      </div>
    `;
  }

  function renderScreenProfession(container, preserveListScroll = false) {
    const savedListScrollTops = preserveListScroll
      ? Array.from(container.querySelectorAll(".ns-pz-listbox"), (list) => list.scrollTop)
      : null;
    const d = state.draft;
    const cat = state.catalog || buildCatalogFromApi(null);
    const eff = computeEffectiveTraitsState(d.professionId, d.traits);
    const { majorSkills } = computeSkillsAndBoosts(d.professionId, eff.chosenTraits, eff.freeTraits);

    const searchQ = normKey(state.step2Search);

    const positiveAvail = cat.traits
      .filter((t) => !t.isFree && t.cost > 0 && !eff.excludedSet.has(normKey(t.id)))
      .filter((t) => !searchQ || normKey(t.label).includes(searchQ))
      .sort((a, b) => a.cost - b.cost || a.label.localeCompare(b.label, "pt-BR"));

    const negativeAvail = cat.traits
      .filter((t) => !t.isFree && t.cost < 0 && !eff.excludedSet.has(normKey(t.id)))
      .filter((t) => !searchQ || normKey(t.label).includes(searchQ))
      .sort((a, b) => Math.abs(a.cost) - Math.abs(b.cost) || a.label.localeCompare(b.label, "pt-BR"));

    const chosenDisplay = [
      ...eff.freeTraits.map((id) => ({ trait: findTrait(id), isFree: true })).filter((x) => x.trait),
      ...eff.chosenTraits.map((id) => ({ trait: findTrait(id), isFree: false })).filter((x) => x.trait)
    ].sort((a, b) => {
      const ca = a.isFree ? -999 : a.trait.cost;
      const cb = b.isFree ? -999 : b.trait.cost;
      if (ca !== cb) return cb - ca;
      return a.trait.label.localeCompare(b.trait.label, "pt-BR");
    });

    const chosenSelObj = state.step2SelectedChosen ? findTrait(state.step2SelectedChosen) : null;
    const canRemoveSelected = Boolean(chosenSelObj && !chosenSelObj.isFree && eff.chosenTraits.some((id) => normKey(id) === normKey(chosenSelObj.id)));

    container.innerHTML = `
      ${renderWizardTopBar(2)}
      <div class="ns-panel">
        <div class="ns-pz-title">SELECIONE PROFISSÃO E TRAÇOS</div>

        <div class="ns-prof-layout">
          <!-- Coluna 1: Profissões -->
          <div class="ns-pz-col">
            <div class="ns-pz-col-heading">
              <span>Profissão</span>
              <span style="font-size:11.5px; color:#94a3b8;">25 oficiais B42</span>
            </div>
            <div class="ns-pz-listbox ns-prof-list" id="nsProfList">
              ${cat.professions.map((p) => {
                const isSel = normKey(p.id) === normKey(eff.prof.id);
                const costCls = p.cost > 0 ? "is-pos" : (p.cost < 0 ? "is-neg" : "is-zero");
                const costTxt = p.cost > 0 ? `+${p.cost}` : (p.cost < 0 ? `${p.cost}` : "");
                const icon = p.iconName || "profession_tailor";
                return `
                  <button type="button" class="ns-prof-row ${isSel ? "is-selected" : ""}" data-prof-id="${esc(p.id)}">
                    ${p.iconName
                      ? `<img class="ns-prof-icon" src="${iconUrl(icon)}" data-pz-icon alt="" />`
                      : `<div class="ns-prof-icon" style="display:flex;align-items:center;justify-content:center;color:#94a3b8;font-weight:700;">?</div>`
                    }
                    <span class="ns-prof-name">${esc(p.label)}</span>
                    ${costTxt ? `<span class="ns-prof-cost ${costCls}">${costTxt}</span>` : ""}
                  </button>
                `;
              }).join("")}
            </div>
          </div>

          <!-- Coluna 2: Traços Disponíveis -->
          <div class="ns-pz-col">
            <div class="ns-pz-col-heading">
              <span>Traços Disponíveis</span>
              <input type="text" id="nsTraitSearch" class="ns-input" style="width:165px; padding:4px 9px; font-size:12px;" placeholder="Filtrar traços..." value="${esc(state.step2Search)}" />
            </div>
            <div class="ns-pz-subhead"><span>Descrição</span><span>Custo</span></div>
            <div class="ns-pz-listbox ns-trait-list" id="nsTraitPosList">
              ${positiveAvail.map((t) => {
                const isSel = normKey(state.step2SelectedAvailPos) === normKey(t.id);
                return `
                  <button type="button" class="ns-trait-row is-positive ${isSel ? "is-selected" : ""}" data-pos-trait="${esc(t.id)}">
                    <img class="ns-trait-icon" src="${iconUrl(t.iconName)}" data-pz-icon alt="" />
                    <span class="ns-trait-label">${esc(t.label)}</span>
                    <span class="ns-trait-cost">-${t.cost}</span>
                  </button>
                `;
              }).join("") || '<div style="padding:12px; color:#64748b; font-size:12px;">Nenhum traço positivo disponível.</div>'}
            </div>
            <div class="ns-trait-action-row">
              <button type="button" class="ns-btn ns-btn-sm" id="nsBtnAddPosTrait" ${state.step2SelectedAvailPos ? "" : "disabled"}>Adicionar Traço &gt;</button>
            </div>
            <div class="ns-pz-listbox ns-trait-list" id="nsTraitNegList">
              ${negativeAvail.map((t) => {
                const isSel = normKey(state.step2SelectedAvailNeg) === normKey(t.id);
                return `
                  <button type="button" class="ns-trait-row is-negative ${isSel ? "is-selected" : ""}" data-neg-trait="${esc(t.id)}">
                    <img class="ns-trait-icon" src="${iconUrl(t.iconName)}" data-pz-icon alt="" />
                    <span class="ns-trait-label">${esc(t.label)}</span>
                    <span class="ns-trait-cost">+${Math.abs(t.cost)}</span>
                  </button>
                `;
              }).join("") || '<div style="padding:12px; color:#64748b; font-size:12px;">Nenhum traço negativo disponível.</div>'}
            </div>
            <div class="ns-trait-action-row">
              <button type="button" class="ns-btn ns-btn-sm" id="nsBtnAddNegTrait" ${state.step2SelectedAvailNeg ? "" : "disabled"}>Adicionar Traço &gt;</button>
            </div>
          </div>

          <!-- Coluna 3: Traços Escolhidos & Habilidades Principais -->
          <div class="ns-pz-col">
            <div class="ns-pz-col-heading"><span>Traços Escolhidos</span></div>
            <div class="ns-pz-subhead"><span>Descrição</span><span>Custo</span></div>
            <div class="ns-pz-listbox ns-trait-chosen-list" id="nsTraitChosenList">
              ${chosenDisplay.map(({ trait, isFree }) => {
                const isSel = normKey(state.step2SelectedChosen) === normKey(trait.id);
                const cls = isFree ? "is-free" : (trait.cost > 0 ? "is-positive" : "is-negative");
                const costTxt = isFree ? "" : (trait.cost > 0 ? `-${trait.cost}` : `+${Math.abs(trait.cost)}`);
                return `
                  <button type="button" class="ns-trait-row ${cls} ${isSel ? "is-selected" : ""}" data-chosen-trait="${esc(trait.id)}" data-is-free="${isFree ? "1" : "0"}">
                    <img class="ns-trait-icon" src="${iconUrl(trait.iconName)}" data-pz-icon alt="" />
                    <span class="ns-trait-label">${esc(trait.label)}</span>
                    <span class="ns-trait-cost">${costTxt}</span>
                  </button>
                `;
              }).join("") || '<div style="padding:12px; color:#64748b; font-size:12px;">Nenhum traço selecionado.</div>'}
            </div>
            <div class="ns-trait-action-row is-left">
              <button type="button" class="ns-btn ns-btn-sm" id="nsBtnRemoveTrait" ${canRemoveSelected ? "" : "disabled"}>&lt; Remover Traço</button>
            </div>
            <div class="ns-pz-col-heading" style="margin-top:2px;"><span>Habilidades e multiplicador de XP</span></div>
            <div class="ns-skill-scale-note">Base do cálculo: 0,25× XP no jogo = 1,00× aqui</div>
            <div class="ns-pz-listbox ns-skills-list">
              ${majorSkills.filter((sk) => sk.xpMultiplier !== 1).map((sk) => `
                <div class="ns-skill-row">
                  <span class="ns-skill-name">${esc(sk.label)}</span>
                  <div class="ns-skill-segments" title="Nível ${sk.level}/10">
                    ${Array.from({ length: 10 }, (_, idx) => `<span class="ns-skill-seg ${idx < sk.level ? "is-filled" : ""}"></span>`).join("")}
                  </div>
                  <span class="ns-skill-pct" title="${esc(sk.xpMultiplierTitle)}">${esc(sk.xpMultiplierLabel)}</span>
                </div>
              `).join("")}
            </div>
          </div>
        </div>

        <div class="ns-trait-inspector" id="nsTraitInspector">
          ${formatInspectorHtml(state.step2InspectItem || { kind: "prof", item: eff.prof })}
        </div>

        ${state.step2Notice ? `<div class="ns-alert ns-alert-${state.step2Notice.type}" style="margin-top:12px;"><span>${esc(state.step2Notice.text)}</span></div>` : ""}
      </div>

      <div class="ns-wizard-footer">
        <div class="ns-footer-left">
          <button type="button" class="ns-btn" id="nsBtnStep2Back">&larr; Voltar</button>
          <button type="button" class="ns-btn" id="nsBtnStep2Reset">Redefinir Traços</button>
          <button type="button" class="ns-btn" id="nsBtnStep2Random">Aleatório</button>
        </div>
        <div class="ns-footer-right">
          <div class="ns-points-display ${eff.points >= 0 ? "is-valid" : "is-negative"}">
            <span>Pontos Disponíveis:</span>
            <span>${eff.points}</span>
          </div>
          <button type="button" class="ns-btn ns-btn-primary" id="nsBtnStep2Next">Avançar &rarr;</button>
        </div>
      </div>
    `;

    if (savedListScrollTops) {
      container.querySelectorAll(".ns-pz-listbox").forEach((list, index) => {
        list.scrollTop = savedListScrollTops[index] ?? 0;
      });
    }

    bindWizardTopBar(container);
    bindFallbackImgError(container);

    const updateInspector = (inspectObj) => {
      state.step2InspectItem = inspectObj;
      const box = container.querySelector("#nsTraitInspector");
      if (box) box.innerHTML = formatInspectorHtml(inspectObj);
    };

    container.querySelector("#nsTraitSearch")?.addEventListener("input", (e) => {
      state.step2Search = e.target.value;
      const pos = e.target.selectionStart;
      renderScreenProfession(container);
      const nextInp = container.querySelector("#nsTraitSearch");
      if (nextInp) {
        nextInp.focus();
        try { nextInp.setSelectionRange(pos, pos); } catch {}
      }
    });

    container.querySelectorAll("[data-prof-id]").forEach((btn) => {
      const pid = btn.dataset.profId;
      btn.addEventListener("mouseenter", () => {
        const p = findProfessionByIdOrLabel(pid);
        if (p) updateInspector({ kind: "prof", item: p });
      });
      btn.addEventListener("click", () => {
        applyProfessionSelection(pid);
        state.step2InspectItem = { kind: "prof", item: findProfessionByIdOrLabel(pid) };
        renderScreenProfession(container, true);
      });
    });

    container.querySelectorAll("[data-pos-trait]").forEach((btn) => {
      const tid = btn.dataset.posTrait;
      btn.addEventListener("mouseenter", () => {
        const t = findTrait(tid);
        if (t) updateInspector({ kind: "trait", item: t });
      });
      btn.addEventListener("click", () => {
        state.step2SelectedAvailPos = tid;
        state.step2SelectedAvailNeg = null;
        state.step2InspectItem = { kind: "trait", item: findTrait(tid) };
        renderScreenProfession(container, true);
      });
      btn.addEventListener("dblclick", () => {
        addTraitToDraft(tid);
        renderScreenProfession(container);
      });
    });

    container.querySelectorAll("[data-neg-trait]").forEach((btn) => {
      const tid = btn.dataset.negTrait;
      btn.addEventListener("mouseenter", () => {
        const t = findTrait(tid);
        if (t) updateInspector({ kind: "trait", item: t });
      });
      btn.addEventListener("click", () => {
        state.step2SelectedAvailNeg = tid;
        state.step2SelectedAvailPos = null;
        state.step2InspectItem = { kind: "trait", item: findTrait(tid) };
        renderScreenProfession(container, true);
      });
      btn.addEventListener("dblclick", () => {
        addTraitToDraft(tid);
        renderScreenProfession(container);
      });
    });

    container.querySelectorAll("[data-chosen-trait]").forEach((btn) => {
      const tid = btn.dataset.chosenTrait;
      const isFree = btn.dataset.isFree === "1";
      btn.addEventListener("mouseenter", () => {
        const t = findTrait(tid);
        if (t) updateInspector({ kind: "trait", item: t });
      });
      btn.addEventListener("click", () => {
        state.step2SelectedChosen = tid;
        state.step2InspectItem = { kind: "trait", item: findTrait(tid) };
        renderScreenProfession(container, true);
      });
      btn.addEventListener("dblclick", () => {
        if (!isFree) {
          removeTraitFromDraft(tid);
          renderScreenProfession(container);
        }
      });
    });

    container.querySelector("#nsBtnAddPosTrait")?.addEventListener("click", () => {
      if (state.step2SelectedAvailPos) {
        addTraitToDraft(state.step2SelectedAvailPos);
        renderScreenProfession(container);
      }
    });
    container.querySelector("#nsBtnAddNegTrait")?.addEventListener("click", () => {
      if (state.step2SelectedAvailNeg) {
        addTraitToDraft(state.step2SelectedAvailNeg);
        renderScreenProfession(container);
      }
    });
    container.querySelector("#nsBtnRemoveTrait")?.addEventListener("click", () => {
      if (state.step2SelectedChosen) {
        removeTraitFromDraft(state.step2SelectedChosen);
        renderScreenProfession(container);
      }
    });

    container.querySelector("#nsBtnStep2Back")?.addEventListener("click", () => navigateToScreen(1));
    container.querySelector("#nsBtnStep2Reset")?.addEventListener("click", () => {
      state.draft.traits = [];
      applyProfessionSelection("unemployed");
      state.step2Notice = null;
      renderScreenProfession(container);
    });
    container.querySelector("#nsBtnStep2Random")?.addEventListener("click", () => {
      randomizeProfessionAndTraits();
      state.step2Notice = null;
      renderScreenProfession(container);
    });
    container.querySelector("#nsBtnStep2Next")?.addEventListener("click", () => {
      const check = computeEffectiveTraitsState(state.draft.professionId, state.draft.traits);
      if (check.points < 0) {
        state.step2Notice = {
          type: "error",
          text: `Pontos Disponíveis negativos (${check.points}). Adicione traços negativos ou remova traços positivos antes de avançar.`
        };
        renderScreenProfession(container);
        return;
      }
      if (!state.step3ClothesTouched || Object.keys(state.draft.visual.clothing || {}).length === 0) {
        state.draft.visual.clothing = buildRandomOutfitForDraft(state.draft);
      }
      state.step2Notice = null;
      navigateToScreen(3);
    });
  }

  /* --------------------------------------------------------------------------
   * 13. TELA 3: Aparência 3D e Vestuário (Etapa 3)
   * -------------------------------------------------------------------------- */

  function findPoseAnimationId(poseKey) {
    const pose = POSE_OPTIONS.find((p) => p.key === poseKey) || POSE_OPTIONS[0];
    const anims = state.animationsCatalog || [];
    for (const pat of pose.patterns) {
      const match = anims.find((a) => normKey(a.id).includes(pat) || normKey(a.name).includes(pat));
      if (match) return match.id;
    }
    return `Bob/Bob_${poseKey.charAt(0).toUpperCase()}${poseKey.slice(1)}`;
  }

  function updateViewportAppearance() {
    const ctrl = state.viewportCtrl;
    if (!ctrl || !state.draft) return;
    const vis3d = buildVisualFor3D(state.draft);
    try {
      if (typeof ctrl.updateAppearance === "function") {
        ctrl.updateAppearance(vis3d, state.draft.gender, state.catalog);
      } else if (typeof ctrl.update === "function") {
        ctrl.update({ ...state.draft, visual: vis3d }, state.catalog);
      } else if (typeof ctrl.setNpc === "function") {
        ctrl.setNpc({ ...state.draft, visual: vis3d }, state.catalog);
      } else if (typeof ctrl.setAppearance === "function") {
        ctrl.setAppearance(vis3d, vis3d.clothing, state.draft.gender);
      }
    } catch {}
  }

  async function mountAppearanceViewport(container) {
    disposeViewport3D();
    const box = container.querySelector("#nsViewport3d");
    const fallback = container.querySelector("#nsViewportFallback");
    if (!box) return;

    if (!window.NpcStudio3D || typeof window.NpcStudio3D.createViewport !== "function") {
      if (fallback) fallback.style.display = "flex";
      return;
    }

    try {
      const animId = findPoseAnimationId(state.step3PoseKey);
      const vis3d = buildVisualFor3D(state.draft);
      const ctrl = await Promise.resolve(window.NpcStudio3D.createViewport(box, {
        visual: vis3d,
        gender: state.draft.gender,
        catalog: state.catalog,
        pose: state.step3PoseKey,
        animationId: animId
      }));
      if (state.screen !== 3 || !document.body.contains(box)) {
        ctrl?.dispose?.();
        ctrl?.destroy?.();
        return;
      }
      state.viewportCtrl = ctrl;
      if (fallback && ctrl) fallback.style.display = "none";

      ctrl?.updateAppearance?.(vis3d, state.draft.gender, state.catalog);
      ctrl?.setPose?.(animId);

      if (window.ResizeObserver) {
        state.viewportResizeObserver = new ResizeObserver(() => {
          state.viewportCtrl?.resize?.();
        });
        state.viewportResizeObserver.observe(box);
      }
    } catch {
      if (fallback) fallback.style.display = "flex";
    }
  }

  function renderScreenAppearance(container) {
    const d = state.draft;
    const vis = d.visual;
    if (!state.step3ClothesTouched && Object.keys(vis.clothing || {}).length === 0) {
      vis.clothing = buildRandomOutfitForDraft(d);
    }
    const cat = state.catalog || buildCatalogFromApi(null);
    const isMale = d.gender === "male";
    const hairList = isMale ? cat.hairStyles.male : cat.hairStyles.female;
    const voiceList = state.voices.includes(d.kokoroVoice) ? state.voices : [d.kokoroVoice, ...state.voices].filter(Boolean);
    const pzVoiceChoices = (cat.voiceStyles || []).filter((vs) => !vs.gender || normKey(vs.gender) === d.gender);
    const effectivePzVoices = pzVoiceChoices.length > 0 ? pzVoiceChoices : (cat.voiceStyles || []);
    const clothingSlots = getClothingSlotItemsAndDefs(d.gender, d.professionId, d.traits, d.freeTraits, state.step3ShowAllSlots);

    container.innerHTML = `
      ${renderWizardTopBar(3)}
      <div class="ns-panel">
        <div class="ns-appearance-header">
          <div class="ns-pz-title" style="margin-bottom:0; text-align:left;">PERSONALIZAR PERSONAGEM</div>
          <div class="ns-identity-readonly-badge">
            <strong>${esc(d.fullname)}</strong>
            <span>&middot;</span>
            <span>${isMale ? "Masculino" : "Feminino"}</span>
            <span>&middot;</span>
            <span>${d.age} anos</span>
            <span>&middot;</span>
            <span style="color:#7dd3fc;">${esc(d.profession)}</span>
          </div>
        </div>

        <div class="ns-appearance-layout">
          <!-- Coluna Esquerda: Corpo, Voz, Cabelo, Barba -->
          <div class="ns-appear-col">
            <div>
              <div class="ns-section-divider">Corpo</div>
              <div class="ns-appear-row">
                <span class="ns-appear-row-label">Cor da Pele</span>
                <div class="ns-skin-swatches">
                  ${cat.skinColors.map((sc, idx) => `
                    <button type="button" class="ns-swatch-btn ${vis.skinIndex === idx ? "is-active" : ""}" data-skin-idx="${idx}" style="background:${rgbObjToCss(sc)};" aria-label="Tom de pele ${idx + 1}"></button>
                  `).join("")}
                </div>
              </div>
              ${isMale ? `
                <div class="ns-appear-row">
                  <span class="ns-appear-row-label">Pelos no Peito</span>
                  <label class="ns-checkbox-row"><input type="checkbox" id="nsChestHair" ${vis.chestHair ? "checked" : ""} /> <span>Sim</span></label>
                </div>
              ` : ""}
            </div>

            <div>
              <div class="ns-section-divider">Voz</div>
              <div class="ns-appear-row">
                <span class="ns-appear-row-label">Tipo de Voz</span>
                <select id="nsVoiceType" class="ns-select">
                  ${voiceList.map((v) => `<option value="${esc(v)}" ${v === d.kokoroVoice ? "selected" : ""}>${esc(formatVoiceLabel(v, state.voiceProvider))}</option>`).join("")}
                </select>
              </div>
              ${effectivePzVoices.length > 0 ? `
                <div class="ns-appear-row">
                  <span class="ns-appear-row-label">Voz PZ</span>
                  <select id="nsPzVoiceStyle" class="ns-select">
                    <option value="">Padrão</option>
                    ${effectivePzVoices.map((vs) => {
                      const vid = typeof vs === "string" ? vs : (vs.id || vs.name || "");
                      const vlbl = typeof vs === "string" ? vs : (vs.label || vs.name || vid);
                      return `<option value="${esc(vid)}" ${normKey(vis.pzVoice) === normKey(vid) ? "selected" : ""}>${esc(vlbl)}</option>`;
                    }).join("")}
                  </select>
                </div>
              ` : ""}
              <div class="ns-appear-row">
                <span class="ns-appear-row-label">Tom de Voz</span>
                <div class="ns-pitch-row">
                  <input type="range" id="nsVoicePitch" min="0.75" max="1.35" step="0.01" value="${(Number(d.pitchFactor) || 1.0).toFixed(2)}" />
                  <span class="ns-pitch-val" id="nsVoicePitchVal">${(Number(d.pitchFactor) || 1.0).toFixed(2)}&times;</span>
                </div>
              </div>
              <div class="ns-appear-row">
                <span></span>
                <button type="button" class="ns-btn ns-btn-sm" id="nsBtnTestVoice">Prévia de Voz</button>
              </div>
            </div>

            <div>
              <div class="ns-section-divider">Cabelo</div>
              <div class="ns-appear-row">
                <span class="ns-appear-row-label">Tipo de Cabelo</span>
                <select id="nsHairType" class="ns-select">
                  ${hairList.map((h) => `<option value="${esc(h.id)}" ${normKey(h.id) === normKey(vis.hairModel) ? "selected" : ""}>${esc(h.label)}</option>`).join("")}
                </select>
              </div>
              <div class="ns-appear-row">
                <span class="ns-appear-row-label">Cor</span>
                <div style="display:flex; align-items:center; gap:8px;">
                  <button type="button" class="ns-color-square-btn" id="nsBtnHairColor" style="background:${rgbObjToCss(vis.hairColor)};" aria-label="Escolher cor do cabelo"></button>
                  <span style="font-size:11.5px; color:#94a3b8;">20 cores PZ</span>
                </div>
              </div>
              <div class="ns-appear-row">
                <span class="ns-appear-row-label">Barba por Fazer</span>
                <label class="ns-checkbox-row"><input type="checkbox" id="nsHairStubble" ${vis.hairStubble ? "checked" : ""} /> <span>Cabelo raspado</span></label>
              </div>
            </div>

            ${isMale ? `
              <div>
                <div class="ns-section-divider">Barba</div>
                <div class="ns-appear-row">
                  <span class="ns-appear-row-label">Barba</span>
                  <select id="nsBeardType" class="ns-select">
                    ${cat.beardStyles.map((b) => `<option value="${esc(b.id)}" ${normKey(b.id) === normKey(vis.beardModel) ? "selected" : ""}>${esc(b.label)}</option>`).join("")}
                  </select>
                </div>
                <div class="ns-appear-row">
                  <span class="ns-appear-row-label">Barba por Fazer</span>
                  <label class="ns-checkbox-row"><input type="checkbox" id="nsBeardStubble" ${vis.beardStubble ? "checked" : ""} /> <span>Sim</span></label>
                </div>
              </div>
            ` : ""}
          </div>

          <!-- Coluna Centro: Viewport 3D -->
          <div class="ns-viewport-col">
            <div class="ns-viewport-box" id="nsViewport3d">
              <div class="ns-viewport-fallback" id="nsViewportFallback">
                ${renderSilhouetteSvg(d.gender)}
                <strong>Prévia 3D do Personagem</strong>
                <span>Arraste para girar quando o módulo 3D estiver carregado.</span>
              </div>
            </div>
            <div class="ns-viewport-controls">
              <button type="button" class="ns-btn ns-btn-sm" id="nsBtnRotateLeft" title="Girar à esquerda">&lt;</button>
              <select id="nsPoseSelect" class="ns-select" style="padding:7px 10px; font-size:12.5px;">
                ${POSE_OPTIONS.map((p) => `<option value="${p.key}" ${state.step3PoseKey === p.key ? "selected" : ""}>Pose: ${esc(p.label)}</option>`).join("")}
              </select>
              <button type="button" class="ns-btn ns-btn-sm" id="nsBtnRotateRight" title="Girar à direita">&gt;</button>
            </div>
          </div>

          <!-- Coluna Direita: Vestuário -->
          <div class="ns-appear-col">
            <div>
              <div class="ns-section-divider" style="display:flex; justify-content:space-between; align-items:center;">
                <span>Vestuário</span>
              </div>
              <label class="ns-checkbox-row" style="margin-bottom:12px; font-size:12px; color:#7dd3fc;">
                <input type="checkbox" id="nsShowAllSlots" ${state.step3ShowAllSlots ? "checked" : ""} />
                <span>Mostrar mais slots (Jaqueta, Suéter, Mochila...)</span>
              </label>

              ${clothingSlots.map((sl) => {
                const curCfg = vis.clothing?.[sl.slot] || null;
                const curFt = curCfg?.fullType || "";
                const curMeta = curFt ? getItemMeta(curFt) : null;
                const showTint = Boolean(curFt && (curMeta?.allowRandomTint || curCfg?.tint));
                const texChoices = curMeta?.textureChoices?.length > 1 ? curMeta.textureChoices : (curMeta?.baseTextures?.length > 1 ? curMeta.baseTextures : []);
                return `
                  <div class="ns-clothing-slot-row" data-slot-row="${esc(sl.slot)}">
                    <span class="ns-appear-row-label" title="${esc(sl.slot)}">${esc(sl.label)}</span>
                    <select class="ns-select" data-slot-select="${esc(sl.slot)}">
                      <option value="">Nenhum</option>
                      ${sl.options.map((opt) => `<option value="${esc(opt.fullType)}" ${opt.fullType === curFt ? "selected" : ""}>${esc(opt.label)}</option>`).join("")}
                    </select>
                    ${showTint
                      ? `<button type="button" class="ns-color-square-btn" data-slot-color="${esc(sl.slot)}" style="background:${rgbObjToCss(curCfg?.tint || { r: 1, g: 1, b: 1 })};" title="Cor da peça"></button>`
                      : '<span style="width:30px;"></span>'
                    }
                    ${texChoices.length > 1
                      ? `<select class="ns-select ns-clothing-tex-select" data-slot-tex="${esc(sl.slot)}">
                          ${texChoices.map((_, i) => `<option value="${i}" ${Number(curCfg?.textureChoice ?? 0) === i ? "selected" : ""}>Tipo ${i + 1}</option>`).join("")}
                        </select>`
                      : ""
                    }
                  </div>
                `;
              }).join("")}
            </div>
          </div>
        </div>

        ${state.step3Notice ? `<div class="ns-alert ns-alert-${state.step3Notice.type}" style="margin-top:12px;"><span>${esc(state.step3Notice.text)}</span></div>` : ""}
      </div>

      <div class="ns-wizard-footer">
        <div class="ns-footer-left">
          <button type="button" class="ns-btn" id="nsBtnStep3Back">&larr; Voltar</button>
          <button type="button" class="ns-btn" id="nsBtnStep3Random">Aleatório</button>
        </div>
        <div class="ns-footer-right">
          <button type="button" class="ns-btn ns-btn-primary" id="nsBtnStep3Next">Avançar &rarr;</button>
        </div>
      </div>
    `;

    bindWizardTopBar(container);
    mountAppearanceViewport(container);

    // Eventos Corpo / Voz / Cabelo / Barba
    container.querySelectorAll("[data-skin-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.skinIdx);
        vis.skinIndex = idx;
        vis.skinColor = { ...cat.skinColors[idx] };
        container.querySelectorAll("[data-skin-idx]").forEach((b) => b.classList.toggle("is-active", Number(b.dataset.skinIdx) === idx));
        updateViewportAppearance();
      });
    });

    container.querySelector("#nsChestHair")?.addEventListener("change", (e) => {
      vis.chestHair = e.target.checked;
      updateViewportAppearance();
    });

    container.querySelector("#nsVoiceType")?.addEventListener("change", (e) => {
      d.voice = e.target.value;
      d.kokoroVoice = e.target.value;
    });

    container.querySelector("#nsPzVoiceStyle")?.addEventListener("change", (e) => {
      vis.pzVoice = e.target.value;
    });

    container.querySelector("#nsVoicePitch")?.addEventListener("input", (e) => {
      d.pitchFactor = Number(e.target.value) || 1.0;
      vis.pzVoicePitch = d.pitchFactor;
      const lbl = container.querySelector("#nsVoicePitchVal");
      if (lbl) lbl.innerHTML = `${d.pitchFactor.toFixed(2)}&times;`;
    });

    container.querySelector("#nsBtnTestVoice")?.addEventListener("click", async () => {
      const btn = container.querySelector("#nsBtnTestVoice");
      if (btn) { btn.disabled = true; btn.textContent = "Sintetizando..."; }
      state.step3Notice = { type: "info", text: `Testando voz "${d.kokoroVoice}" (pitch ${(Number(d.pitchFactor) || 1).toFixed(2)}×)...` };
      renderAlertInPlace(container, state.step3Notice);
      try {
        const chosenVoice = d.voice || d.kokoroVoice;
        const res = await ApiClient.postJson("/api/test-voice", {
          text: d.greeting || `Olá, meu nome é ${d.fullname}. Estou tentando sobreviver em Knox County.`,
          voice: chosenVoice,
          mode: "FACE_TO_FACE",
          pitch: Number(d.pitchFactor) || 1.0,
          speed: Number(d.speed) || 1.0
        });
        state.step3Notice = res?.success
          ? { type: "success", text: `Prévia reproduzida (${res.voice?.durationSec || "?"}s via ${res.voice?.ttsSource || state.voiceProvider}).` }
          : { type: "error", text: res?.error || "Falha ao reproduzir prévia de voz." };
      } catch (err) {
        state.step3Notice = { type: "error", text: `Erro na prévia de voz: ${err.message}` };
      }
      if (btn) { btn.disabled = false; btn.textContent = "Prévia de Voz"; }
      renderAlertInPlace(container, state.step3Notice);
    });

    container.querySelector("#nsHairType")?.addEventListener("change", (e) => {
      vis.hairModel = e.target.value;
      updateViewportAppearance();
    });

    container.querySelector("#nsBtnHairColor")?.addEventListener("click", (e) => {
      openColorPopover(e.currentTarget, {
        title: "Cor do Cabelo",
        mode: "palette",
        palette: cat.hairColors,
        color: vis.hairColor,
        onChange: (picked) => {
          vis.hairColor = picked;
          if (isMale) vis.beardColor = { ...picked };
          const sq = container.querySelector("#nsBtnHairColor");
          if (sq) sq.style.background = rgbObjToCss(picked);
          updateViewportAppearance();
        }
      });
    });

    container.querySelector("#nsHairStubble")?.addEventListener("change", (e) => {
      vis.hairStubble = e.target.checked;
      updateViewportAppearance();
    });

    container.querySelector("#nsBeardType")?.addEventListener("change", (e) => {
      vis.beardModel = e.target.value;
      updateViewportAppearance();
    });

    container.querySelector("#nsBeardStubble")?.addEventListener("change", (e) => {
      vis.beardStubble = e.target.checked;
      updateViewportAppearance();
    });

    // Eventos 3D
    container.querySelector("#nsBtnRotateLeft")?.addEventListener("click", () => {
      if (typeof state.viewportCtrl?.rotateBy === "function") state.viewportCtrl.rotateBy(-Math.PI / 6);
      else if (typeof state.viewportCtrl?.rotate === "function") state.viewportCtrl.rotate(-Math.PI / 6);
      else state.viewportCtrl?.rotateLeft?.();
    });
    container.querySelector("#nsBtnRotateRight")?.addEventListener("click", () => {
      if (typeof state.viewportCtrl?.rotateBy === "function") state.viewportCtrl.rotateBy(Math.PI / 6);
      else if (typeof state.viewportCtrl?.rotate === "function") state.viewportCtrl.rotate(Math.PI / 6);
      else state.viewportCtrl?.rotateRight?.();
    });
    container.querySelector("#nsPoseSelect")?.addEventListener("change", (e) => {
      state.step3PoseKey = e.target.value;
      const animId = findPoseAnimationId(state.step3PoseKey);
      if (typeof state.viewportCtrl?.setPose === "function") state.viewportCtrl.setPose(animId);
      else if (typeof state.viewportCtrl?.setAnimation === "function") state.viewportCtrl.setAnimation(animId);
    });

    // Eventos Vestuário
    container.querySelector("#nsShowAllSlots")?.addEventListener("change", (e) => {
      state.step3ShowAllSlots = e.target.checked;
      renderScreenAppearance(container);
    });

    container.querySelectorAll("[data-slot-select]").forEach((sel) => {
      sel.addEventListener("change", () => {
        const slot = sel.dataset.slotSelect;
        const ft = sel.value;
        state.step3ClothesTouched = true;
        if (!vis.clothing) vis.clothing = {};
        if (!ft) {
          delete vis.clothing[slot];
        } else {
          const meta = getItemMeta(ft);
          vis.clothing[slot] = {
            fullType: ft,
            slot,
            tint: meta?.allowRandomTint ? { r: 1, g: 1, b: 1 } : null,
            textureChoice: 0,
            baseTexture: null
          };
          applySlotMutualExclusions(vis.clothing, slot);
        }
        renderScreenAppearance(container);
      });
    });

    container.querySelectorAll("[data-slot-color]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        const slot = btn.dataset.slotColor;
        const cur = vis.clothing?.[slot]?.tint || { r: 1, g: 1, b: 1 };
        openColorPopover(e.currentTarget, {
          title: `Cor: ${SLOT_LABELS_PT[slot] || slot}`,
          mode: "hsb",
          color: cur,
          onChange: (picked) => {
            if (!vis.clothing?.[slot]) return;
            state.step3ClothesTouched = true;
            vis.clothing[slot].tint = picked;
            btn.style.background = rgbObjToCss(picked);
            updateViewportAppearance();
          }
        });
      });
    });

    container.querySelectorAll("[data-slot-tex]").forEach((sel) => {
      sel.addEventListener("change", () => {
        const slot = sel.dataset.slotTex;
        if (!vis.clothing?.[slot]) return;
        state.step3ClothesTouched = true;
        const idx = Number(sel.value) || 0;
        const meta = getItemMeta(vis.clothing[slot].fullType);
        vis.clothing[slot].textureChoice = idx;
        if (Array.isArray(meta?.baseTextures) && meta.baseTextures.length > 1 && !(Array.isArray(meta?.textureChoices) && meta.textureChoices.length > 1)) {
          vis.clothing[slot].baseTexture = meta.baseTextures[idx] ?? null;
        } else {
          vis.clothing[slot].baseTexture = null;
        }
        updateViewportAppearance();
      });
    });

    // Footer Etapa 3
    container.querySelector("#nsBtnStep3Back")?.addEventListener("click", () => navigateToScreen(2));
    container.querySelector("#nsBtnStep3Random")?.addEventListener("click", () => {
      vis.skinIndex = randInt(0, cat.skinColors.length - 1);
      vis.skinColor = { ...cat.skinColors[vis.skinIndex] };
      vis.hairModel = pickRandom(hairList)?.id || "";
      vis.hairColor = { ...(pickRandom(cat.hairColors) || PZ_HAIR_COLORS[0]) };
      vis.hairStubble = Math.random() < 0.15;
      if (isMale) {
        vis.chestHair = Math.random() < 0.45;
        vis.beardModel = pickRandom(cat.beardStyles)?.id || "";
        vis.beardColor = { ...vis.hairColor };
        vis.beardStubble = !vis.beardModel && Math.random() < 0.35;
      }
      vis.clothing = buildRandomOutfitForDraft(d);
      state.step3ClothesTouched = true;
      renderScreenAppearance(container);
    });
    container.querySelector("#nsBtnStep3Next")?.addEventListener("click", () => {
      syncClothingToInventory(d);
      state.step3Notice = null;
      navigateToScreen(4);
    });
  }

  function renderAlertInPlace(container, notice) {
    const panel = container.querySelector(".ns-panel");
    if (!panel || !notice) return;
    let alertEl = panel.querySelector(".ns-alert");
    if (!alertEl) {
      alertEl = document.createElement("div");
      alertEl.style.marginTop = "12px";
      panel.appendChild(alertEl);
    }
    alertEl.className = `ns-alert ns-alert-${notice.type}`;
    alertEl.innerHTML = `<span>${esc(notice.text)}</span>`;
  }

  /* --------------------------------------------------------------------------
   * 14. TELA 4: Inventário Inicial & Catálogo Drag-and-Drop (Etapa 4)
   * -------------------------------------------------------------------------- */

  function addItemToInventory(fullType, quantity = 1) {
    const meta = getItemMeta(fullType);
    if (!meta) return;
    const inv = state.draft.startingInventory;
    const isEquippableClothing = meta.filterType === "clothing";
    const existing = inv.find((entry) => entry.fullType === meta.fullType && !entry.tint && !entry.fromAppearanceSlot);

    if (existing && !isEquippableClothing && meta.filterType !== "container") {
      existing.quantity = Math.max(1, (Number(existing.quantity) || 1) + quantity);
    } else {
      inv.push({
        fullType: meta.fullType,
        name: meta.name,
        icon: meta.icon,
        weight: Number(meta.weight ?? 0),
        capacity: Number(meta.capacity ?? 0),
        weightReduction: Number(meta.weightReduction ?? 0),
        conditionMax: Number(meta.conditionMax ?? 10) || 10,
        condition: Number(meta.conditionMax ?? 10) || 10,
        quantity: Math.max(1, quantity),
        equipped: false,
        slot: meta.bodyLocation || meta.canBeEquipped || null,
        itemType: meta.itemType
      });
    }
    triggerWeightRecalc();
  }

  function triggerWeightRecalc() {
    state.step4WeightResult = calculateLocalWeight(state.draft);
    updateInventoryHeaderUi();
    clearTimeout(serverWeightTimer);
    serverWeightTimer = setTimeout(async () => {
      try {
        const res = await ApiClient.postJson("/api/pz/calculate-weight", {
          skills: state.draft.skills,
          strengthLevel: state.draft.skills?.Forca ?? 5,
          items: state.draft.startingInventory
        });
        if (res?.ok && Number.isFinite(Number(res.maxCarry))) {
          state.step4WeightResult = {
            ...state.step4WeightResult,
            baseCarry: Number(res.baseCarry ?? state.step4WeightResult.baseCarry),
            maxCarry: Number(res.maxCarry),
            overloadCarry: Number(res.overloadCarry ?? (Number(res.maxCarry) * 1.5)),
            carriedWeight: Number(res.carryWeight ?? res.carriedWeight ?? res.totalWeight ?? state.step4WeightResult.carriedWeight),
            bestBagName: res.bestBagName ?? state.step4WeightResult.bestBagName,
            bestBagCapacity: res.bestBagCapacity ?? state.step4WeightResult.bestBagCapacity,
            bestBagReduction: res.bestBagReduction ?? state.step4WeightResult.bestBagReduction
          };
          updateInventoryHeaderUi();
        }
      } catch {}
    }, 240);
  }

  function updateInventoryHeaderUi() {
    const w = state.step4WeightResult || calculateLocalWeight(state.draft);
    const ratio = w.maxCarry > 0 ? w.carriedWeight / w.maxCarry : 0;
    const fillClass = ratio > 1.0 ? "is-over" : (ratio >= 0.75 ? "is-warn" : "is-ok");
    const pct = Math.min(100, Math.round(ratio * 100));

    const countEl = document.querySelector("#nsInvCountBadge");
    const weightEl = document.querySelector("#nsInvWeightLabel");
    const fillEl = document.querySelector("#nsInvWeightFill");
    const bagEl = document.querySelector("#nsInvBagLabel");

    if (countEl) countEl.textContent = `${w.totalCount} ${w.totalCount === 1 ? "item" : "itens"}`;
    if (weightEl) {
      weightEl.textContent = `Peso: ${w.carriedWeight.toFixed(1)} / ${w.maxCarry.toFixed(1)} kg`;
      weightEl.title = `Sobrecarga crítica: ${w.overloadCarry.toFixed(1)} kg (Carga base Força=${w.baseCarry} kg)`;
      weightEl.style.color = ratio > 1 ? "#f87171" : (ratio >= 0.75 ? "#fbbf24" : "#34d399");
    }
    if (fillEl) {
      fillEl.style.width = `${pct}%`;
      fillEl.className = `ns-weight-fill ${fillClass}`;
    }
    if (bagEl) {
      bagEl.textContent = w.bestBagName
        ? `Mochila: ${w.bestBagName} (Cap ${w.bestBagCapacity} kg, -${w.bestBagReduction}% peso)`
        : `Sobrecarga: ${w.overloadCarry.toFixed(1)} kg · Roupas vestidas contam 0.3×`;
    }
  }

  function getFilteredCatalogItems() {
    const q = normKey(state.step4CatSearch);
    const cat = state.step4CatCategory;
    return state.items.filter((it) => {
      if (cat !== "all" && it.category !== cat) return false;
      if (q && !normKey(it.name).includes(q) && !normKey(it.fullType).includes(q)) return false;
      return true;
    });
  }

  function renderCatalogItemsMarkup(itemsSlice, viewMode) {
    if (viewMode === "list") {
      return `
        <div class="ns-item-list">
          ${itemsSlice.map((it) => `
            <div class="ns-item-row" draggable="true" data-cat-item="${esc(it.fullType)}">
              <img loading="lazy" src="${iconUrl(it.icon)}" data-pz-icon alt="" />
              <div class="ns-item-row-main">
                <div class="ns-item-row-name">${esc(it.name)}</div>
                <div class="ns-item-row-sub">${esc(it.fullType)} &middot; ${esc(it.category)} &middot; ${it.weight.toFixed(2)} kg</div>
              </div>
              <button type="button" class="ns-btn ns-btn-xs ns-btn-primary" data-cat-add="${esc(it.fullType)}" title="Adicionar ao inventário">+</button>
            </div>
          `).join("")}
        </div>
      `;
    }
    return `
      <div class="ns-item-grid">
        ${itemsSlice.map((it) => `
          <div class="ns-item-tile" draggable="true" data-cat-item="${esc(it.fullType)}">
            <div class="ns-tile-quick-actions">
              <button type="button" class="ns-tile-mini-btn" data-cat-add="${esc(it.fullType)}" title="Adicionar">+</button>
            </div>
            <img loading="lazy" src="${iconUrl(it.icon)}" data-pz-icon alt="" />
            <div class="ns-item-tile-name">${esc(it.name)}</div>
          </div>
        `).join("")}
      </div>
    `;
  }

  function bindCatalogItemsEvents(rootEl, container) {
    bindFallbackImgError(rootEl);
    rootEl.querySelectorAll("[data-cat-item]").forEach((el) => {
      const ft = el.dataset.catItem;
      el.addEventListener("mouseenter", (e) => showItemTooltip(e, ft));
      el.addEventListener("mousemove", (e) => positionItemTooltip(e.clientX, e.clientY));
      el.addEventListener("mouseleave", hideItemTooltip);
      el.addEventListener("mousedown", hideItemTooltip);
      el.addEventListener("dragstart", (e) => {
        hideItemTooltip();
        e.dataTransfer.effectAllowed = "copy";
        e.dataTransfer.setData("application/x-pz-item", JSON.stringify({ fullType: ft }));
        e.dataTransfer.setData("text/plain", ft);
      });
      el.addEventListener("dblclick", (e) => {
        if (e.target.closest("[data-cat-add]")) return;
        addItemToInventory(ft, 1);
        renderInventoryListPane(container);
      });
    });
    rootEl.querySelectorAll("[data-cat-add]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        addItemToInventory(btn.dataset.catAdd, 1);
        renderInventoryListPane(container);
      });
    });
  }

  function renderInventoryListPane(container) {
    const scrollBox = container.querySelector("#nsInvDropZone");
    if (!scrollBox) return;
    const inv = state.draft.startingInventory || [];
    const q = normKey(state.step4InvSearch);
    const filtered = inv
      .map((entry, idx) => ({ entry, idx }))
      .filter(({ entry }) => !q || normKey(entry.name).includes(q) || normKey(entry.fullType).includes(q));

    if (filtered.length === 0) {
      scrollBox.innerHTML = '<div style="padding:32px 16px; text-align:center; color:#64748b; font-size:13px;">Inventário vazio. Arraste itens do catálogo à direita ou dê duplo-clique para adicionar.</div>';
      updateInventoryHeaderUi();
      return;
    }

    if (state.step4InvView === "list") {
      scrollBox.innerHTML = `
        <div class="ns-item-list">
          ${filtered.map(({ entry, idx }) => {
            const meta = getItemMeta(entry.fullType);
            const canEquip = Boolean(entry.slot || meta?.bodyLocation || meta?.canBeEquipped || meta?.filterType === "clothing" || meta?.filterType === "container");
            const unitW = Number(entry.weight ?? meta?.weight ?? 0) || 0;
            const effW = unitW * (entry.equipped ? 0.3 : 1.0);
            const eqLabel = (meta?.filterType === "clothing" || entry.fromAppearanceSlot) ? "VESTIDO · 0.3×" : "EQUIPADO · 0.3×";
            return `
              <div class="ns-item-row ${entry.equipped ? "is-equipped" : ""}" draggable="true" data-inv-idx="${idx}">
                <img src="${iconUrl(entry.icon || meta?.icon)}" data-pz-icon alt="" />
                <div class="ns-item-row-main">
                  <div class="ns-item-row-name">${esc(entry.name || meta?.name || entry.fullType)}</div>
                  <div class="ns-item-row-sub">
                    ${entry.equipped ? `<span style="color:#6ee7b7;font-weight:700;">${eqLabel}</span> · ` : ""}
                    ${(effW * (entry.quantity || 1)).toFixed(2)} kg
                  </div>
                </div>
                ${canEquip ? `<button type="button" class="ns-btn ns-btn-xs" data-inv-equip="${idx}" title="Equipar / Desequipar">${entry.equipped ? "Desequipar" : "Equipar"}</button>` : ""}
                <div class="ns-qty-stepper">
                  <button type="button" class="ns-tile-mini-btn" data-inv-dec="${idx}">-</button>
                  <span>${entry.quantity || 1}</span>
                  <button type="button" class="ns-tile-mini-btn" data-inv-inc="${idx}">+</button>
                </div>
                <button type="button" class="ns-tile-mini-btn is-remove" data-inv-del="${idx}" title="Remover">&times;</button>
              </div>
            `;
          }).join("")}
        </div>
      `;
    } else {
      scrollBox.innerHTML = `
        <div class="ns-item-grid">
          ${filtered.map(({ entry, idx }) => {
            const meta = getItemMeta(entry.fullType);
            const canEquip = Boolean(entry.slot || meta?.bodyLocation || meta?.canBeEquipped || meta?.filterType === "clothing" || meta?.filterType === "container");
            const condMax = Number(entry.conditionMax ?? meta?.conditionMax ?? 0);
            const condPct = condMax > 0 ? Math.max(0, Math.min(100, Math.round(((entry.condition ?? condMax) / condMax) * 100))) : 0;
            const eqLabel = (meta?.filterType === "clothing" || entry.fromAppearanceSlot) ? "VESTIDO · 0.3&times;" : "EQUIPADO · 0.3&times;";
            return `
              <div class="ns-item-tile ${entry.equipped ? "is-equipped" : ""}" draggable="true" data-inv-idx="${idx}">
                ${(entry.quantity || 1) > 1 ? `<span class="ns-item-qty-badge">&times;${entry.quantity}</span>` : ""}
                <div class="ns-tile-quick-actions">
                  ${canEquip ? `<button type="button" class="ns-tile-mini-btn" data-inv-equip="${idx}" title="${entry.equipped ? "Desequipar" : "Equipar"}">${entry.equipped ? "E" : "V"}</button>` : ""}
                  <button type="button" class="ns-tile-mini-btn" data-inv-inc="${idx}" title="Mais 1">+</button>
                  <button type="button" class="ns-tile-mini-btn is-remove" data-inv-del="${idx}" title="Remover">&times;</button>
                </div>
                <img src="${iconUrl(entry.icon || meta?.icon)}" data-pz-icon alt="" />
                <div class="ns-item-tile-name">${esc(entry.name || meta?.name || entry.fullType)}</div>
                ${condMax > 0 ? `<div class="ns-item-cond-bar"><div class="ns-item-cond-fill" style="width:${condPct}%;"></div></div>` : ""}
                ${entry.equipped ? `<div class="ns-item-equipped-pill">${eqLabel}</div>` : ""}
              </div>
            `;
          }).join("")}
        </div>
      `;
    }

    bindFallbackImgError(scrollBox);
    scrollBox.querySelectorAll("[data-inv-idx]").forEach((el) => {
      const idx = Number(el.dataset.invIdx);
      const entry = state.draft.startingInventory[idx];
      if (!entry) return;
      el.addEventListener("mouseenter", (e) => showItemTooltip(e, entry.fullType, entry));
      el.addEventListener("mousemove", (e) => positionItemTooltip(e.clientX, e.clientY));
      el.addEventListener("mouseleave", hideItemTooltip);
      el.addEventListener("mousedown", hideItemTooltip);
      el.addEventListener("dragstart", (e) => {
        hideItemTooltip();
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("application/x-pz-inv-remove", String(idx));
      });
    });

    scrollBox.querySelectorAll("[data-inv-equip]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const entry = state.draft.startingInventory[Number(btn.dataset.invEquip)];
        if (entry) {
          entry.equipped = !entry.equipped;
          triggerWeightRecalc();
          renderInventoryListPane(container);
        }
      });
    });
    scrollBox.querySelectorAll("[data-inv-inc]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const entry = state.draft.startingInventory[Number(btn.dataset.invInc)];
        if (entry) {
          entry.quantity = (Number(entry.quantity) || 1) + 1;
          triggerWeightRecalc();
          renderInventoryListPane(container);
        }
      });
    });
    scrollBox.querySelectorAll("[data-inv-dec]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const idx = Number(btn.dataset.invDec);
        const entry = state.draft.startingInventory[idx];
        if (!entry) return;
        if ((entry.quantity || 1) <= 1) state.draft.startingInventory.splice(idx, 1);
        else entry.quantity -= 1;
        triggerWeightRecalc();
        renderInventoryListPane(container);
      });
    });
    scrollBox.querySelectorAll("[data-inv-del]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const idx = Number(btn.dataset.invDel);
        state.draft.startingInventory.splice(idx, 1);
        triggerWeightRecalc();
        renderInventoryListPane(container);
      });
    });

    updateInventoryHeaderUi();
  }

  function renderCatalogListPane(container) {
    const scrollBox = container.querySelector("#nsCatalogScroll");
    const countLabel = container.querySelector("#nsCatalogCountLabel");
    if (!scrollBox) return;

    if (!state.itemsLoaded) {
      scrollBox.innerHTML = `<div style="padding:36px 16px; text-align:center; color:#94a3b8; font-size:13px;">${state.itemsLoading ? "Carregando catálogo completo de itens do Project Zomboid..." : "Catálogo de itens indisponível no momento (/api/pz/items)."}</div>`;
      if (countLabel) countLabel.textContent = "0 itens";
      return;
    }

    const filtered = getFilteredCatalogItems();
    const limit = Math.min(filtered.length, state.step4CatLimit);
    const slice = filtered.slice(0, limit);
    if (countLabel) countLabel.textContent = `${filtered.length} ${filtered.length === 1 ? "item" : "itens"}`;

    if (slice.length === 0) {
      scrollBox.innerHTML = '<div style="padding:32px 16px; text-align:center; color:#64748b; font-size:13px;">Nenhum item encontrado para esse filtro.</div>';
      return;
    }

    scrollBox.innerHTML = `
      ${renderCatalogItemsMarkup(slice, state.step4CatView)}
      ${limit < filtered.length ? `<div class="ns-catalog-more-bar" id="nsCatalogMoreBar">Exibindo ${limit} de ${filtered.length} itens — role para carregar mais</div>` : ""}
    `;
    bindCatalogItemsEvents(scrollBox, container);
  }

  function renderScreenInventory(container) {
    const d = state.draft;
    state.step4WeightResult = calculateLocalWeight(d);
    if (!state.itemsLoaded && !state.itemsLoading) ensureItemsLoaded();

    const thumbUrl = state.thumbnailCache.get(getThumbnailCacheKey(d)) || "";
    const initials = (d.fullname || "N").trim().slice(0, 2).toUpperCase();

    container.innerHTML = `
      ${renderWizardTopBar(4)}
      <div class="ns-panel">
        <div class="ns-inv-layout">
          <!-- Painel Esquerdo: Inventário do NPC -->
          <div class="ns-inv-pane">
            <div class="ns-inv-header">
              <div class="ns-inv-title-row">
                <div class="ns-inv-npc-badge">
                  <div class="ns-inv-avatar-mini">
                    ${thumbUrl ? `<img src="${thumbUrl}" alt="" />` : `<span>${esc(initials)}</span>`}
                  </div>
                  <div>
                    <div>Inventário Inicial &mdash; ${esc(d.fullname)}</div>
                    <div style="font-size:11.5px; color:#94a3b8; font-weight:500;">Arraste itens do catálogo para equipar/adicionar</div>
                  </div>
                </div>
                <span class="ns-badge" id="nsInvCountBadge">0 itens</span>
              </div>

              <div class="ns-weight-box">
                <div class="ns-weight-labels">
                  <span id="nsInvWeightLabel">Peso: 0.0 / 13.0 kg</span>
                  <span id="nsInvBagLabel" style="font-size:11px; color:#94a3b8;"></span>
                </div>
                <div class="ns-weight-track">
                  <div class="ns-weight-fill is-ok" id="nsInvWeightFill" style="width:0%;"></div>
                </div>
              </div>

              <div class="ns-inv-toolbar">
                <input type="text" id="nsInvSearch" class="ns-input" style="flex:1; min-width:140px; padding:6px 10px; font-size:12.5px;" placeholder="Filtrar no inventário..." value="${esc(state.step4InvSearch)}" />
                <div class="ns-view-toggle">
                  <button type="button" class="${state.step4InvView === "grid" ? "is-active" : ""}" data-inv-view="grid" title="Grade">&#8862;</button>
                  <button type="button" class="${state.step4InvView === "list" ? "is-active" : ""}" data-inv-view="list" title="Lista">&equiv;</button>
                </div>
                <button type="button" class="ns-btn ns-btn-xs" id="nsBtnRestoreClothes">Restaurar apenas roupas iniciais</button>
              </div>
            </div>

            <div class="ns-inv-scroll" id="nsInvDropZone"></div>
          </div>

          <!-- Painel Direito: Catálogo Completo do Jogo -->
          <div class="ns-inv-pane">
            <div class="ns-inv-header">
              <div class="ns-inv-title-row">
                <strong style="font-size:14.5px;">Catálogo de Itens do Jogo</strong>
                <span class="ns-badge" id="nsCatalogCountLabel">${state.items.length} itens</span>
              </div>
              <div class="ns-catalog-filters">
                <input type="text" id="nsCatSearch" class="ns-input" style="padding:7px 10px; font-size:12.5px;" placeholder="Pesquisar item por nome ou ID..." value="${esc(state.step4CatSearch)}" />
                <select id="nsCatCategory" class="ns-select" style="padding:7px 9px; font-size:12px;">
                  <option value="all" ${state.step4CatCategory === "all" ? "selected" : ""}>Todas as categorias</option>
                  ${state.itemCategories.map((c) => `<option value="${esc(c)}" ${state.step4CatCategory === c ? "selected" : ""}>${esc(c)}</option>`).join("")}
                </select>
                <div class="ns-view-toggle">
                  <button type="button" class="${state.step4CatView === "grid" ? "is-active" : ""}" data-cat-view="grid" title="Grade">&#8862;</button>
                  <button type="button" class="${state.step4CatView === "list" ? "is-active" : ""}" data-cat-view="list" title="Lista">&equiv;</button>
                </div>
              </div>
            </div>

            <div class="ns-inv-scroll" id="nsCatalogScroll"></div>
          </div>
        </div>

        ${state.step4Notice ? `<div class="ns-alert ns-alert-${state.step4Notice.type}" style="margin-top:12px;"><span>${esc(state.step4Notice.text)}</span></div>` : ""}
      </div>

      <div class="ns-wizard-footer">
        <div class="ns-footer-left">
          <button type="button" class="ns-btn" id="nsBtnStep4Back">&larr; Voltar</button>
        </div>
        <div class="ns-footer-right">
          <button type="button" class="ns-btn ns-btn-primary" id="nsBtnStep4Next">Avançar &rarr;</button>
        </div>
      </div>
    `;

    bindWizardTopBar(container);
    renderInventoryListPane(container);
    renderCatalogListPane(container);

    // Drag & Drop no inventário
    const dropZone = container.querySelector("#nsInvDropZone");
    dropZone?.addEventListener("dragover", (e) => {
      if (e.dataTransfer.types.includes("application/x-pz-item") || e.dataTransfer.types.includes("text/plain")) {
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        dropZone.classList.add("is-dragover");
      }
    });
    dropZone?.addEventListener("dragleave", () => dropZone.classList.remove("is-dragover"));
    dropZone?.addEventListener("drop", (e) => {
      e.preventDefault();
      dropZone.classList.remove("is-dragover");
      let ft = "";
      try {
        const raw = e.dataTransfer.getData("application/x-pz-item");
        if (raw) ft = JSON.parse(raw).fullType || "";
      } catch {}
      if (!ft) ft = e.dataTransfer.getData("text/plain") || "";
      if (ft) {
        addItemToInventory(ft, 1);
        renderInventoryListPane(container);
      }
    });

    // Arrastar item do inventário para o catálogo remove do inventário
    const catScroll = container.querySelector("#nsCatalogScroll");
    catScroll?.addEventListener("dragover", (e) => {
      if (e.dataTransfer.types.includes("application/x-pz-inv-remove")) {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
      }
    });
    catScroll?.addEventListener("drop", (e) => {
      const idxRaw = e.dataTransfer.getData("application/x-pz-inv-remove");
      if (idxRaw !== "") {
        e.preventDefault();
        const idx = Number(idxRaw);
        if (Number.isInteger(idx) && idx >= 0 && idx < state.draft.startingInventory.length) {
          state.draft.startingInventory.splice(idx, 1);
          triggerWeightRecalc();
          renderInventoryListPane(container);
        }
      }
    });

    // Scroll progressivo para 5.106 itens do catálogo
    catScroll?.addEventListener("scroll", () => {
      if (!state.itemsLoaded) return;
      const nearBottom = catScroll.scrollHeight - catScroll.scrollTop - catScroll.clientHeight < 180;
      if (!nearBottom) return;
      const filtered = getFilteredCatalogItems();
      if (state.step4CatLimit < filtered.length) {
        state.step4CatLimit = Math.min(filtered.length, state.step4CatLimit + 120);
        renderCatalogListPane(container);
      }
    });

    // Controles do painel esquerdo
    container.querySelector("#nsInvSearch")?.addEventListener("input", (e) => {
      state.step4InvSearch = e.target.value;
      renderInventoryListPane(container);
    });
    container.querySelectorAll("[data-inv-view]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.step4InvView = btn.dataset.invView;
        container.querySelectorAll("[data-inv-view]").forEach((b) => b.classList.toggle("is-active", b.dataset.invView === state.step4InvView));
        renderInventoryListPane(container);
      });
    });
    container.querySelector("#nsBtnRestoreClothes")?.addEventListener("click", () => {
      state.draft.startingInventory = [];
      syncClothingToInventory(state.draft);
      triggerWeightRecalc();
      renderInventoryListPane(container);
    });

    // Controles do catálogo direito
    container.querySelector("#nsCatSearch")?.addEventListener("input", (e) => {
      state.step4CatSearch = e.target.value;
      state.step4CatLimit = 120;
      renderCatalogListPane(container);
    });
    container.querySelector("#nsCatCategory")?.addEventListener("change", (e) => {
      state.step4CatCategory = e.target.value;
      state.step4CatLimit = 120;
      renderCatalogListPane(container);
    });
    container.querySelectorAll("[data-cat-view]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.step4CatView = btn.dataset.catView;
        container.querySelectorAll("[data-cat-view]").forEach((b) => b.classList.toggle("is-active", b.dataset.catView === state.step4CatView));
        renderCatalogListPane(container);
      });
    });

    // Footer Etapa 4
    container.querySelector("#nsBtnStep4Back")?.addEventListener("click", () => navigateToScreen(3));
    container.querySelector("#nsBtnStep4Next")?.addEventListener("click", () => navigateToScreen(5));
  }

  /* --------------------------------------------------------------------------
   * 15. TELA 5: Local de Spawn — Mapa Interativo do Project Zomboid (Build 42)
   * -------------------------------------------------------------------------- */

  function disposeSpawnMap() {
    if (state.map.resizeObserver) {
      state.map.resizeObserver.disconnect();
      state.map.resizeObserver = null;
    }
    if (typeof state.map.cleanup === "function") {
      try { state.map.cleanup(); } catch {}
      state.map.cleanup = null;
    }
  }

  function formatSpawnSummaryText(loc) {
    if (!loc || !Number.isFinite(Number(loc.x)) || !Number.isFinite(Number(loc.y))) {
      return "Clique no mapa para marcar um ponto vermelho (X, Y, Z=0).";
    }
    const x = Math.round(Number(loc.x));
    const y = Math.round(Number(loc.y));
    const z = Math.round(Number(loc.z ?? 0));
    const town = loc.town || loc.baseTown || "Knox Country";
    const street = loc.street || "Localização manual";
    const bLabel = loc.buildingLabel || loc.buildingType || "";
    const bNum = loc.houseNumber ? ` #${loc.houseNumber}` : "";
    const extra = bLabel ? ` [${bLabel}${bNum}]` : "";
    return `Ponto Vermelho: X=${x}, Y=${y}, Z=${z} — ${town} · ${street}${extra}`;
  }

  function updateSpawnFloorBadge(container) {
    const z = state.map.z;
    const lbl = container?.querySelector("#nsMapFloorLabel") || document.querySelector("#nsMapFloorLabel");
    if (lbl) {
      lbl.textContent = `Z=${z}`;
      lbl.style.color = z < 0 ? "#22d3ee" : (z > 0 ? "#fbbf24" : "#38bdf8");
    }
  }

  async function loadSpawnFloorRooms(z) {
    const zi = Math.round(Number(z) || 0);
    if (state.map.roomsCache[zi]) return state.map.roomsCache[zi];
    const d = await ApiClient.getJson(`/api/map/floor?z=${zi}`, null);
    if (d?.ok && Array.isArray(d.rooms)) {
      state.map.roomsCache[zi] = d.rooms;
      return d.rooms;
    }
    return [];
  }

  function resetSpawnMapView() {
    const canvas = document.getElementById("nsPzMapCanvas");
    const mapData = state.map.data;
    if (!canvas || !mapData) return;
    const w = canvas.clientWidth || 900;
    const h = canvas.clientHeight || 500;
    const b = mapData.bounds || { minX: 0, minY: 0, maxX: 19800, maxY: 15900 };
    const bw = Math.max(1, b.maxX - b.minX);
    const bh = Math.max(1, b.maxY - b.minY);
    state.map.cam.scale = Math.min(w / bw, h / bh) * 0.92;
    state.map.cam.x = (b.minX + b.maxX) / 2;
    state.map.cam.y = (b.minY + b.maxY) / 2;
    resizeAndDrawSpawnMap();
  }

  function focusSpawnMapOn(wx, wy, zoomScale) {
    state.map.cam.x = Number(wx) || 8500;
    state.map.cam.y = Number(wy) || 8000;
    if (zoomScale) state.map.cam.scale = zoomScale;
    resizeAndDrawSpawnMap();
  }

  async function setSpawnMapFloor(newZ, container, updateMarkerZ = true) {
    const minZ = state.map.zMeta.minZ ?? -17;
    const maxZ = state.map.zMeta.maxZ ?? 27;
    const clamped = Math.max(minZ, Math.min(maxZ, Math.round(newZ)));
    state.map.z = clamped;
    updateSpawnFloorBadge(container);
    await loadSpawnFloorRooms(clamped);
    resizeAndDrawSpawnMap();
    if (updateMarkerZ && state.draft?.spawnLocation && Number.isFinite(Number(state.draft.spawnLocation.x))) {
      await setSpawnMapMarker(state.draft.spawnLocation.x, state.draft.spawnLocation.y, clamped, container);
    }
  }

  async function setSpawnMapMarker(wx, wy, wz = null, container = null) {
    if (!state.draft) return;
    const x = Math.round(wx);
    const y = Math.round(wy);
    const z = wz !== null ? Math.round(Number(wz) || 0) : state.map.z;
    const prev = state.draft.spawnLocation || {};
    state.draft.spawnLocation = {
      ...prev,
      x,
      y,
      z
    };
    const infoEl = container?.querySelector("#nsMapClickedInfo") || document.querySelector("#nsMapClickedInfo");
    if (infoEl) infoEl.textContent = `Ponto Vermelho: X=${x}, Y=${y}, Z=${z} (consultando...)`;
    resizeAndDrawSpawnMap();

    const d = await ApiClient.getJson(`/api/map/describe?x=${x}&y=${y}&z=${z}`, null);
    if (d?.ok && state.draft) {
      state.draft.spawnLocation = {
        town: d.town,
        baseTown: d.baseTown || d.town,
        street: d.street || "",
        x,
        y,
        z,
        buildingType: d.buildingLabel || "Local",
        buildingLabel: d.buildingLabel || "Local",
        houseNumber: d.houseNumber ?? null
      };
      if (d.baseTown || d.town) {
        state.step1City = d.baseTown || d.town;
      }
      if (infoEl) infoEl.textContent = formatSpawnSummaryText(state.draft.spawnLocation);
      resizeAndDrawSpawnMap();
    }
  }

  function resizeAndDrawSpawnMap() {
    const canvas = document.getElementById("nsPzMapCanvas");
    if (!canvas || canvas.offsetParent === null) return;
    const dpr = window.devicePixelRatio || 1;
    const cw = canvas.clientWidth || 900;
    const ch = canvas.clientHeight || 500;
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Fundo Knox Country
    ctx.fillStyle = "#0c1614";
    ctx.fillRect(0, 0, cw, ch);

    const mapData = state.map.data;
    if (!mapData) return;

    const s = state.map.cam.scale;
    const curZ = state.map.z;
    const halfW = (cw / 2) / s;
    const halfH = (ch / 2) / s;
    const vMinX = state.map.cam.x - halfW;
    const vMaxX = state.map.cam.x + halfW;
    const vMinY = state.map.cam.y - halfH;
    const vMaxY = state.map.cam.y + halfH;

    const toSX = (wx) => (wx - state.map.cam.x) * s + cw / 2;
    const toSY = (wy) => (wy - state.map.cam.y) * s + ch / 2;

    // Grade de células (300x300) quando houver zoom médio
    if (s >= 0.08) {
      ctx.strokeStyle = "rgba(255,255,255,0.04)";
      ctx.lineWidth = 1;
      const gx0 = Math.floor(vMinX / 300) * 300;
      const gy0 = Math.floor(vMinY / 300) * 300;
      ctx.beginPath();
      for (let x = gx0; x <= vMaxX; x += 300) {
        const sx = toSX(x);
        ctx.moveTo(sx, 0); ctx.lineTo(sx, ch);
      }
      for (let y = gy0; y <= vMaxY; y += 300) {
        const sy = toSY(y);
        ctx.moveTo(0, sy); ctx.lineTo(cw, sy);
      }
      ctx.stroke();
    }

    // Rios e Água
    ctx.fillStyle = "#153a5b";
    ctx.strokeStyle = "#153a5b";
    ctx.lineWidth = 1;
    for (const poly of (mapData.water || [])) {
      ctx.beginPath();
      for (let i = 0; i < poly.length; i += 2) {
        const sx = toSX(poly[i]);
        const sy = toSY(poly[i + 1]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Ruas locais (streets.xml) em zoom médio/alto
    if (s >= 0.22 && Array.isArray(mapData.streetLines)) {
      ctx.strokeStyle = "rgba(71, 85, 105, 0.55)";
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const st of mapData.streetLines) {
        const pts = st[1];
        if (!pts || pts.length < 4) continue;
        ctx.lineWidth = Math.max(1.2, (st[0] || 8) * s * 0.65);
        ctx.beginPath();
        for (let i = 0; i < pts.length; i += 2) {
          const sx = toSX(pts[i]);
          const sy = toSY(pts[i + 1]);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
      }
    }

    // Estradas e Ferrovias
    for (const r of (mapData.roads || [])) {
      const t = r[0];
      const pts = r[1];
      const isLine = r[2] === 1;
      if (s < 0.05 && t === "l") continue;
      const color = t === "p" ? "#7c5f34" : (t === "r" ? "#475569" : (t === "s" ? "#4b5563" : "#334155"));
      ctx.beginPath();
      for (let i = 0; i < pts.length; i += 2) {
        const sx = toSX(pts[i]);
        const sy = toSY(pts[i + 1]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      if (isLine) {
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1.5, 4 * s);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.stroke();
      } else {
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();
      }
    }

    // Prédios e Residências
    const isGround = curZ === 0;
    const visibleBuildingLabels = [];
    for (const b of (mapData.buildings || [])) {
      const bx = b[0], by = b[1], bw = b[2], bh = b[3], cat = b[4], houseNum = b[5], bKind = b[6];
      if (bx + bw < vMinX || bx > vMaxX || by + bh < vMinY || by > vMaxY) continue;
      const sx = toSX(bx);
      const sy = toSY(by);
      const sw = Math.max(1.4, bw * s);
      const sh = Math.max(1.4, bh * s);
      ctx.fillStyle = isGround
        ? (cat === 0 ? "#d97706" : (cat === 1 ? "#38bdf8" : "#94a3b8"))
        : "rgba(148, 163, 184, 0.14)";
      ctx.fillRect(sx, sy, sw, sh);
      if (houseNum !== undefined && houseNum !== null && s >= 0.85 && sw >= 10 && sh >= 8) {
        const isGar = bKind === "garagem";
        visibleBuildingLabels.push({
          x: sx + sw / 2,
          y: sy + sh / 2 + 3.5,
          num: isGar ? `G${houseNum}` : String(houseNum)
        });
      }
    }

    // Salas e Cômodos do Andar Atual
    const floorRooms = state.map.roomsCache[curZ] || [];
    if (floorRooms.length > 0 && (curZ !== 0 || s >= 0.45)) {
      const roomFill = curZ < 0 ? "rgba(34, 211, 238, 0.55)" : (curZ > 0 ? "rgba(250, 204, 21, 0.52)" : "rgba(251, 191, 36, 0.25)");
      const roomStroke = curZ < 0 ? "#67e8f9" : (curZ > 0 ? "#fde047" : "rgba(255,255,255,0.22)");
      for (const rm of floorRooms) {
        const rx = rm[0], ry = rm[1], rw = rm[2], rh = rm[3];
        if (rx + rw < vMinX || rx > vMaxX || ry + rh < vMinY || ry > vMaxY) continue;
        const sx = toSX(rx);
        const sy = toSY(ry);
        const sw = Math.max(curZ !== 0 ? 4 : 1.5, rw * s);
        const sh = Math.max(curZ !== 0 ? 4 : 1.5, rh * s);
        ctx.fillStyle = roomFill;
        ctx.fillRect(sx, sy, sw, sh);
        if (s >= 0.6) {
          ctx.strokeStyle = roomStroke;
          ctx.lineWidth = 1;
          ctx.strokeRect(sx, sy, sw, sh);
        }
      }
    }

    // Numeração das casas/garagens
    if (visibleBuildingLabels.length > 0) {
      ctx.font = "700 11px JetBrains Mono, monospace";
      ctx.textAlign = "center";
      for (const lbl of visibleBuildingLabels) {
        ctx.lineWidth = 3;
        ctx.strokeStyle = "rgba(2, 6, 23, 0.9)";
        ctx.strokeText(lbl.num, lbl.x, lbl.y);
        ctx.fillStyle = curZ === 0 ? "#ffffff" : (curZ < 0 ? "#67e8f9" : "#fde047");
        ctx.fillText(lbl.num, lbl.x, lbl.y);
      }
    }

    // Nomes de Ruas
    if (s >= 0.45) {
      ctx.font = "11px Outfit, sans-serif";
      ctx.fillStyle = "rgba(226,232,240,0.72)";
      ctx.textAlign = "center";
      for (const st of (mapData.streets || [])) {
        if (st.x < vMinX || st.x > vMaxX || st.y < vMinY || st.y > vMaxY) continue;
        ctx.fillText(st.name, toSX(st.x), toSY(st.y));
      }
    }

    // Nomes das Cidades
    ctx.font = "600 13px Outfit, sans-serif";
    ctx.textAlign = "center";
    for (const t of (mapData.towns || [])) {
      const sx = toSX(t.x);
      const sy = toSY(t.y);
      if (sx < -80 || sx > cw + 80 || sy < -30 || sy > ch + 30) continue;
      ctx.fillStyle = "rgba(0,0,0,0.65)";
      ctx.fillText(t.name, sx + 1, sy + 1);
      ctx.fillStyle = "#f8fafc";
      ctx.fillText(t.name, sx, sy);
    }

    // Marcadores de outros NPCs já salvos
    for (const c of state.characters) {
      if (!c.spawnLocation || (state.draft?.id && c.id === state.draft.id)) continue;
      const sx = toSX(c.spawnLocation.x);
      const sy = toSY(c.spawnLocation.y);
      if (sx < -20 || sx > cw + 20 || sy < -20 || sy > ch + 20) continue;
      const cz = Number(c.spawnLocation.z ?? 0);
      const sameZ = cz === curZ;
      ctx.beginPath();
      ctx.arc(sx, sy, sameZ ? 4.5 : 5, 0, Math.PI * 2);
      ctx.fillStyle = sameZ ? "#34d399" : "#22d3ee";
      ctx.fill();
      ctx.strokeStyle = sameZ ? "#064e3b" : "#ffffff";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      if (!sameZ && s >= 0.2) {
        ctx.font = "600 10px JetBrains Mono, monospace";
        ctx.fillStyle = "#67e8f9";
        ctx.textAlign = "left";
        ctx.fillText(`Z=${cz}`, sx + 7, sy + 3);
      }
    }

    // Marcador Vermelho do Spawn Atual deste NPC
    const loc = state.draft?.spawnLocation;
    if (loc && Number.isFinite(Number(loc.x)) && Number.isFinite(Number(loc.y))) {
      const mx = toSX(loc.x);
      const my = toSY(loc.y);
      const mz = Number(loc.z ?? 0);
      const diffZ = mz !== curZ;

      ctx.beginPath();
      ctx.arc(mx, my, 13, 0, Math.PI * 2);
      ctx.fillStyle = diffZ ? "rgba(34, 211, 238, 0.22)" : "rgba(239, 68, 68, 0.22)";
      ctx.fill();
      if (diffZ) {
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = mz < 0 ? "#22d3ee" : "#fbbf24";
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
      }

      ctx.beginPath();
      ctx.arc(mx, my, 6, 0, Math.PI * 2);
      ctx.fillStyle = "#ef4444";
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.stroke();

      const coordTag = `(${Math.round(loc.x)}, ${Math.round(loc.y)}, Z=${mz})`;
      ctx.font = "600 11px JetBrains Mono, monospace";
      const tw = ctx.measureText(coordTag).width;
      ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
      ctx.fillRect(mx + 8, my - 9, tw + 8, 17);
      ctx.fillStyle = diffZ ? "#67e8f9" : "#fca5a5";
      ctx.textAlign = "left";
      ctx.fillText(coordTag, mx + 12, my + 3);
    }
  }

  function bindSpawnMapEvents(container) {
    disposeSpawnMap();
    const canvas = container.querySelector("#nsPzMapCanvas");
    if (!canvas) return;

    let dragging = false;
    let startClientX = 0;
    let startClientY = 0;
    let startCamX = 0;
    let startCamY = 0;
    let maxMoved = 0;

    const screenToWorld = (clientX, clientY) => {
      const rect = canvas.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      const wx = state.map.cam.x + (sx - rect.width / 2) / state.map.cam.scale;
      const wy = state.map.cam.y + (sy - rect.height / 2) / state.map.cam.scale;
      return { wx, wy, sx, sy, rect };
    };

    const onMouseDown = (e) => {
      if (e.button !== 0) return;
      dragging = true;
      startClientX = e.clientX;
      startClientY = e.clientY;
      startCamX = state.map.cam.x;
      startCamY = state.map.cam.y;
      maxMoved = 0;
      canvas.style.cursor = "grabbing";
    };

    const onMouseMove = (e) => {
      const hoverEl = container.querySelector("#nsMapHoverCoord");
      const rect = canvas.getBoundingClientRect();
      if (hoverEl && e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom) {
        const p = screenToWorld(e.clientX, e.clientY);
        hoverEl.textContent = `Cursor: X=${Math.round(p.wx)}, Y=${Math.round(p.wy)}`;
      }
      if (!dragging) return;
      const dx = e.clientX - startClientX;
      const dy = e.clientY - startClientY;
      maxMoved = Math.max(maxMoved, Math.hypot(dx, dy));
      state.map.cam.x = startCamX - dx / state.map.cam.scale;
      state.map.cam.y = startCamY - dy / state.map.cam.scale;
      resizeAndDrawSpawnMap();
    };

    const onMouseUp = (e) => {
      if (!dragging) return;
      dragging = false;
      canvas.style.cursor = "grab";
      if (maxMoved < 5) {
        const rect = canvas.getBoundingClientRect();
        if (e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom) {
          const p = screenToWorld(e.clientX, e.clientY);
          setSpawnMapMarker(p.wx, p.wy, state.map.z, container);
        }
      }
    };

    const onWheel = (e) => {
      e.preventDefault();
      const pBefore = screenToWorld(e.clientX, e.clientY);
      const zoomFactor = e.deltaY < 0 ? 1.22 : (1 / 1.22);
      const nextScale = Math.max(0.03, Math.min(14.0, state.map.cam.scale * zoomFactor));
      state.map.cam.scale = nextScale;
      state.map.cam.x = pBefore.wx - (pBefore.sx - pBefore.rect.width / 2) / nextScale;
      state.map.cam.y = pBefore.wy - (pBefore.sy - pBefore.rect.height / 2) / nextScale;
      resizeAndDrawSpawnMap();
    };

    canvas.addEventListener("mousedown", onMouseDown);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    window.addEventListener("resize", resizeAndDrawSpawnMap);

    if (typeof ResizeObserver !== "undefined") {
      state.map.resizeObserver = new ResizeObserver(() => resizeAndDrawSpawnMap());
      state.map.resizeObserver.observe(canvas);
    }

    state.map.cleanup = () => {
      canvas.removeEventListener("mousedown", onMouseDown);
      canvas.removeEventListener("wheel", onWheel);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      window.removeEventListener("resize", resizeAndDrawSpawnMap);
    };
  }

  function populateMapCitySelect(container) {
    const jumpSel = container.querySelector("#nsMapJumpCity");
    const mapData = state.map.data;
    if (!jumpSel || !mapData) return;
    const prevVal = jumpSel.value;
    jumpSel.innerHTML = `<option value="">Ir para cidade...</option>` +
      (Array.isArray(mapData.towns)
        ? mapData.towns.map((t) => `<option value="${t.x},${t.y}|${esc(t.name)}">${esc(t.name)} (${t.x}, ${t.y})</option>`).join("")
        : "") +
      `<option value="5578,12463,-17|Bunker">Bunker Militar Secreto (Z=-17)</option>` +
      `<option value="12640,1750,27|Louisville">Edifício Bateman Louisville (Z=27)</option>`;
    if (prevVal) jumpSel.value = prevVal;
  }

  async function initSpawnMapForScreen(container) {
    const infoEl = container.querySelector("#nsMapClickedInfo");
    const loc = state.draft?.spawnLocation;
    if (loc && Number.isFinite(Number(loc.x))) {
      state.map.z = Math.round(Number(loc.z ?? 0));
      updateSpawnFloorBadge(container);
    }

    if (!state.map.data && !state.map.loading) {
      state.map.loading = true;
      if (infoEl && !loc) infoEl.textContent = "Carregando vetor e andares do mapa Build 42...";
      try {
        const [vData, zData] = await Promise.all([
          ApiClient.getJson("/api/map/vector", null),
          ApiClient.getJson("/api/map/zlevels", null)
        ]);
        if (zData?.ok) {
          state.map.zMeta = {
            minZ: zData.minZ ?? -17,
            maxZ: zData.maxZ ?? 27,
            floorCounts: zData.floorCounts || {}
          };
        }
        if (vData?.ok) {
          state.map.data = vData;
        } else if (infoEl) {
          infoEl.textContent = "Erro ao carregar mapa Build 42.";
        }
      } finally {
        state.map.loading = false;
      }
    }

    if (state.screen !== 5) return;
    populateMapCitySelect(container);
    await loadSpawnFloorRooms(state.map.z);
    if (state.screen !== 5) return;

    bindSpawnMapEvents(container);
    if (infoEl) infoEl.textContent = formatSpawnSummaryText(state.draft?.spawnLocation);
    const activeLoc = state.draft?.spawnLocation;
    if (activeLoc && Number.isFinite(Number(activeLoc.x)) && Number.isFinite(Number(activeLoc.y))) {
      focusSpawnMapOn(activeLoc.x, activeLoc.y, 1.8);
    } else {
      resetSpawnMapView();
    }
  }

  function renderScreenSpawn(container) {
    const d = state.draft;
    const curZ = Number(d.spawnLocation?.z ?? state.map.z ?? 0);
    state.map.z = curZ;
    const floorColor = curZ < 0 ? "#22d3ee" : (curZ > 0 ? "#fbbf24" : "#38bdf8");

    container.innerHTML = `
      ${renderWizardTopBar(5)}
      <div class="ns-panel">
        <div class="ns-spawn-topbar">
          <div>
            <div class="card-title" style="margin-bottom:2px;">Local de Spawn &mdash; Mapa Interativo do Project Zomboid (Build 42)</div>
            <div class="card-desc">Arraste para mover &bull; Scroll para zoom &bull; Clique para marcar ponto vermelho e capturar coordenadas reais do spawn</div>
          </div>
          <div class="ns-spawn-controls">
            <select id="nsMapJumpCity" class="ns-select" style="width:auto; min-width:210px;">
              <option value="">Ir para cidade...</option>
            </select>
            <button type="button" class="ns-btn" id="nsBtnMapRandomHouse" title="Escolher casa aleatória na cidade selecionada (ou Knox Country)">Casa Aleatória</button>
            <button type="button" class="ns-btn" id="nsBtnMapReset">Resetar Visão</button>
          </div>
        </div>

        <div class="ns-spawn-status-bar">
          <div id="nsMapClickedInfo" class="ns-spawn-clicked-info">${esc(formatSpawnSummaryText(d.spawnLocation))}</div>
          <div id="nsMapHoverCoord" class="ns-spawn-hover-coord">Cursor: X=--, Y=--</div>
        </div>

        <div class="ns-map-stage">
          <canvas id="nsPzMapCanvas" class="ns-map-canvas"></canvas>

          <div class="ns-map-floor-ctrl">
            <button type="button" class="ns-map-floor-btn" id="nsBtnFloorUp" title="Subir andar (+Z)">+</button>
            <div class="ns-map-floor-mid" id="nsBtnFloorZero" title="Clique para voltar ao Térreo (Z=0)">
              <div class="ns-map-floor-caption">ANDAR</div>
              <div id="nsMapFloorLabel" class="ns-map-floor-label" style="color:${floorColor};">Z=${curZ}</div>
            </div>
            <button type="button" class="ns-map-floor-btn" id="nsBtnFloorDown" title="Descer andar (-Z)">&minus;</button>
          </div>
        </div>

        <div class="ns-map-legend">
          <span class="ns-map-legend-item"><span class="ns-map-dot ns-map-dot-red"></span> Spawn atual deste NPC</span>
          <span class="ns-map-legend-item"><span class="ns-map-dot ns-map-dot-green"></span> Outros NPCs (mesmo andar Z)</span>
          <span class="ns-map-legend-item"><span class="ns-map-dot ns-map-dot-cyan"></span> Outros NPCs (outro andar Z)</span>
        </div>

        ${state.step5Notice ? `<div class="ns-alert ns-alert-${state.step5Notice.type}" style="margin-top:12px;"><span>${esc(state.step5Notice.text)}</span></div>` : ""}
      </div>

      <div class="ns-wizard-footer">
        <div class="ns-footer-left">
          <button type="button" class="ns-btn" id="nsBtnStep5Back">&larr; Voltar</button>
        </div>
        <div class="ns-footer-right">
          <button type="button" class="ns-btn ns-btn-success" id="nsBtnStep5Save" ${state.saving ? "disabled" : ""}>
            ${state.saving ? "Salvando NPC..." : "Salvar NPC"}
          </button>
        </div>
      </div>
    `;

    bindWizardTopBar(container);
    populateMapCitySelect(container);

    container.querySelector("#nsMapJumpCity")?.addEventListener("change", (e) => {
      const val = e.target.value;
      if (!val) return;
      const [coordsPart, townName] = val.split("|");
      const parts = (coordsPart || "").split(",");
      if (parts.length >= 2) {
        const x = Number(parts[0]);
        const y = Number(parts[1]);
        const targetZ = parts.length >= 3 ? Number(parts[2]) : 0;
        if (townName && townName !== "Bunker") state.step1City = townName;
        setSpawnMapFloor(targetZ, container, false);
        focusSpawnMapOn(x, y, parts.length >= 3 ? 1.8 : 0.42);
      }
    });

    container.querySelector("#nsBtnMapRandomHouse")?.addEventListener("click", async () => {
      const jumpVal = container.querySelector("#nsMapJumpCity")?.value || "";
      const [, selectedTown] = jumpVal.split("|");
      const townQuery = (selectedTown && selectedTown !== "Bunker")
        ? selectedTown
        : (state.step1City && state.step1City !== "random" ? state.step1City : "");
      const res = await ApiClient.getJson(`/api/map/residences?town=${encodeURIComponent(townQuery)}&limit=50`, null);
      if (res?.ok && Array.isArray(res.residences) && res.residences.length > 0) {
        const r = pickRandom(res.residences);
        const z = Number(r.z ?? 0);
        state.draft.spawnLocation = {
          town: r.town,
          baseTown: r.baseTown || r.town,
          street: r.street || "",
          x: r.x,
          y: r.y,
          z,
          buildingType: r.type || r.buildingLabel || "Residential",
          buildingLabel: r.buildingLabel || r.type || "Residência",
          houseNumber: r.houseNumber ?? null
        };
        if (r.baseTown || r.town) state.step1City = r.baseTown || r.town;
        await setSpawnMapFloor(z, container, false);
        const infoEl = container.querySelector("#nsMapClickedInfo");
        if (infoEl) infoEl.textContent = formatSpawnSummaryText(state.draft.spawnLocation);
        focusSpawnMapOn(r.x, r.y, 1.8);
      }
    });

    container.querySelector("#nsBtnMapReset")?.addEventListener("click", () => resetSpawnMapView());
    container.querySelector("#nsBtnFloorUp")?.addEventListener("click", () => setSpawnMapFloor(state.map.z + 1, container, true));
    container.querySelector("#nsBtnFloorDown")?.addEventListener("click", () => setSpawnMapFloor(state.map.z - 1, container, true));
    container.querySelector("#nsBtnFloorZero")?.addEventListener("click", () => setSpawnMapFloor(0, container, true));

    container.querySelector("#nsBtnStep5Back")?.addEventListener("click", () => navigateToScreen(4));
    container.querySelector("#nsBtnStep5Save")?.addEventListener("click", () => saveNpcFromStudio(container));

    initSpawnMapForScreen(container);
  }

  async function saveNpcFromStudio(container) {
    if (state.saving) return;
    state.saving = true;
    state.step4Notice = null;
    state.step5Notice = { type: "info", text: "Salvando NPC e sincronizando com o jogo..." };
    renderCurrentScreen();

    try {
      if (!state.draft.spawnLocation || !Number.isFinite(Number(state.draft.spawnLocation.x))) {
        const fallbackLoc = await resolveSpawnLocationForStep1();
        if (fallbackLoc) state.draft.spawnLocation = fallbackLoc;
      }
      const payload = buildSavePayload(state.draft);
      const data = await ApiClient.postJson("/api/characters/save", payload);
      if (!data?.ok) throw new Error(data?.error || "Falha ao salvar NPC.");

      if (Array.isArray(data.characters)) {
        state.characters = data.characters;
      } else if (data.character) {
        const idx = state.characters.findIndex((c) => c.id === data.character.id);
        if (idx >= 0) state.characters[idx] = data.character;
        else state.characters.unshift(data.character);
      }

      // Invalida cache de miniatura para forçar novo render 3D
      const savedNpc = data.character || payload;
      for (const k of [...state.thumbnailCache.keys()]) {
        if (k.startsWith(`${savedNpc.id || ""}|`) || k.startsWith("draft|")) {
          state.thumbnailCache.delete(k);
        }
      }

      state.saving = false;
      state.step4Notice = null;
      state.step5Notice = null;
      state.galleryNotice = {
        type: "success",
        text: `NPC "${savedNpc.fullname}" salvo e sincronizado com o roster do jogo!`
      };
      navigateToScreen(0);
    } catch (err) {
      state.saving = false;
      state.step5Notice = { type: "error", text: `Erro ao salvar NPC: ${err.message}` };
      renderCurrentScreen();
    }
  }

  /* --------------------------------------------------------------------------
   * 16. TELA CHAT ESTILO WHATSAPP + RELAÇÕES COM PLAYER E OUTROS NPCS
   * -------------------------------------------------------------------------- */

  function openExistingNpcById(id) {
    const found = state.characters.find((c) => c.id === id);
    if (!found) return;
    state.draft = hydrateDraftFromNpc(found);
    state.editingExisting = true;
    state.maxStepReached = 5;
    state.step1City = found.spawnLocation?.baseTown || found.spawnLocation?.town || "random";
    state.step1Gender = state.draft.gender;
    state.step1AgeRange = "random";
    state.step1Notice = null;
    state.galleryNotice = null;
    state.step2Notice = null;
    state.step3Notice = null;
    state.step3ClothesTouched = true;
    state.step4Notice = null;
    state.step5Notice = null;
    state.map.z = Number(state.draft.spawnLocation?.z ?? 0) || 0;
    navigateToScreen(1);
  }

  function lookupEnumLabel(kind, rawScore, age = 30) {
    let score = Number(rawScore);
    if (!Number.isFinite(score)) score = kind === "romance" ? 0 : 0.5;
    if (score > 2) score = score / 100;
    score = Math.round(Math.max(0, Math.min(1, score)) * 100) / 100;
    if (kind === "romance" && Number.isFinite(Number(age)) && Number(age) > 0 && Number(age) < 18) {
      return { score: 0, level: 1, total: 10, label: "Bloq. (<18)", enumName: "DESCONHECIDO", disabled: true };
    }
    const list = Array.isArray(state.relEnums?.[kind]) ? state.relEnums[kind] : null;
    const total = list ? list.length : (kind === "romance" ? 10 : 20);
    const level = Math.min(total, Math.floor(score * total) + 1);
    const entry = list ? (list[level - 1] || list[0]) : null;
    return {
      score,
      level,
      total,
      label: entry?.label || `${Math.round(score * 100)}%`,
      enumName: entry?.enumName || "",
      disabled: false
    };
  }

  function buildChatAvatarHtml(npc, isPlayer = false, small = false) {
    const cls = `ns-wa-avatar ${small ? "ns-wa-avatar-sm" : ""}`;
    if (isPlayer) {
      return `<div class="${cls}" style="background:rgba(14,165,233,0.2); border-color:rgba(56,189,248,0.5); color:#7dd3fc;">P</div>`;
    }
    const key = getThumbnailCacheKey(npc);
    const cachedUrl = state.thumbnailCache.get(key);
    const initials = String(npc?.fullname || "?")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || "")
      .join("") || "?";
    return `<div class="${cls}" data-wa-avatar-id="${esc(npc?.id || "")}">${cachedUrl ? `<img src="${cachedUrl}" alt="${esc(npc?.fullname || "")}" />` : esc(initials)}</div>`;
  }

  function hydrateChatAvatars(container) {
    if (!window.NpcStudio3D || typeof window.NpcStudio3D.renderThumbnail !== "function") return;
    const seen = new Set();
    container.querySelectorAll("[data-wa-avatar-id]").forEach(async (el) => {
      const id = el.dataset.waAvatarId;
      if (!id || seen.has(id)) return;
      const npc = state.characters.find((c) => c.id === id);
      if (!npc) return;
      const key = getThumbnailCacheKey(npc);
      let url = state.thumbnailCache.get(key);
      if (!url) {
        seen.add(id);
        try {
          const res = await window.NpcStudio3D.renderThumbnail({ ...npc, visual: buildVisualFor3D(npc) }, state.catalog);
          url = typeof res === "string" ? res : (res?.dataUrl || res?.url || "");
          if (url) state.thumbnailCache.set(key, url);
        } catch {}
      }
      if (url && document.body.contains(container)) {
        container.querySelectorAll(`[data-wa-avatar-id="${id}"]`).forEach((box) => {
          if (!box.querySelector("img")) {
            box.innerHTML = `<img src="${url}" alt="${esc(npc.fullname || "")}" />`;
          }
        });
      }
    });
  }

  function getActiveRelSummaryForSender(targetNpc, senderKey) {
    const relBundle = state.chatRelationships[targetNpc.id];
    if (senderKey === "player") {
      const pr = relBundle?.playerRelationship;
      const t = pr ? pr.trust : targetNpc.trust;
      const f = pr ? pr.friendship : targetNpc.friendship;
      const r = pr ? pr.romance : targetNpc.romance;
      return {
        key: "player",
        type: "player",
        name: "Jogador (Player)",
        trustInfo: lookupEnumLabel("trust", t, targetNpc.age),
        friendInfo: lookupEnumLabel("friendship", f, targetNpc.age),
        romInfo: lookupEnumLabel("romance", r, targetNpc.age)
      };
    }
    const other = state.characters.find((c) => c.id === senderKey);
    const pairRec = (relBundle?.relationships || []).find((r) => r.id === senderKey || (other && r.uuid === other.uuid));
    const minAge = Math.min(Number(targetNpc.age) || 30, Number(other?.age) || 30);
    return {
      key: senderKey,
      type: "npc",
      id: other?.id || senderKey,
      uuid: other?.uuid || pairRec?.uuid || "",
      name: other?.fullname || pairRec?.name || "Outro NPC",
      trustInfo: lookupEnumLabel("trust", pairRec?.trust ?? 0.5, minAge),
      friendInfo: lookupEnumLabel("friendship", pairRec?.friendship ?? 0.5, minAge),
      romInfo: lookupEnumLabel("romance", pairRec?.romance ?? 0, minAge),
      conversationCount: pairRec?.conversationCount || 0
    };
  }

  function formatChatTime(ts) {
    if (!ts) return "";
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  }

  async function loadChatTargetData(npc) {
    if (!npc) return;
    const [memRes, relRes] = await Promise.all([
      ApiClient.getJson(`/api/characters/memory?characterId=${encodeURIComponent(npc.id)}&group=1`, null),
      ApiClient.getJson(`/api/npc-social/relationships?uuid=${encodeURIComponent(npc.uuid || npc.id)}&includeAll=1`, null)
    ]);
    if (memRes?.ok) {
      state.groupChat = {
        history: Array.isArray(memRes.history) ? memRes.history : [],
        facts: Array.isArray(memRes.facts) ? memRes.facts : [],
        loaded: true
      };
    }
    if (relRes?.ok) {
      state.chatRelationships[npc.id] = {
        playerRelationship: relRes.playerRelationship || null,
        relationships: Array.isArray(relRes.relationships) ? relRes.relationships : [],
        loaded: true
      };
    }
    if (state.screen === "chat" && state.chatTargetId === npc.id) {
      renderCurrentScreen();
    }
  }

  async function openNpcChat(npcId) {
    const target = state.characters.find((c) => c.id === npcId) || state.characters[0];
    if (!target) return;
    if (state.chatTargetId && state.chatTargetId !== target.id) {
      window.LivingTranscriber?.stopExternal?.({ flushPending: false });
    }
    state.chatTargetId = target.id;
    if (state.chatSenderKey === target.id) {
      state.chatSenderKey = "player";
    }
    state.chatError = null;
    state.chatOpenMenuGroupIdx = null;
    state.chatEditing = null;
    state.chatPreserveScrollTop = null;
    navigateToScreen("chat");
    await loadChatTargetData(target);
  }

  function applyChatMicDomState(container, targetNpc) {
    const st = window.LivingTranscriber?.getState?.() || {};
    const active = Boolean(st.externalActive && (st.enabled || st.starting || st.inFlight));
    const btn = container?.querySelector("#nsChatMicBtn") || document.querySelector("#nsChatMicBtn");
    const statusEl = container?.querySelector("#nsChatMicStatus") || document.querySelector("#nsChatMicStatus");
    if (btn) {
      btn.classList.toggle("is-starting", Boolean(st.externalActive && st.starting));
      btn.classList.toggle("is-recording", Boolean(st.externalActive && st.enabled));
      btn.classList.toggle("is-speaking", Boolean(st.externalActive && st.enabled && st.isSpeaking));
      btn.classList.toggle("is-transcribing", Boolean(st.externalActive && st.inFlight));
      btn.title = (st.externalActive && st.enabled)
        ? "Parar microfone (Transcriber)"
        : "Gravar áudio com Transcriber para preencher o texto";
    }
    if (statusEl) {
      if (!active) {
        statusEl.style.display = "none";
        statusEl.textContent = "";
      } else {
        statusEl.style.display = "flex";
        if (st.starting) statusEl.textContent = "Iniciando microfone (Transcriber)...";
        else if (st.inFlight) statusEl.textContent = "Transcrevendo áudio no Transcriber para o campo de texto...";
        else if (st.isSpeaking) statusEl.textContent = "Captando voz... o texto aparecerá abaixo (não envia sozinho).";
        else statusEl.textContent = "Ouvindo microfone (Transcriber)... fale ou clique no microfone para parar.";
      }
    }
  }

  async function toggleChatMicForTarget(targetNpc, container) {
    if (!targetNpc) return;
    if (!window.LivingTranscriber || typeof window.LivingTranscriber.toggleForExternal !== "function") {
      state.chatError = "Transcriber indisponível neste navegador.";
      renderCurrentScreen();
      return;
    }
    const basePrefix = String(state.chatInputByTarget[targetNpc.id] || "").trim();
    state.chatError = null;
    await window.LivingTranscriber.toggleForExternal({
      onTranscript(spokenText, _committed, _partial, meta) {
        const cleanSpoken = String(spokenText || "").trim();
        const combined = basePrefix
          ? (cleanSpoken ? `${basePrefix} ${cleanSpoken}` : basePrefix)
          : cleanSpoken;
        state.chatInputByTarget[targetNpc.id] = combined;
        if (meta && Number.isFinite(Number(meta.sttMs))) {
          state.chatSttMsByTarget[targetNpc.id] = Math.max(0, Math.round(Number(meta.sttMs)));
        }
        const inp = document.querySelector("#nsChatInput");
        if (inp) {
          inp.value = combined;
          inp.scrollTop = inp.scrollHeight;
        }
      },
      onStateChange() {
        applyChatMicDomState(container, targetNpc);
      },
      onError(errMsg) {
        state.chatError = errMsg || "Erro no microfone/Transcriber.";
        renderCurrentScreen();
      }
    });
    applyChatMicDomState(container, targetNpc);
  }

  async function persistRelSliderChange(targetNpc, whoKey, field, rawVal) {
    const val = Math.round(Math.max(0, Math.min(1, Number(rawVal) || 0)) * 100) / 100;
    if (whoKey === "player") {
      const endpoint = `/api/characters/${field}`;
      const res = await ApiClient.postJson(endpoint, { characterId: targetNpc.id, [field]: val }).catch(() => null);
      if (res?.ok) {
        const nextVal = Number(res[field] ?? val);
        targetNpc[field] = nextVal;
        const bundle = state.chatRelationships[targetNpc.id];
        if (bundle?.playerRelationship) {
          bundle.playerRelationship[field] = nextVal;
          bundle.playerRelationship[`${field}Info`] = res.levelInfo || bundle.playerRelationship[`${field}Info`];
        }
      }
      return;
    }

    const otherNpc = state.characters.find((c) => c.id === whoKey);
    if (!otherNpc) return;
    const res = await ApiClient.postJson("/api/npc-social/relationship", {
      initiatorUuid: targetNpc.uuid || targetNpc.id,
      targetUuid: otherNpc.uuid || otherNpc.id,
      [field]: val
    }).catch(() => null);
    if (res?.ok && res.pair) {
      const bundle = state.chatRelationships[targetNpc.id];
      const rec = (bundle?.relationships || []).find((r) => r.id === otherNpc.id || r.uuid === otherNpc.uuid);
      if (rec) {
        rec.trust = res.pair.trust;
        rec.friendship = res.pair.friendship;
        rec.romance = res.pair.romance;
        rec.trustInfo = res.pair.trustInfo;
        rec.friendshipInfo = res.pair.friendshipInfo;
        rec.romanceInfo = res.pair.romanceInfo;
      }
      // Invalida cache de relações do outro NPC para refletir atualização simétrica
      delete state.chatRelationships[otherNpc.id];
    }
  }

  function rerenderChatPreservingScroll() {
    const scroller = document.querySelector("#nsWaMessages");
    state.chatPreserveScrollTop = scroller ? scroller.scrollTop : null;
    renderCurrentScreen();
  }

  function applyChatResponseStats(recipientNpc, senderType, senderId, senderUuid, data) {
    if (!recipientNpc || !data) return;
    if (data.nickname !== undefined) recipientNpc.nickname = data.nickname;
    if (!data.stats) return;
    if (senderType === "player") {
      recipientNpc.trust = data.stats.trust;
      recipientNpc.friendship = data.stats.friendship;
      recipientNpc.romance = data.stats.romance;
      const bundle = state.chatRelationships[recipientNpc.id];
      if (bundle?.playerRelationship) {
        bundle.playerRelationship.trust = data.stats.trust;
        bundle.playerRelationship.friendship = data.stats.friendship;
        bundle.playerRelationship.romance = data.stats.romance;
      }
    } else {
      const bundle = state.chatRelationships[recipientNpc.id];
      const rec = (bundle?.relationships || []).find((r) => r.id === senderId || (senderUuid && r.uuid === senderUuid));
      if (rec) {
        rec.trust = data.stats.trust;
        rec.friendship = data.stats.friendship;
        rec.romance = data.stats.romance;
        rec.conversationCount = (Number(rec.conversationCount) || 0) + 1;
      }
      if (senderId) delete state.chatRelationships[senderId];
    }
  }

  async function deleteSingleChatMessage(groupIdx) {
    const entry = state.groupChat?.history?.[groupIdx];
    if (!entry || state.chatSending) return;
    state.chatOpenMenuGroupIdx = null;
    if (chatMenuDismissCleanup) {
      chatMenuDismissCleanup();
      chatMenuDismissCleanup = null;
    }
    const confirmed = await showConfirmModal({
      title: "Apagar Mensagem",
      message: "Apagar esta mensagem do histórico unificado?",
      confirmLabel: "Apagar",
      confirmDanger: true
    });
    if (!confirmed) {
      rerenderChatPreservingScroll();
      return;
    }
    const res = await ApiClient.postJson("/api/characters/memory/message", {
      action: "delete",
      index: groupIdx,
      msgId: entry.msgId,
      ts: entry.ts,
      role: entry.role
    }).catch((err) => ({ ok: false, error: err?.message || "Erro ao apagar mensagem." }));
    if (!res?.ok) {
      state.chatError = res?.error || "Erro ao apagar mensagem.";
      rerenderChatPreservingScroll();
      return;
    }
    state.groupChat = {
      history: Array.isArray(res.history) ? res.history : [],
      facts: Array.isArray(res.facts) ? res.facts : (state.groupChat?.facts || []),
      loaded: true
    };
    if (state.chatEditing) {
      if (state.chatEditing.groupIdx === groupIdx) state.chatEditing = null;
      else if (state.chatEditing.groupIdx > groupIdx) state.chatEditing.groupIdx -= 1;
    }
    state.chatError = null;
    rerenderChatPreservingScroll();
  }

  async function truncateChatFromMessage(groupIdx) {
    const hist = state.groupChat?.history || [];
    const entry = hist[groupIdx];
    if (!entry || state.chatSending) return;
    state.chatOpenMenuGroupIdx = null;
    if (chatMenuDismissCleanup) {
      chatMenuDismissCleanup();
      chatMenuDismissCleanup = null;
    }
    const followingCount = Math.max(0, hist.length - 1 - groupIdx);
    const confirmed = await showConfirmModal({
      title: "Apagar Conversa Daqui Pra Frente",
      message: followingCount > 0
        ? `Apagar esta mensagem e todas as ${followingCount} mensagem(ns) seguintes do histórico unificado?`
        : "Apagar esta última mensagem do histórico unificado?",
      confirmLabel: "Apagar daqui pra frente",
      confirmDanger: true
    });
    if (!confirmed) {
      rerenderChatPreservingScroll();
      return;
    }
    const res = await ApiClient.postJson("/api/characters/memory/message", {
      action: "truncate",
      index: groupIdx,
      msgId: entry.msgId,
      ts: entry.ts,
      role: entry.role,
      inclusive: true
    }).catch((err) => ({ ok: false, error: err?.message || "Erro ao apagar conversa." }));
    if (!res?.ok) {
      state.chatError = res?.error || "Erro ao apagar conversa.";
      rerenderChatPreservingScroll();
      return;
    }
    state.groupChat = {
      history: Array.isArray(res.history) ? res.history : [],
      facts: Array.isArray(res.facts) ? res.facts : (state.groupChat?.facts || []),
      loaded: true
    };
    if (state.chatEditing && state.chatEditing.groupIdx >= groupIdx) {
      state.chatEditing = null;
    }
    state.chatError = null;
    rerenderChatPreservingScroll();
  }

  function startInlineMessageEdit(groupIdx, mode) {
    const entry = state.groupChat?.history?.[groupIdx];
    if (!entry || state.chatSending) return;
    state.chatOpenMenuGroupIdx = null;
    state.chatError = null;
    state.chatEditing = {
      groupIdx,
      msgId: entry.msgId || null,
      ts: entry.ts || null,
      role: entry.role || "user",
      mode: mode === "edit-continue" ? "edit-continue" : "edit",
      draftText: String(entry.text || "")
    };
    rerenderChatPreservingScroll();
    setTimeout(() => {
      const ta = document.querySelector("#nsChatInlineEditTextarea");
      if (ta) {
        autoFitTextareaHeight(ta, 64);
        ta.focus();
        const len = ta.value.length;
        try { ta.setSelectionRange(len, len); } catch {}
      }
    }, 15);
  }

  async function submitInlineMessageEdit(targetNpc) {
    const edit = state.chatEditing;
    if (!edit || state.chatSending) return;
    const entry = state.groupChat?.history?.[edit.groupIdx];
    if (!entry) {
      state.chatEditing = null;
      rerenderChatPreservingScroll();
      return;
    }
    const newText = String(edit.draftText || "").trim();
    if (!newText) {
      state.chatError = "O texto da mensagem não pode ficar em branco.";
      rerenderChatPreservingScroll();
      return;
    }

    state.chatError = null;
    if (edit.mode === "edit") {
      const res = await ApiClient.postJson("/api/characters/memory/message", {
        action: "edit",
        index: edit.groupIdx,
        msgId: edit.msgId,
        ts: edit.ts,
        role: edit.role,
        text: newText
      }).catch((err) => ({ ok: false, error: err?.message || "Erro ao editar mensagem." }));
      if (!res?.ok) {
        state.chatError = res?.error || "Erro ao editar mensagem.";
        rerenderChatPreservingScroll();
        return;
      }
      state.groupChat = {
        history: Array.isArray(res.history) ? res.history : [],
        facts: Array.isArray(res.facts) ? res.facts : (state.groupChat?.facts || []),
        loaded: true
      };
      state.chatEditing = null;
      rerenderChatPreservingScroll();
      return;
    }

    // Mode: "edit-continue"
    if (entry.role === "user") {
      const recipientNpc = state.characters.find((c) => c.id === entry.targetId) || targetNpc;
      if (!recipientNpc) {
        state.chatError = "NPC destinatário desta mensagem não encontrado.";
        rerenderChatPreservingScroll();
        return;
      }
      const origSenderType = (entry.senderType || entry.authorType) === "npc" ? "npc" : "player";
      const origSenderId = origSenderType === "npc" ? (entry.senderId || entry.authorId || "") : "player";
      const origSenderChar = origSenderType === "npc"
        ? state.characters.find((c) => c.id === origSenderId || (entry.senderUuid && c.uuid === entry.senderUuid))
        : null;
      if (origSenderType === "npc" && !origSenderChar) {
        state.chatError = "O NPC remetente original desta mensagem não existe mais.";
        rerenderChatPreservingScroll();
        return;
      }

      const origSenderRel = getActiveRelSummaryForSender(
        recipientNpc,
        origSenderType === "npc" ? origSenderChar.id : "player"
      );

      state.chatEditing = null;
      state.chatSending = true;
      state.chatPreserveScrollTop = null;

      try {
        const truncRes = await ApiClient.postJson("/api/characters/memory/message", {
          action: "truncate",
          index: edit.groupIdx,
          msgId: edit.msgId,
          ts: edit.ts,
          role: edit.role,
          inclusive: true
        });
        if (!truncRes?.ok) throw new Error(truncRes?.error || "Falha ao reiniciar conversa a partir da mensagem.");

        state.groupChat = {
          history: Array.isArray(truncRes.history) ? truncRes.history : [],
          facts: Array.isArray(truncRes.facts) ? truncRes.facts : (state.groupChat?.facts || []),
          loaded: true
        };
        state.chatPending = {
          role: "user",
          text: newText,
          ts: new Date().toISOString(),
          authorType: origSenderType,
          authorId: origSenderType === "npc" ? origSenderChar.id : "player",
          authorName: origSenderRel.name,
          targetType: "npc",
          targetId: recipientNpc.id,
          targetName: recipientNpc.fullname,
          senderType: origSenderType,
          senderId: origSenderType === "npc" ? origSenderChar.id : "player",
          senderUuid: origSenderType === "npc" ? origSenderChar.uuid : null,
          senderName: origSenderRel.name,
          sttMs: Number(entry.sttMs) || 0
        };
        renderCurrentScreen();

        const chatRes = await ApiClient.postJson("/api/characters/chat", {
          characterId: recipientNpc.id,
          senderType: origSenderType,
          senderCharacterId: origSenderType === "npc" ? origSenderChar.id : undefined,
          message: newText,
          sttMs: Number(entry.sttMs) || 0,
          speak: Boolean(state.chatTtsEnabled),
          trust: origSenderRel.trustInfo.score,
          friendship: origSenderRel.friendInfo.score,
          romance: origSenderRel.romInfo.score
        });
        if (!chatRes?.ok) throw new Error(chatRes?.error || "Falha ao gerar resposta para a mensagem editada.");

        state.chatPending = null;
        if (chatRes.memory) {
          state.groupChat = {
            history: Array.isArray(chatRes.memory.history) ? chatRes.memory.history : [],
            facts: Array.isArray(chatRes.memory.facts) ? chatRes.memory.facts : [],
            loaded: true
          };
        }
        applyChatResponseStats(recipientNpc, origSenderType, origSenderChar?.id, origSenderChar?.uuid, chatRes);
      } catch (err) {
        state.chatError = err?.message || "Erro ao editar e prosseguir.";
        state.chatPending = null;
        state.chatInputByTarget[targetNpc.id] = newText;
      } finally {
        state.chatSending = false;
        renderCurrentScreen();
        setTimeout(() => document.querySelector("#nsChatInput")?.focus(), 20);
      }
      return;
    }

    // Caso model (resposta da IA): salva o texto editado e apaga todas as mensagens seguintes para continuar daqui
    const res = await ApiClient.postJson("/api/characters/memory/message", {
      action: "edit",
      index: edit.groupIdx,
      msgId: edit.msgId,
      ts: edit.ts,
      role: edit.role,
      text: newText,
      truncateAfter: true
    }).catch((err) => ({ ok: false, error: err?.message || "Erro ao editar e truncar conversa." }));
    if (!res?.ok) {
      state.chatError = res?.error || "Erro ao editar e prosseguir.";
      rerenderChatPreservingScroll();
      return;
    }
    state.groupChat = {
      history: Array.isArray(res.history) ? res.history : [],
      facts: Array.isArray(res.facts) ? res.facts : (state.groupChat?.facts || []),
      loaded: true
    };
    state.chatEditing = null;
    state.chatPreserveScrollTop = null;
    renderCurrentScreen();
    setTimeout(() => document.querySelector("#nsChatInput")?.focus(), 20);
  }

  async function sendWhatsAppChatMessage(targetNpc, container) {
    if (!targetNpc || state.chatSending) return;
    const inputEl = container.querySelector("#nsChatInput");
    const rawMsg = String(inputEl?.value ?? state.chatInputByTarget[targetNpc.id] ?? "").trim();
    if (!rawMsg) return;

    const senderKey = state.chatSenderKey && state.chatSenderKey !== targetNpc.id ? state.chatSenderKey : "player";
    const senderInfo = getActiveRelSummaryForSender(targetNpc, senderKey);
    const sttMs = Math.max(0, Math.round(Number(state.chatSttMsByTarget[targetNpc.id]) || 0));

    state.chatError = null;
    state.chatOpenMenuGroupIdx = null;
    state.chatEditing = null;
    state.chatPreserveScrollTop = null;
    state.chatSending = true;
    state.chatInputByTarget[targetNpc.id] = "";
    state.chatSttMsByTarget[targetNpc.id] = 0;
    state.chatPending = {
      role: "user",
      text: rawMsg,
      ts: new Date().toISOString(),
      authorType: senderInfo.type,
      authorId: senderInfo.type === "npc" ? senderInfo.id : "player",
      authorName: senderInfo.name,
      targetType: "npc",
      targetId: targetNpc.id,
      targetName: targetNpc.fullname,
      senderType: senderInfo.type,
      senderId: senderInfo.type === "npc" ? senderInfo.id : "player",
      senderUuid: senderInfo.type === "npc" ? senderInfo.uuid : null,
      senderName: senderInfo.name,
      sttMs
    };
    renderCurrentScreen();

    try {
      const payload = {
        characterId: targetNpc.id,
        senderType: senderInfo.type,
        senderCharacterId: senderInfo.type === "npc" ? senderInfo.id : undefined,
        message: rawMsg,
        sttMs,
        speak: Boolean(state.chatTtsEnabled),
        trust: senderInfo.trustInfo.score,
        friendship: senderInfo.friendInfo.score,
        romance: senderInfo.romInfo.score
      };
      const data = await ApiClient.postJson("/api/characters/chat", payload);
      if (!data?.ok) throw new Error(data?.error || "Falha ao enviar mensagem.");

      state.chatPending = null;
      if (data.memory) {
        state.groupChat = {
          history: Array.isArray(data.memory.history) ? data.memory.history : [],
          facts: Array.isArray(data.memory.facts) ? data.memory.facts : [],
          loaded: true
        };
      }
      applyChatResponseStats(targetNpc, senderInfo.type, senderInfo.id, senderInfo.uuid, data);
    } catch (err) {
      state.chatError = err?.message || "Erro ao enviar mensagem.";
      // Mantém rascunho em caso de erro para facilitar reenvio
      state.chatInputByTarget[targetNpc.id] = rawMsg;
      state.chatSttMsByTarget[targetNpc.id] = sttMs;
      state.chatPending = null;
    } finally {
      state.chatSending = false;
      renderCurrentScreen();
      setTimeout(() => {
        const nextInp = document.querySelector("#nsChatInput");
        if (nextInp) nextInp.focus();
      }, 20);
    }
  }

  function renderScreenChat(container) {
    if (chatMenuDismissCleanup) {
      chatMenuDismissCleanup();
      chatMenuDismissCleanup = null;
    }
    const targetNpc = state.characters.find((c) => c.id === state.chatTargetId) || state.characters[0];
    if (!targetNpc) {
      navigateToScreen(0);
      return;
    }
    state.chatTargetId = targetNpc.id;
    if (state.chatSenderKey === targetNpc.id) state.chatSenderKey = "player";

    const otherNpcs = state.characters.filter((c) => c.id !== targetNpc.id);
    const activeSender = getActiveRelSummaryForSender(targetNpc, state.chatSenderKey);
    const mem = state.groupChat || { history: [], facts: [], loaded: false };
    const indexedHistory = (Array.isArray(mem.history) ? mem.history : []).map((entry, idx) => ({
      entry,
      groupIdx: idx,
      isPending: false
    }));
    if (state.chatPending) {
      indexedHistory.push({ entry: state.chatPending, groupIdx: -1, isPending: true });
    }

    const visibleMessages = state.chatFilter === "sender"
      ? indexedHistory.filter(({ entry: h }) => {
        if (activeSender.type === "player") return (h.senderType || "player") === "player";
        return h.senderType === "npc" && (h.senderId === activeSender.id || (activeSender.uuid && h.senderUuid === activeSender.uuid));
      })
      : (state.chatFilter === "target"
        ? indexedHistory.filter(({ entry: h }) => h.authorId === targetNpc.id || h.targetId === targetNpc.id || (!h.authorId && !h.targetId))
        : indexedHistory);

    const filteredContacts = state.characters.filter((c) => {
      const q = normKey(state.chatContactSearch);
      if (!q) return true;
      return normKey(c.fullname).includes(q)
        || normKey(c.profession).includes(q)
        || normKey(c.spawnLocation?.town).includes(q);
    });

    const senderOptions = [
      { key: "player", info: getActiveRelSummaryForSender(targetNpc, "player") },
      ...otherNpcs.map((o) => ({ key: o.id, info: getActiveRelSummaryForSender(targetNpc, o.id) }))
    ];

    const renderRelSlidersCard = (relInfo, isPlayer) => {
      const isSelected = state.chatSenderKey === relInfo.key;
      const romLocked = relInfo.romInfo.disabled;
      const sliders = [
        { field: "trust", label: "Confiança", info: relInfo.trustInfo, cls: "", disabled: false },
        { field: "friendship", label: "Amizade", info: relInfo.friendInfo, cls: "is-friend", disabled: false },
        { field: "romance", label: "Romance", info: relInfo.romInfo, cls: "is-romance", disabled: romLocked }
      ];
      return `
        <div class="ns-wa-rel-card ${isSelected ? "is-selected-sender" : ""}" data-rel-card="${esc(relInfo.key)}">
          <div class="ns-wa-rel-card-head">
            <div class="ns-wa-rel-card-who">
              ${isPlayer
                ? buildChatAvatarHtml(null, true, true)
                : buildChatAvatarHtml(state.characters.find((c) => c.id === relInfo.key), false, true)}
              <div style="min-width:0;">
                <div class="ns-wa-rel-card-name">${esc(relInfo.name)}</div>
                <div class="ns-wa-rel-card-meta">${isPlayer ? "Controlado pelo Jogador" : `${relInfo.conversationCount || 0} conversas`}</div>
              </div>
            </div>
            <button type="button" class="ns-btn ns-btn-xs ${isSelected ? "ns-btn-primary" : ""}" data-use-sender="${esc(relInfo.key)}" title="Selecionar como remetente">
              ${isSelected ? "Remetente" : "Mandar msg"}
            </button>
          </div>
          ${sliders.map((s) => `
            <div class="ns-wa-stat-row">
              <div class="ns-wa-stat-top">
                <span>${esc(s.label)}</span>
                <span data-stat-label="${esc(relInfo.key)}|${esc(s.field)}">${s.disabled ? "Bloq. (<18a)" : `${s.info.score.toFixed(2)} · Nv ${s.info.level}/${s.info.total} (${s.info.label})`}</span>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.01"
                value="${s.info.score}"
                class="ns-wa-slider ${s.cls}"
                data-rel-slider="${esc(relInfo.key)}"
                data-rel-field="${esc(s.field)}"
                ${s.disabled ? "disabled" : ""}
              />
            </div>
          `).join("")}
        </div>
      `;
    };

    const shellCls = [
      "ns-wa-shell",
      state.chatShowRelPanel ? "is-rel-open" : "is-rel-hidden"
    ].join(" ");

    container.innerHTML = `
      <div class="${shellCls}" id="nsWaShell">
        <!-- Coluna Esquerda: Lista de NPCs (Conversas estilo WhatsApp) -->
        <aside class="ns-wa-sidebar">
          <div class="ns-wa-side-top">
            <div class="ns-wa-side-title-row">
              <button type="button" class="ns-btn ns-btn-sm" id="nsChatBackGallery">&larr; Voltar à Lista</button>
              <span class="ns-wa-side-title">Conversas (${state.characters.length})</span>
            </div>
            <input type="text" id="nsChatContactSearch" class="ns-input" placeholder="Buscar NPC..." value="${esc(state.chatContactSearch)}" />
          </div>
          <div class="ns-wa-contact-list" id="nsWaContactList">
            ${filteredContacts.map((c) => {
              const isAct = c.id === targetNpc.id;
              const charTurns = (mem.history || []).filter((h) => h.authorId === c.id || h.targetId === c.id);
              const lastEntry = charTurns.length > 0 ? charTurns[charTurns.length - 1] : null;
              const profLabel = findProfessionByIdOrLabel(c.professionId || c.profession)?.label || c.profession || "Sobrevivente";
              const subText = lastEntry ? lastEntry.text : `${profLabel}${c.spawnLocation?.town ? ` · ${c.spawnLocation.town}` : ""}`;
              return `
                <button type="button" class="ns-wa-contact-item ${isAct ? "is-active" : ""}" data-chat-contact-id="${esc(c.id)}">
                  ${buildChatAvatarHtml(c, false, false)}
                  <div class="ns-wa-contact-meta">
                    <div class="ns-wa-contact-name">${esc(c.fullname)}</div>
                    <div class="ns-wa-contact-sub">${esc(subText)}</div>
                  </div>
                </button>
              `;
            }).join("")}
          </div>
        </aside>

        <!-- Coluna Central: Chat WhatsApp -->
        <section class="ns-wa-main">
          <header class="ns-wa-header">
            <div class="ns-wa-header-left">
              ${buildChatAvatarHtml(targetNpc, false, false)}
              <div style="min-width:0;">
                <div class="ns-wa-header-title">
                  <span>${esc(targetNpc.fullname)}</span>
                  ${targetNpc.nickname ? `<span class="ns-badge" style="font-size:10.5px;">"${esc(targetNpc.nickname)}"</span>` : ""}
                </div>
                <div class="ns-wa-header-sub">
                  ${Number(targetNpc.age) || 30} anos &middot; ${esc(findProfessionByIdOrLabel(targetNpc.professionId || targetNpc.profession)?.label || targetNpc.profession || "Sobrevivente")}${targetNpc.spawnLocation?.town ? ` &middot; ${esc(targetNpc.spawnLocation.town)}` : ""}
                </div>
              </div>
            </div>
            <div class="ns-wa-header-actions">
              <div class="ns-view-toggle">
                <button type="button" class="${state.chatFilter === "all" ? "is-active" : ""}" data-chat-filter="all" title="Histórico unificado do grupo">Grupo</button>
                <button type="button" class="${state.chatFilter === "target" ? "is-active" : ""}" data-chat-filter="target" title="Apenas conversas deste NPC">Só ${esc(targetNpc.fullname.split(/\s+/)[0])}</button>
                <button type="button" class="${state.chatFilter === "sender" ? "is-active" : ""}" data-chat-filter="sender" title="Apenas mensagens do remetente atual">Só remetente</button>
              </div>
              <button type="button" class="ns-btn ns-btn-sm ${state.chatTtsEnabled ? "ns-btn-success" : ""}" id="nsChatTtsToggle" title="Ativar ou silenciar síntese de voz no chat">
                ${state.chatTtsEnabled ? "🔊 Voz" : "🔇 Mudo"}
              </button>
              <button type="button" class="ns-btn ns-btn-sm ${state.chatDetailed ? "ns-btn-detailed" : ""}" id="nsChatDetailedToggle" title="Exibir o prompt completo que a LLM recebeu para cada resposta">
                DETAILED
              </button>
              <button type="button" class="ns-btn ns-btn-sm ${state.chatShowRelPanel ? "ns-btn-primary" : ""}" id="nsChatToggleRel">
                Relações
              </button>
              <button type="button" class="ns-btn ns-btn-sm ns-btn-danger" id="nsChatClearMem" title="Limpar histórico e memória">Limpar</button>
            </div>
          </header>

          <div class="ns-wa-messages" id="nsWaMessages">
            ${!mem.loaded && indexedHistory.length === 0 ? `
              <div class="ns-wa-empty">Carregando histórico e relações de ${esc(targetNpc.fullname)}...</div>
            ` : (visibleMessages.length === 0 ? `
              <div class="ns-wa-empty">
                Nenhuma mensagem nesta conversa ainda.<br />
                Escolha abaixo quem está enviando a mensagem (<strong>Jogador</strong> ou outro <strong>NPC</strong>) e inicie o diálogo com <strong>${esc(targetNpc.fullname)}</strong>.
              </div>
            ` : visibleMessages.map((item, visIdx) => {
              const h = item.entry;
              const groupIdx = item.groupIdx;
              const isPending = item.isPending;
              const isOut = h.role === "user";
              const isNpcMsg = h.senderType === "npc";
              const sName = isNpcMsg ? (h.senderName || "Outro NPC") : "Jogador (Player)";
              const authorLabel = isOut ? sName : (h.authorName || targetNpc.fullname);
              const recipientLabel = isOut ? (h.targetName || targetNpc.fullname) : (h.targetName || sName);
              const isMenuOpen = !isPending && state.chatOpenMenuGroupIdx === groupIdx;
              const isEditing = !isPending && state.chatEditing && state.chatEditing.groupIdx === groupIdx;
              const editHintText = isEditing
                ? (state.chatEditing.mode === "edit-continue"
                  ? (isOut
                    ? "Edita esta mensagem, apaga as seguintes e gera nova resposta do NPC"
                    : "Edita esta resposta e apaga as mensagens seguintes para continuar daqui")
                  : "Editando apenas o texto desta mensagem")
                : "";
              const d = h.deltas;
              const deltaChips = (!isOut && d) ? [
                d.trustDelta ? `<span class="ns-wa-delta-chip ${d.trustDelta > 0 ? "is-pos" : "is-neg"}">Conf ${d.trustDelta > 0 ? "+" : ""}${Number(d.trustDelta).toFixed(2)}</span>` : "",
                d.friendshipDelta ? `<span class="ns-wa-delta-chip ${d.friendshipDelta > 0 ? "is-pos" : "is-neg"}">Amiz ${d.friendshipDelta > 0 ? "+" : ""}${Number(d.friendshipDelta).toFixed(2)}</span>` : "",
                d.romanceDelta ? `<span class="ns-wa-delta-chip ${d.romanceDelta > 0 ? "is-pos" : "is-neg"}">Rom ${d.romanceDelta > 0 ? "+" : ""}${Number(d.romanceDelta).toFixed(2)}</span>` : ""
              ].filter(Boolean).join("") : "";
              let timingBadgeHtml = "";
              if (!isOut && h.timings) {
                const sttS = Math.max(0, Number(h.timings.sttMs) || 0) / 1000;
                const llmS = Math.max(0, Number(h.timings.llmMs) || 0) / 1000;
                const ttsS = Math.max(0, Number(h.timings.ttsMs) || 0) / 1000;
                const totalS = Number.isFinite(Number(h.timings.totalMs))
                  ? Math.max(0, Number(h.timings.totalMs)) / 1000
                  : (sttS + llmS + ttsS);
                timingBadgeHtml = `<span class="ns-wa-bubble-timings">Transc ${sttS.toFixed(2)}s &bull; LLM ${llmS.toFixed(2)}s &bull; TTS ${ttsS.toFixed(2)}s &bull; <span class="ns-wa-time-total">Total ${totalS.toFixed(2)}s</span></span>`;
              }
              let detailedPromptHtml = "";
              if (!isOut && state.chatDetailed) {
                const pText = String(h.promptSent || "").trim();
                detailedPromptHtml = `
                  <div class="ns-wa-prompt-box" data-detailed-prompt-box>
                    <div class="ns-wa-prompt-head">
                      <span>Prompt completo recebido pela LLM</span>
                      ${pText ? `<button type="button" class="ns-btn ns-btn-xs" data-copy-prompt-idx="${visIdx}">Copiar</button>` : ""}
                    </div>
                    ${pText
                      ? `<pre class="ns-wa-prompt-pre">${esc(pText)}</pre>`
                      : `<div class="ns-wa-prompt-empty">Prompt completo não armazenado para esta mensagem antiga. Novas respostas exibem o prompt completo aqui.</div>`}
                  </div>
                `;
              }
              return `
                <div class="ns-wa-row ${isOut ? "is-out" : "is-in"} ${isMenuOpen ? "has-menu-open" : ""}" data-group-msg-idx="${groupIdx}">
                  <div class="ns-wa-bubble ${isOut ? "is-out" : "is-in"}">
                    <div class="ns-wa-bubble-sender">
                      <div class="ns-wa-bubble-sender-info">
                        ${isOut
                          ? `<span class="ns-wa-sender-tag ${isNpcMsg ? "is-npc" : "is-player"}">Enviado por: ${esc(authorLabel)}</span><span style="font-size:10.5px; color:#94a3b8; font-weight:500;">para ${esc(recipientLabel)}</span>`
                          : `<span>${esc(authorLabel)}</span><span class="ns-wa-sender-tag ${isNpcMsg ? "is-npc" : "is-player"}">para ${esc(recipientLabel)}</span>`}
                      </div>
                      ${!isPending ? `
                        <div class="ns-wa-msg-menu-wrap">
                          <button
                            type="button"
                            class="ns-wa-msg-menu-btn ${isMenuOpen ? "is-open" : ""}"
                            data-msg-menu-toggle="${groupIdx}"
                            title="Opções da mensagem"
                            aria-label="Opções da mensagem"
                            aria-expanded="${isMenuOpen ? "true" : "false"}"
                            ${state.chatSending ? "disabled" : ""}
                          >
                            <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true">
                              <circle cx="12" cy="5" r="2"/>
                              <circle cx="12" cy="12" r="2"/>
                              <circle cx="12" cy="19" r="2"/>
                            </svg>
                          </button>
                          ${isMenuOpen ? `
                            <div class="ns-wa-msg-menu ${isOut ? "is-align-right" : "is-align-left"} ${visIdx >= visibleMessages.length - 2 ? "is-up" : ""}" data-msg-menu-idx="${groupIdx}" role="menu">
                              <button type="button" class="ns-wa-msg-menu-item" data-msg-action="edit" data-msg-idx="${groupIdx}" role="menuitem">
                                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
                                <span>Editar mensagem</span>
                              </button>
                              <button type="button" class="ns-wa-msg-menu-item is-accent" data-msg-action="edit-continue" data-msg-idx="${groupIdx}" role="menuitem">
                                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><polygon points="6 3 20 12 6 21 6 3"/></svg>
                                <span>Editar e prosseguir a partir daqui</span>
                              </button>
                              <div class="ns-wa-msg-menu-sep"></div>
                              <button type="button" class="ns-wa-msg-menu-item is-danger" data-msg-action="delete" data-msg-idx="${groupIdx}" role="menuitem">
                                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>
                                <span>Apagar mensagem</span>
                              </button>
                              <button type="button" class="ns-wa-msg-menu-item is-danger" data-msg-action="truncate" data-msg-idx="${groupIdx}" role="menuitem">
                                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="m8 6 4 4 4-4"/><path d="M5 10h14l-1 10H6L5 10Z"/></svg>
                                <span>Apagar toda a conversa daqui pra frente</span>
                              </button>
                            </div>
                          ` : ""}
                        </div>
                      ` : ""}
                    </div>
                    ${isEditing ? `
                      <div class="ns-wa-edit-box">
                        <textarea id="nsChatInlineEditTextarea" class="ns-textarea ns-wa-edit-textarea" rows="2">${esc(state.chatEditing.draftText)}</textarea>
                        <div class="ns-wa-edit-foot">
                          <span class="ns-wa-edit-hint">${esc(editHintText)}</span>
                          <div class="ns-wa-edit-btns">
                            <button type="button" class="ns-btn ns-btn-xs" id="nsChatInlineEditCancel">Cancelar</button>
                            <button type="button" class="ns-btn ns-btn-xs ns-btn-primary" id="nsChatInlineEditSave">
                              ${state.chatEditing.mode === "edit-continue" ? "Salvar e Prosseguir" : "Salvar"}
                            </button>
                          </div>
                        </div>
                      </div>
                    ` : `<div class="ns-wa-bubble-text">${esc(h.text)}</div>`}
                    ${detailedPromptHtml}
                    <div class="ns-wa-bubble-meta">
                      ${timingBadgeHtml}
                      ${deltaChips}
                      ${h.editedAt ? `<span class="ns-wa-edited-tag" title="Editada">editada</span>` : ""}
                      <span>${esc(formatChatTime(h.ts))}</span>
                    </div>
                  </div>
                </div>
              `;
            }).join(""))}
            ${state.chatSending ? `
              <div class="ns-wa-row is-in">
                <div class="ns-wa-bubble is-in">
                  <div class="ns-wa-bubble-sender"><span>${esc(targetNpc.fullname)}</span></div>
                  <div class="ns-wa-bubble-text" style="color:#94a3b8; font-style:italic;">digitando resposta para ${esc(activeSender.name)}...</div>
                </div>
              </div>
            ` : ""}
          </div>

          <footer class="ns-wa-composer">
            ${state.chatError ? `<div class="ns-alert ns-alert-error" style="padding:7px 10px; font-size:12px;"><span>${esc(state.chatError)}</span></div>` : ""}
            <div class="ns-wa-sender-bar">
              <label for="nsChatSenderSelect">Enviando como:</label>
              <select id="nsChatSenderSelect" class="ns-select">
                ${senderOptions.map((opt) => `
                  <option value="${esc(opt.key)}" ${state.chatSenderKey === opt.key ? "selected" : ""}>
                    ${esc(opt.info.name)} — Conf ${opt.info.trustInfo.score.toFixed(2)} | Amiz ${opt.info.friendInfo.score.toFixed(2)} | Rom ${opt.info.romInfo.disabled ? "Bloq." : opt.info.romInfo.score.toFixed(2)}
                  </option>
                `).join("")}
              </select>
            </div>
            <div class="ns-wa-mic-status" id="nsChatMicStatus" style="display:none;"></div>
            <div class="ns-wa-input-row">
              <div class="ns-wa-input-wrap">
                <textarea
                  id="nsChatInput"
                  class="ns-textarea ns-wa-input"
                  rows="1"
                  placeholder="Mensagem de ${esc(activeSender.name)} para ${esc(targetNpc.fullname)}..."
                  ${state.chatSending ? "disabled" : ""}
                >${esc(state.chatInputByTarget[targetNpc.id] || "")}</textarea>
                <button
                  type="button"
                  class="ns-wa-mic-btn"
                  id="nsChatMicBtn"
                  title="Gravar áudio com Transcriber para preencher o texto"
                  aria-label="Gravar áudio e transcrever para o campo de texto"
                  ${state.chatSending ? "disabled" : ""}
                >
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Z"/><path d="M19 11a7 7 0 0 1-14 0"/><path d="M12 18v4"/><path d="M8 22h8"/></svg>
                </button>
              </div>
              <button type="button" class="ns-wa-send-btn" id="nsChatSendBtn" ${state.chatSending ? "disabled" : ""}>
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>
                <span>Enviar</span>
              </button>
            </div>
          </footer>
        </section>

        <!-- Coluna Direita: Relações com Player e Outros NPCs -->
        <aside class="ns-wa-rel-panel">
          <div class="ns-wa-rel-header">
            <div class="ns-wa-rel-title">Níveis de Relação</div>
            <div class="ns-wa-rel-sub">${esc(targetNpc.fullname)} com Player e ${otherNpcs.length} NPC(s)</div>
          </div>
          <div class="ns-wa-rel-scroll">
            ${senderOptions.map((opt) => renderRelSlidersCard(opt.info, opt.key === "player")).join("")}
            ${otherNpcs.length === 0 ? `<div class="ns-wa-empty" style="margin:6px 0;">Crie mais um NPC na lista para conversar entre NPCs e gerenciar as relações entre eles.</div>` : ""}
          </div>
        </aside>
      </div>
    `;

    hydrateChatAvatars(container);

    const messagesEl = container.querySelector("#nsWaMessages");
    if (messagesEl) {
      if (typeof state.chatPreserveScrollTop === "number") {
        messagesEl.scrollTop = state.chatPreserveScrollTop;
        state.chatPreserveScrollTop = null;
      } else {
        messagesEl.scrollTop = messagesEl.scrollHeight;
      }

      const openMenu = messagesEl.querySelector(".ns-wa-msg-menu");
      if (openMenu) {
        const msgsRect = messagesEl.getBoundingClientRect();
        const menuRect = openMenu.getBoundingClientRect();
        if (menuRect.right > msgsRect.right - 8) {
          openMenu.style.left = "auto";
          openMenu.style.right = "0";
        } else if (menuRect.left < msgsRect.left + 8) {
          openMenu.style.left = "0";
          openMenu.style.right = "auto";
        }
        const refreshedRect = openMenu.getBoundingClientRect();
        if (!openMenu.classList.contains("is-up") && refreshedRect.bottom > msgsRect.bottom - 8) {
          openMenu.classList.add("is-up");
        }
      }
    }

    container.querySelectorAll("[data-msg-menu-toggle]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const idx = Number(btn.dataset.msgMenuToggle);
        if (!Number.isInteger(idx) || state.chatSending) return;
        state.chatOpenMenuGroupIdx = state.chatOpenMenuGroupIdx === idx ? null : idx;
        rerenderChatPreservingScroll();
      });
    });

    container.querySelectorAll("[data-msg-action]").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const action = btn.dataset.msgAction;
        const idx = Number(btn.dataset.msgIdx);
        if (!Number.isInteger(idx) || state.chatSending) return;
        if (action === "edit") startInlineMessageEdit(idx, "edit");
        else if (action === "edit-continue") startInlineMessageEdit(idx, "edit-continue");
        else if (action === "delete") await deleteSingleChatMessage(idx);
        else if (action === "truncate") await truncateChatFromMessage(idx);
      });
    });

    const inlineEditTa = container.querySelector("#nsChatInlineEditTextarea");
    if (inlineEditTa && state.chatEditing) {
      autoFitTextareaHeight(inlineEditTa, 64);
      inlineEditTa.addEventListener("input", (e) => {
        if (state.chatEditing) state.chatEditing.draftText = e.target.value;
        autoFitTextareaHeight(inlineEditTa, 64);
      });
      inlineEditTa.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          state.chatEditing = null;
          rerenderChatPreservingScroll();
        } else if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          void submitInlineMessageEdit(targetNpc);
        }
      });
    }
    container.querySelector("#nsChatInlineEditCancel")?.addEventListener("click", () => {
      state.chatEditing = null;
      rerenderChatPreservingScroll();
    });
    container.querySelector("#nsChatInlineEditSave")?.addEventListener("click", () => {
      void submitInlineMessageEdit(targetNpc);
    });

    if (state.chatOpenMenuGroupIdx !== null) {
      const onDocClick = (e) => {
        if (e.target?.closest?.(".ns-wa-msg-menu-wrap")) return;
        state.chatOpenMenuGroupIdx = null;
        rerenderChatPreservingScroll();
      };
      const onDocKey = (e) => {
        if (e.key === "Escape" && state.chatOpenMenuGroupIdx !== null) {
          state.chatOpenMenuGroupIdx = null;
          rerenderChatPreservingScroll();
        }
      };
      document.addEventListener("click", onDocClick);
      document.addEventListener("keydown", onDocKey);
      chatMenuDismissCleanup = () => {
        document.removeEventListener("click", onDocClick);
        document.removeEventListener("keydown", onDocKey);
      };
    }

    container.querySelector("#nsChatBackGallery")?.addEventListener("click", () => navigateToScreen(0));

    applyChatMicDomState(container, targetNpc);
    container.querySelector("#nsChatMicBtn")?.addEventListener("click", () => {
      toggleChatMicForTarget(targetNpc, container);
    });

    const contactSearchEl = container.querySelector("#nsChatContactSearch");
    contactSearchEl?.addEventListener("input", (e) => {
      state.chatContactSearch = e.target.value;
      const pos = e.target.selectionStart;
      renderCurrentScreen();
      const nextEl = document.querySelector("#nsChatContactSearch");
      if (nextEl) {
        nextEl.focus();
        try { nextEl.setSelectionRange(pos, pos); } catch {}
      }
    });

    container.querySelectorAll("[data-chat-contact-id]").forEach((btn) => {
      btn.addEventListener("click", () => openNpcChat(btn.dataset.chatContactId));
    });

    container.querySelectorAll("[data-chat-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.chatFilter = btn.dataset.chatFilter;
        state.chatOpenMenuGroupIdx = null;
        state.chatPreserveScrollTop = null;
        renderCurrentScreen();
      });
    });

    container.querySelector("#nsChatTtsToggle")?.addEventListener("click", () => {
      state.chatTtsEnabled = !state.chatTtsEnabled;
      rerenderChatPreservingScroll();
    });

    container.querySelector("#nsChatDetailedToggle")?.addEventListener("click", () => {
      state.chatDetailed = !state.chatDetailed;
      rerenderChatPreservingScroll();
    });

    container.querySelectorAll("[data-copy-prompt-idx]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const idx = Number(btn.dataset.copyPromptIdx);
        const promptText = visibleMessages[idx]?.entry?.promptSent || "";
        if (!promptText) return;
        try {
          await navigator.clipboard?.writeText(promptText);
          btn.textContent = "Copiado!";
          setTimeout(() => { if (document.body.contains(btn)) btn.textContent = "Copiar"; }, 1400);
        } catch {}
      });
    });

    container.querySelector("#nsChatToggleRel")?.addEventListener("click", () => {
      state.chatShowRelPanel = !state.chatShowRelPanel;
      rerenderChatPreservingScroll();
    });

    container.querySelector("#nsChatClearMem")?.addEventListener("click", async () => {
      const ok = await showConfirmModal({
        title: "Limpar Histórico Unificado",
        message: "Limpar todas as mensagens e fatos da memória unificada do grupo?",
        confirmLabel: "Limpar",
        confirmDanger: true
      });
      if (!ok) return;
      const res = await ApiClient.postJson("/api/characters/memory/clear", { characterId: targetNpc.id, scope: "group" }).catch(() => null);
      if (res?.ok) {
        state.groupChat = { history: [], facts: [], loaded: true };
        state.chatOpenMenuGroupIdx = null;
        state.chatEditing = null;
        state.chatPreserveScrollTop = null;
        renderCurrentScreen();
      }
    });

    container.querySelector("#nsChatSenderSelect")?.addEventListener("change", (e) => {
      state.chatSenderKey = e.target.value || "player";
      renderCurrentScreen();
      setTimeout(() => document.querySelector("#nsChatInput")?.focus(), 10);
    });

    container.querySelectorAll("[data-use-sender]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.chatSenderKey = btn.dataset.useSender || "player";
        renderCurrentScreen();
        setTimeout(() => document.querySelector("#nsChatInput")?.focus(), 10);
      });
    });

    container.querySelectorAll("[data-rel-slider]").forEach((slider) => {
      slider.addEventListener("input", (e) => {
        const whoKey = e.target.dataset.relSlider;
        const field = e.target.dataset.relField;
        const other = whoKey === "player" ? null : state.characters.find((c) => c.id === whoKey);
        const minAge = other ? Math.min(Number(targetNpc.age) || 30, Number(other.age) || 30) : targetNpc.age;
        const info = lookupEnumLabel(field, e.target.value, minAge);
        const lbl = container.querySelector(`[data-stat-label="${whoKey}|${field}"]`);
        if (lbl) lbl.textContent = `${info.score.toFixed(2)} · Nv ${info.level}/${info.total} (${info.label})`;
      });
      slider.addEventListener("change", async (e) => {
        const whoKey = e.target.dataset.relSlider;
        const field = e.target.dataset.relField;
        await persistRelSliderChange(targetNpc, whoKey, field, e.target.value);
        renderCurrentScreen();
      });
    });

    const chatInput = container.querySelector("#nsChatInput");
    chatInput?.addEventListener("input", (e) => {
      state.chatInputByTarget[targetNpc.id] = e.target.value;
      if (!String(e.target.value || "").trim()) {
        state.chatSttMsByTarget[targetNpc.id] = 0;
      }
    });
    chatInput?.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        sendWhatsAppChatMessage(targetNpc, container);
      }
    });

    container.querySelector("#nsChatSendBtn")?.addEventListener("click", () => {
      sendWhatsAppChatMessage(targetNpc, container);
    });
  }

  /* --------------------------------------------------------------------------
   * 17. Orquestração & Exportação Global (window.NpcStudio)
   * -------------------------------------------------------------------------- */

  function renderCurrentScreen() {
    if (chatMenuDismissCleanup) {
      chatMenuDismissCleanup();
      chatMenuDismissCleanup = null;
    }
    const section = document.getElementById(ROOT_ID);
    if (!section) return;
    let root = section.querySelector(".ns-root");
    if (!root) {
      root = document.createElement("div");
      root.className = "ns-root";
      section.replaceChildren(root);
    }

    if (state.screen === "chat") renderScreenChat(root);
    else if (state.screen === 1 && state.draft) renderScreenIdentity(root);
    else if (state.screen === 2 && state.draft) renderScreenProfession(root);
    else if (state.screen === 3 && state.draft) renderScreenAppearance(root);
    else if (state.screen === 4 && state.draft) renderScreenInventory(root);
    else if (state.screen === 5 && state.draft) renderScreenSpawn(root);
    else renderScreenGallery(root);
  }

  async function refreshVoices(providerOverride) {
    const qs = providerOverride ? `?provider=${encodeURIComponent(providerOverride)}` : "";
    const voicesRes = await ApiClient.getJson(`/api/voices${qs}`, null);
    if (voicesRes?.ok && Array.isArray(voicesRes.voices)) {
      state.voices = voicesRes.voices.map(String);
      state.voiceLanguages = Array.isArray(voicesRes.languages) && voicesRes.languages.length ? voicesRes.languages : ["pt-br"];
      state.voiceProvider = voicesRes.activeProvider || providerOverride || state.voiceProvider || "kokoro";
      if (state.screen === 3) renderCurrentScreen();
    }
  }

  async function open() {
    const section = document.getElementById(ROOT_ID);
    if (!section) return;

    if (!state.initialized) {
      state.initialized = true;
      renderCurrentScreen();
      await ensureSupportingData();
      renderCurrentScreen();
      return;
    }

    // Atualiza lista de NPCs ao retornar à aba se estiver na galeria ou chat
    if (state.screen === 0) {
      const res = await ApiClient.getJson("/api/characters", null);
      if (res && Array.isArray(res.characters)) {
        state.characters = res.characters;
      }
      renderCurrentScreen();
    } else if (state.screen === "chat") {
      const target = state.characters.find((c) => c.id === state.chatTargetId);
      if (target) await loadChatTargetData(target);
      renderCurrentScreen();
    } else if (state.screen === 1) {
      setTimeout(() => autoFitTextareaHeight(document.querySelector("#nsStep1Desc"), 140), 20);
    } else if (state.screen === 3) {
      void refreshVoices();
      setTimeout(() => state.viewportCtrl?.resize?.(), 40);
    } else if (state.screen === 5) {
      setTimeout(() => resizeAndDrawSpawnMap(), 40);
    }
  }

  window.NpcStudio = {
    open,
    refreshVoices,
    getState: () => state,
    calculateLocalWeight: (draft) => calculateLocalWeight(draft || state.draft)
  };
})();
