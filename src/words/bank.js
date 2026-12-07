// The themed word bank (data/bank/<lang>.json): everyday words with a clue, used by word search
// (theme lists), crossword (clues) and hangman (word and hint). Each entry gets `letters`, the
// word as it is written on a board (see lang.js).
import { readFileSync } from "node:fs";
import { LANGS, isPlain, normalize } from "./lang.js";

const banks = new Map();

export function loadBank(lang) {
  if (banks.has(lang)) return banks.get(lang);
  const raw = JSON.parse(readFileSync(new URL(`../../data/bank/${lang}.json`, import.meta.url), "utf8"));
  const themes = raw.themes.map((theme) => ({
    id: theme.id,
    label: theme.label,
    words: theme.words.map(([word, clue]) => {
      const letters = normalize(word, lang);
      if (!isPlain(letters, lang)) throw new Error(`${lang} bank: "${word}" is not plain letters`);
      return { word, clue, letters, theme: theme.id };
    })
  }));
  const bank = {
    lang,
    themes,
    byId: new Map(themes.map((t) => [t.id, t])),
    all: themes.flatMap((t) => t.words)
  };
  banks.set(lang, bank);
  return bank;
}

export function themeList(lang) {
  return loadBank(lang).themes.map(({ id, label, words }) => ({ id, label, count: words.length }));
}

export function languages() {
  return Object.entries(LANGS).map(([id, { label }]) => ({ id, label }));
}

// The entries of one theme, or of all themes for "mixed"; null for an unknown theme.
export function themeWords(lang, theme) {
  const bank = loadBank(lang);
  if (theme === "mixed") return bank.all;
  return bank.byId.get(theme)?.words ?? null;
}

export function themeLabel(lang, theme) {
  return theme === "mixed" ? { en: "Mixed", fr: "Mélange", es: "Mezcla" }[lang] : loadBank(lang).byId.get(theme).label;
}

// For a word as written ("cœur") the display form of each board letter (C, Œ... -> C, O, E with
// accents kept where one letter stays one letter: "éte" -> É, T, É).
export function displayLetters(word, lang) {
  const out = [];
  for (const ch of word) {
    const letters = normalize(ch, lang);
    if (letters.length === 1) out.push(ch.toUpperCase());
    else out.push(...letters);
  }
  return out;
}
