// Options shared by the word games: language and theme, checked against the bank.
import { HttpError } from "../http.js";
import { LANGS, isLang } from "../words/lang.js";
import { themeList, themeWords } from "../words/bank.js";

export const DIFFICULTIES = ["easy", "medium", "hard"];

export function wordOptions(extra = {}) {
  return {
    languages: Object.entries(LANGS).map(([id, { label }]) => ({ id, label, themes: themeList(id) })),
    difficulties: DIFFICULTIES,
    ...extra
  };
}

export function readLangTheme(payload) {
  if (!isLang(payload.lang)) throw new HttpError(400, "lang must be en, fr or es.");
  const theme = payload.theme ?? "mixed";
  const words = typeof theme === "string" ? themeWords(payload.lang, theme) : null;
  if (!words) throw new HttpError(400, "Unknown theme.");
  return { lang: payload.lang, theme, words };
}
