// Word search: themed words hidden in a square of letters. Easy: across and down; medium: also
// diagonals; hard: every direction, backwards included. The free squares are filled with
// letters drawn with the language's own letter frequencies, so the grid "looks" French or
// Spanish. The server checks each selection (start and end square).
import { HttpError } from "../http.js";
import { choice, shuffle } from "../plays.js";
import { displayLetters, themeLabel } from "../words/bank.js";
import { loadTiles } from "../words/dictionary.js";
import { DIFFICULTIES, readLangTheme, wordOptions } from "./common.js";

const LEVELS = {
  easy: { size: 10, words: 8, dirs: [[0, 1], [1, 0]] },
  medium: { size: 12, words: 11, dirs: [[0, 1], [1, 0], [1, 1], [-1, 1]] },
  hard: { size: 15, words: 15, dirs: [[0, 1], [1, 0], [1, 1], [-1, 1], [0, -1], [-1, 0], [-1, -1], [1, -1]] }
};

function weightedLetter(lang) {
  const { frequency } = loadTiles(lang);
  const entries = Object.entries(frequency);
  const total = entries.reduce((n, [, f]) => n + f, 0);
  return () => {
    let x = Math.random() * total;
    for (const [ch, f] of entries) if ((x -= f) <= 0) return ch;
    return entries[0][0];
  };
}

export function generate(lang, entries, difficulty) {
  const { size, words: wanted, dirs } = LEVELS[difficulty];
  const grid = Array.from({ length: size }, () => new Array(size).fill(null));
  const placed = [];
  const pool = shuffle(entries.filter((e) => e.letters.length >= 3 && e.letters.length <= size));
  for (const entry of pool) {
    if (placed.length === wanted) break;
    if (placed.some((p) => p.letters === entry.letters)) continue;
    const letters = [...entry.letters];
    for (let attempt = 0; attempt < 150; attempt += 1) {
      const [dr, dc] = dirs[Math.floor(Math.random() * dirs.length)];
      const r = Math.floor(Math.random() * size);
      const c = Math.floor(Math.random() * size);
      const endR = r + dr * (letters.length - 1);
      const endC = c + dc * (letters.length - 1);
      if (endR < 0 || endR >= size || endC < 0 || endC >= size) continue;
      if (!letters.every((ch, i) => [null, ch].includes(grid[r + dr * i][c + dc * i]))) continue;
      letters.forEach((ch, i) => { grid[r + dr * i][c + dc * i] = ch; });
      placed.push({ word: entry.word, letters: entry.letters, r, c, dr, dc });
      break;
    }
  }
  const letter = weightedLetter(lang);
  const rows = grid.map((row) => row.map((ch) => ch ?? letter()));
  return { size, rows, words: placed };
}

function lettersBetween(rows, [r1, c1], [r2, c2]) {
  const dr = Math.sign(r2 - r1);
  const dc = Math.sign(c2 - c1);
  const length = Math.max(Math.abs(r2 - r1), Math.abs(c2 - c1)) + 1;
  if ((r1 !== r2 && c1 !== c2 && Math.abs(r2 - r1) !== Math.abs(c2 - c1))) return null;
  let text = "";
  for (let i = 0; i < length; i += 1) text += rows[r1 + dr * i][c1 + dc * i];
  return text;
}

function cell(value, size) {
  if (!Array.isArray(value) || value.length !== 2 ||
      !value.every((n) => Number.isInteger(n) && n >= 0 && n < size)) {
    throw new HttpError(400, "from and to must be [row, column] squares on the grid.");
  }
  return value;
}

export const wordsearch = {
  id: "wordsearch",
  options: () => wordOptions(),

  create(payload) {
    const { lang, theme, words } = readLangTheme(payload);
    const difficulty = choice(payload.difficulty, DIFFICULTIES, "difficulty", "medium");
    const puzzle = generate(lang, words, difficulty);
    return {
      lang,
      state: { ...puzzle, theme, themeLabel: themeLabel(lang, theme), difficulty, found: [], selections: 0 }
    };
  },

  act(state, payload) {
    if (payload.action !== "find") throw new HttpError(400, "action must be find.");
    const from = cell(payload.from, state.size);
    const to = cell(payload.to, state.size);
    const text = lettersBetween(state.rows, from, to);
    state.selections += 1;
    const backwards = text ? [...text].reverse().join("") : null;
    const index = text === null ? -1 : state.words.findIndex((w, i) =>
      !state.found.some((f) => f.index === i) && (w.letters === text || w.letters === backwards));
    if (index < 0) return { reply: { found: false } };
    state.found.push({ index, from, to });
    const done = state.found.length === state.words.length;
    return { status: done ? "won" : "playing", reply: { found: true, index } };
  },

  view(state, status, lang) {
    return {
      size: state.size,
      rows: state.rows,
      theme: state.themeLabel,
      difficulty: state.difficulty,
      words: state.words.map((w) => ({ word: w.word, display: displayLetters(w.word, lang).join("") })),
      found: state.found,
      // Placements of the words not found are only shown once the game is over.
      solution: status === "playing" ? null : state.words.map(({ r, c, dr, dc, letters }) =>
        ({ from: [r, c], to: [r + dr * (letters.length - 1), c + dc * (letters.length - 1)] }))
    };
  }
};
