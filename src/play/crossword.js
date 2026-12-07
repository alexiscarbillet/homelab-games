// Crossword: a criss-cross grid built from the themed words, with their clues. The generator
// places the longest word, then keeps adding words that cross letters already on the grid
// without touching any other word side by side; it tries several orders and keeps the layout
// with the most words and crossings in the smallest area. The solution stays on the server: the
// page saves its letters, asks for a check (wrong squares) or reveals a square or a word.
import { HttpError } from "../http.js";
import { choice, shuffle } from "../plays.js";
import { themeLabel } from "../words/bank.js";
import { LANGS } from "../words/lang.js";
import { DIFFICULTIES, readLangTheme, wordOptions } from "./common.js";

const TARGET = { easy: 7, medium: 11, hard: 15 };
const ATTEMPTS = 60;

function tryLayout(entries, target) {
  const cells = new Map();   // "r,c" -> { ch, across, down }
  const placed = [];
  const key = (r, c) => `${r},${c}`;
  const at = (r, c) => cells.get(key(r, c));

  function fits(letters, r, c, across) {
    const [dr, dc] = across ? [0, 1] : [1, 0];
    if (at(r - dr, c - dc) || at(r + dr * letters.length, c + dc * letters.length)) return -1;
    let crossings = 0;
    for (let i = 0; i < letters.length; i += 1) {
      const rr = r + dr * i;
      const cc = c + dc * i;
      const existing = at(rr, cc);
      if (existing) {
        if (existing.ch !== letters[i] || existing[across ? "across" : "down"]) return -1;
        crossings += 1;
      } else if (at(rr + dc, cc + dr) || at(rr - dc, cc - dr)) {
        return -1;   // would sit side by side with another word
      }
    }
    return crossings;
  }

  function place(entry, r, c, across) {
    const [dr, dc] = across ? [0, 1] : [1, 0];
    [...entry.letters].forEach((ch, i) => {
      const k = key(r + dr * i, c + dc * i);
      const cell = cells.get(k) ?? { ch, across: false, down: false };
      cell[across ? "across" : "down"] = true;
      cells.set(k, cell);
    });
    placed.push({ entry, r, c, across });
  }

  const [first, ...rest] = entries;
  place(first, 0, 0, true);
  let crossings = 0;
  for (const entry of rest) {
    if (placed.length === target) break;
    const letters = [...entry.letters];
    let best = null;
    for (const [k, cell] of cells) {
      const [r0, c0] = k.split(",").map(Number);
      letters.forEach((ch, i) => {
        if (ch !== cell.ch) return;
        for (const across of [true, false]) {
          const r = across ? r0 : r0 - i;
          const c = across ? c0 - i : c0;
          const n = fits(letters, r, c, across);
          if (n > 0 && (!best || n > best.n || (n === best.n && Math.random() < 0.3))) best = { r, c, across, n };
        }
      });
    }
    if (best) {
      place(entry, best.r, best.c, best.across);
      crossings += best.n;
    }
  }
  const rows = [...cells.keys()].map((k) => Number(k.split(",")[0]));
  const cols = [...cells.keys()].map((k) => Number(k.split(",")[1]));
  const top = Math.min(...rows);
  const left = Math.min(...cols);
  const height = Math.max(...rows) - top + 1;
  const width = Math.max(...cols) - left + 1;
  return {
    placed: placed.map((p) => ({ ...p, r: p.r - top, c: p.c - left })),
    width, height,
    score: placed.length * 100 + crossings * 10 - width * height / 4 - Math.abs(width - height) * 3
  };
}

export function generate(entries, target) {
  const pool = entries.filter((e) => e.letters.length >= 3 && e.letters.length <= 13);
  let best = null;
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const order = shuffle([...pool]);
    // Start from one of the longer words; the rest in random order.
    const longest = order.slice(0, 8).sort((a, b) => b.letters.length - a.letters.length)[0];
    const layout = tryLayout([longest, ...order.filter((e) => e !== longest)], target);
    if (!best || layout.score > best.score) best = layout;
  }
  const solution = Array.from({ length: best.height }, () => new Array(best.width).fill("#"));
  for (const { entry, r, c, across } of best.placed) {
    [...entry.letters].forEach((ch, i) => { solution[across ? r : r + i][across ? c + i : c] = ch; });
  }
  // Number the squares where a word starts, row by row.
  const starts = [...new Set(best.placed.map((p) => p.r * best.width + p.c))].sort((a, b) => a - b);
  const number = new Map(starts.map((s, i) => [s, i + 1]));
  const clues = best.placed.map(({ entry, r, c, across }) => ({
    number: number.get(r * best.width + c), direction: across ? "across" : "down",
    r, c, length: entry.letters.length, clue: entry.clue, word: entry.word
  })).sort((a, b) => (a.direction === b.direction ? a.number - b.number : a.direction === "across" ? -1 : 1));
  return { width: best.width, height: best.height, solution: solution.map((row) => row.join("")), clues };
}

function cellsOf(clue) {
  return Array.from({ length: clue.length }, (_, i) =>
    clue.direction === "across" ? [clue.r, clue.c + i] : [clue.r + i, clue.c]);
}

function readFill(state, value, lang) {
  const alphabet = LANGS[lang].alphabet;
  if (!Array.isArray(value) || value.length !== state.height) throw new HttpError(400, "fill must have one string per row.");
  return value.map((row, r) => {
    const chars = typeof row === "string" ? [...row.toUpperCase()] : [];
    if (chars.length !== state.width) throw new HttpError(400, "fill rows must match the grid width.");
    return chars.map((ch, c) => {
      if (state.solution[r][c] === "#") return "#";
      return alphabet.includes(ch) ? ch : ".";
    }).join("");
  });
}

const setChar = (row, c, ch) => `${row.slice(0, c)}${ch}${row.slice(c + 1)}`;

export const crossword = {
  id: "crossword",
  options: () => wordOptions(),

  create(payload) {
    const { lang, theme, words } = readLangTheme(payload);
    const difficulty = choice(payload.difficulty, DIFFICULTIES, "difficulty", "medium");
    const puzzle = generate(words, TARGET[difficulty]);
    return {
      lang,
      state: {
        ...puzzle, theme: themeLabel(lang, theme), difficulty,
        fill: puzzle.solution.map((row) => row.replace(/[^#]/g, ".")), checks: 0, reveals: 0
      }
    };
  },

  act(state, payload, { lang }) {
    if (payload.fill !== undefined) state.fill = readFill(state, payload.fill, lang);
    let reply = null;
    switch (payload.action) {
      case "save":
        break;
      case "check": {
        state.checks += 1;
        const wrong = [];
        state.fill.forEach((row, r) => [...row].forEach((ch, c) => {
          if (ch !== "#" && ch !== "." && ch !== state.solution[r][c]) wrong.push([r, c]);
        }));
        reply = { wrong };
        break;
      }
      case "reveal": {
        const squares = Number.isInteger(payload.clue) && state.clues[payload.clue]
          ? cellsOf(state.clues[payload.clue])
          : [[payload.r, payload.c]];
        for (const [r, c] of squares) {
          if (!Number.isInteger(r) || !Number.isInteger(c) || state.solution[r]?.[c] === undefined ||
              state.solution[r][c] === "#") throw new HttpError(400, "Choose a square or a clue to reveal.");
          state.fill[r] = setChar(state.fill[r], c, state.solution[r][c]);
        }
        state.reveals += squares.length;
        break;
      }
      default:
        throw new HttpError(400, "action must be save, check or reveal.");
    }
    const solved = state.fill.every((row, r) => row === state.solution[r]);
    return solved ? { status: "won", score: state.reveals, reply } : { reply };
  },

  view(state, status) {
    const over = status !== "playing";
    return {
      width: state.width,
      height: state.height,
      blocks: state.solution.map((row) => row.replace(/[^#]/g, ".")),
      fill: over ? state.solution : state.fill,
      clues: state.clues.map(({ word, ...clue }) => (over ? { ...clue, word } : clue)),
      theme: state.theme,
      difficulty: state.difficulty,
      checks: state.checks,
      reveals: state.reveals
    };
  }
};
