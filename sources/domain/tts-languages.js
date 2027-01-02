/**
 * Living Survivors AI - sources/domain/tts-languages.js
 * Enum oficial e fonte única de verdade dos idiomas suportados pelos motores TTS.
 */

const TtsLanguageEnum = Object.freeze({
  PT_BR: Object.freeze({ key: "PT_BR", code: "pt-br", label: "Português (Brasil)", shortLabel: "PT-BR" }),
  EN_US: Object.freeze({ key: "EN_US", code: "en-us", label: "Inglês (EUA)", shortLabel: "EN-US" }),
  EN_GB: Object.freeze({ key: "EN_GB", code: "en-gb", label: "Inglês (Reino Unido)", shortLabel: "EN-GB" }),
  ES: Object.freeze({ key: "ES", code: "es", label: "Espanhol", shortLabel: "ES" }),
  FR: Object.freeze({ key: "FR", code: "fr", label: "Francês", shortLabel: "FR" }),
  DE: Object.freeze({ key: "DE", code: "de", label: "Alemão", shortLabel: "DE" }),
  IT: Object.freeze({ key: "IT", code: "it", label: "Italiano", shortLabel: "IT" }),
  JA: Object.freeze({ key: "JA", code: "ja", label: "Japonês", shortLabel: "JA" }),
  KO: Object.freeze({ key: "KO", code: "ko", label: "Coreano", shortLabel: "KO" }),
  ZH: Object.freeze({ key: "ZH", code: "zh", label: "Chinês (Mandarim)", shortLabel: "ZH" }),
  RU: Object.freeze({ key: "RU", code: "ru", label: "Russo", shortLabel: "RU" }),
  HI: Object.freeze({ key: "HI", code: "hi", label: "Hindi", shortLabel: "HI" }),
  AR: Object.freeze({ key: "AR", code: "ar", label: "Árabe", shortLabel: "AR" }),
  NL: Object.freeze({ key: "NL", code: "nl", label: "Holandês", shortLabel: "NL" }),
  PL: Object.freeze({ key: "PL", code: "pl", label: "Polonês", shortLabel: "PL" }),
  SV: Object.freeze({ key: "SV", code: "sv", label: "Sueco", shortLabel: "SV" }),
  TR: Object.freeze({ key: "TR", code: "tr", label: "Turco", shortLabel: "TR" }),
  UK: Object.freeze({ key: "UK", code: "uk", label: "Ucraniano", shortLabel: "UK" }),
  DA: Object.freeze({ key: "DA", code: "da", label: "Dinamarquês", shortLabel: "DA" }),
  EL: Object.freeze({ key: "EL", code: "el", label: "Grego", shortLabel: "EL" }),
  FI: Object.freeze({ key: "FI", code: "fi", label: "Finlandês", shortLabel: "FI" }),
  HE: Object.freeze({ key: "HE", code: "he", label: "Hebraico", shortLabel: "HE" }),
  MS: Object.freeze({ key: "MS", code: "ms", label: "Malaio", shortLabel: "MS" }),
  NO: Object.freeze({ key: "NO", code: "no", label: "Norueguês", shortLabel: "NO" }),
  SW: Object.freeze({ key: "SW", code: "sw", label: "Suaíli", shortLabel: "SW" }),
  CS: Object.freeze({ key: "CS", code: "cs", label: "Tcheco", shortLabel: "CS" }),
  HU: Object.freeze({ key: "HU", code: "hu", label: "Húngaro", shortLabel: "HU" }),
  RO: Object.freeze({ key: "RO", code: "ro", label: "Romeno", shortLabel: "RO" }),
  SK: Object.freeze({ key: "SK", code: "sk", label: "Eslovaco", shortLabel: "SK" }),
  BG: Object.freeze({ key: "BG", code: "bg", label: "Búlgaro", shortLabel: "BG" }),
  VI: Object.freeze({ key: "VI", code: "vi", label: "Vietnamita", shortLabel: "VI" }),
  ID: Object.freeze({ key: "ID", code: "id", label: "Indonésio", shortLabel: "ID" }),
  TH: Object.freeze({ key: "TH", code: "th", label: "Tailandês", shortLabel: "TH" }),
  TL: Object.freeze({ key: "TL", code: "tl", label: "Tagalo", shortLabel: "TL" }),
  KA: Object.freeze({ key: "KA", code: "ka", label: "Georgiano", shortLabel: "KA" }),
  BN: Object.freeze({ key: "BN", code: "bn", label: "Bengali", shortLabel: "BN" }),
  TA: Object.freeze({ key: "TA", code: "ta", label: "Tâmil", shortLabel: "TA" }),
  TE: Object.freeze({ key: "TE", code: "te", label: "Télugo", shortLabel: "TE" }),
  MR: Object.freeze({ key: "MR", code: "mr", label: "Marata", shortLabel: "MR" }),
  GU: Object.freeze({ key: "GU", code: "gu", label: "Guzerate", shortLabel: "GU" }),
  KN: Object.freeze({ key: "KN", code: "kn", label: "Canarês", shortLabel: "KN" }),
  ML: Object.freeze({ key: "ML", code: "ml", label: "Malaiala", shortLabel: "ML" }),
  PA: Object.freeze({ key: "PA", code: "pa", label: "Panjabi", shortLabel: "PA" }),
  OR: Object.freeze({ key: "OR", code: "or", label: "Oriá", shortLabel: "OR" }),
  UR: Object.freeze({ key: "UR", code: "ur", label: "Urdu", shortLabel: "UR" })
});

const BY_CODE = new Map(Object.values(TtsLanguageEnum).map((entry) => [entry.code, entry]));
const LANGUAGE_ALIASES = Object.freeze({
  pt: "pt-br",
  "pt-pt": "pt-br",
  en: "en-us",
  "es-es": "es",
  "es-419": "es",
  "zh-cn": "zh",
  "zh-tw": "zh",
  "ja-jp": "ja",
  "ko-kr": "ko",
  "fr-fr": "fr",
  "de-de": "de",
  "it-it": "it",
  "ru-ru": "ru"
});

const PRIMARY_ORDER = ["pt-br", "en-us", "en-gb", "es", "fr", "de", "it", "ja", "ko", "zh", "ru"];

function normalizeTtsLanguage(value, fallback = "pt-br") {
  const raw = String(value || "").trim().toLowerCase().replace(/_/g, "-");
  if (BY_CODE.has(raw)) return raw;
  const aliased = LANGUAGE_ALIASES[raw];
  if (aliased && BY_CODE.has(aliased)) return aliased;
  const base = raw.split("-")[0];
  if (BY_CODE.has(base)) return base;
  if (LANGUAGE_ALIASES[base] && BY_CODE.has(LANGUAGE_ALIASES[base])) return LANGUAGE_ALIASES[base];
  return BY_CODE.has(fallback) ? fallback : "pt-br";
}

function getTtsLanguageInfo(code) {
  const normalized = normalizeTtsLanguage(code);
  return BY_CODE.get(normalized) || TtsLanguageEnum.PT_BR;
}

function getAllTtsLanguages() {
  const primarySet = new Set(PRIMARY_ORDER);
  const primaries = PRIMARY_ORDER.map((code) => BY_CODE.get(code)).filter(Boolean);
  const others = Object.values(TtsLanguageEnum)
    .filter((entry) => !primarySet.has(entry.code))
    .sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
  return [...primaries, ...others];
}

function isLanguageSupportedByModel(model, languageCode) {
  const languages = Array.isArray(model?.languages) ? model.languages : [];
  if (languages.length === 0) return false;
  const normalizedTarget = normalizeTtsLanguage(languageCode);
  return languages.some((lang) => normalizeTtsLanguage(lang) === normalizedTarget);
}

module.exports = {
  TtsLanguageEnum,
  normalizeTtsLanguage,
  getTtsLanguageInfo,
  getAllTtsLanguages,
  isLanguageSupportedByModel
};
