// The three word-game languages and how a word becomes letters on a board: upper case, accents
// dropped (É -> E, Ç -> C, Œ -> OE), as in French and Spanish crosswords. Spanish keeps Ñ as its
// own letter.
export const LANGS = {
  en: { label: "English", alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ" },
  fr: { label: "Français", alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ" },
  es: { label: "Español", alphabet: "ABCDEFGHIJKLMNÑOPQRSTUVWXYZ" }
};

const KEEP_N_TILDE = "";

export function isLang(value) {
  return typeof value === "string" && Object.hasOwn(LANGS, value);
}

export function normalize(word, lang) {
  let text = String(word).trim().toUpperCase();
  if (lang === "es") text = text.replaceAll("Ñ", KEEP_N_TILDE);
  text = text.replaceAll("Œ", "OE").replaceAll("Æ", "AE").normalize("NFD").replace(/[̀-ͯ]/g, "");
  if (lang === "es") text = text.replaceAll(KEEP_N_TILDE, "Ñ");
  return text;
}

// Only letters of the language's alphabet (no spaces, hyphens or apostrophes).
export function isPlain(letters, lang) {
  const alphabet = LANGS[lang].alphabet;
  for (const ch of letters) if (!alphabet.includes(ch)) return false;
  return letters.length > 0;
}
