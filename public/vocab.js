// Shared by the language games (matching, vocabquiz, flashcards): the From / To / Theme /
// Difficulty pickers, a word with its Russian reading, and reading a word aloud with the
// browser's own speech (nothing leaves the device).
import { $, el } from "/common.js";

let voices = {};

export function setupVocab(options, key) {
  voices = Object.fromEntries(options.languages.map((l) => [l.id, l.speech]));
  const saved = JSON.parse(localStorage.getItem(key) ?? "{}");
  const from = $("#from");
  const to = $("#to");
  const theme = $("#theme");
  const difficulty = $("#difficulty");
  for (const select of [from, to]) {
    for (const l of options.languages) select.append(el("option", { value: l.id, text: l.label }));
  }
  theme.append(el("option", { value: "mixed", text: "Mixed" }));
  for (const t of options.themes) theme.append(el("option", { value: t.id, text: t.label }));
  for (const d of options.difficulties) difficulty.append(el("option", { value: d, text: d[0].toUpperCase() + d.slice(1) }));
  from.value = saved.from ?? "en";
  to.value = saved.to ?? (from.value === "fr" ? "it" : "fr");
  theme.value = [...theme.options].some((o) => o.value === saved.theme) ? saved.theme : "mixed";
  difficulty.value = saved.difficulty ?? "medium";
  // The same language on both sides: the other side moves.
  const keepApart = (changed, other) => () => {
    if (changed.value !== other.value) return;
    other.value = options.languages.find((l) => l.id !== changed.value).id;
  };
  from.addEventListener("change", keepApart(from, to));
  to.addEventListener("change", keepApart(to, from));
  $("#swap")?.addEventListener("click", () => {
    [from.value, to.value] = [to.value, from.value];
  });
  return () => {
    const value = { from: from.value, to: to.value, theme: theme.value, difficulty: difficulty.value };
    localStorage.setItem(key, JSON.stringify(value));
    return value;
  };
}

export const canSpeak = () => "speechSynthesis" in window;

export function speak(text, lang) {
  if (!canSpeak()) return;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = voices[lang] ?? lang;
  utterance.rate = 0.9;
  speechSynthesis.cancel();
  speechSynthesis.speak(utterance);
}

// A word, its reading under it (Russian), and a button to hear it.
export function wordNode(word, lang, { tag = "span", cls = "vocab-word", sayIt = true } = {}) {
  return el(tag, { class: cls, lang },
    el("span", { class: "vocab-text", text: word.text }),
    word.reading ? el("span", { class: "vocab-reading", text: word.reading }) : null,
    sayIt && canSpeak() ? el("button", {
      class: "say", type: "button", "aria-label": `Hear "${word.text}"`, title: "Hear it", text: "🔊\uFE0E",
      onclick: (event) => { event.stopPropagation(); speak(word.text, lang); }
    }) : null);
}

export function vocabStats(node, stats, label = "Best score") {
  const parts = [["Played", stats.played]];
  if (stats.bestScore !== null && stats.bestScore !== undefined && stats.bestScore !== -Infinity) parts.push([label, stats.bestScore]);
  node.replaceChildren(...parts.map(([name, value]) => el("span", {}, `${name} `, el("strong", { text: String(value) }))));
}
