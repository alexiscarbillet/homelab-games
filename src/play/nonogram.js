// Nonogram: the numbers beside each row and column give the runs of filled squares. Either one
// of the drawn pictures (pictures.js) or a random pattern. Every puzzle can be solved line by
// line without guessing, so its solution is unique. fill: "#" filled, "x" crossed out, "." empty.
import { HttpError } from "../http.js";
import { choice } from "../plays.js";
import { PICTURES } from "./pictures.js";

export const KINDS = { picture: 10, small: 5, medium: 10, large: 12 };

export const runs = (line) => {
  const found = [...line.matchAll(/#+/g)].map((m) => m[0].length);
  return found.length ? found : [0];
};
const columns = (rows) => [...rows[0]].map((_, c) => rows.map((row) => row[c]).join(""));

// What is certain in a line, given its runs and what is known ("#", "." or "?"); null when
// nothing fits. Counts every placement with two tables: what fits before and after each square.
export function deduce(known, clue) {
  const n = known.length;
  const blocks = clue[0] === 0 ? [] : clue;
  const K = blocks.length;
  const fits = (from, size) => {
    if (from + size > n) return false;
    for (let i = from; i < from + size; i += 1) if (known[i] === ".") return false;
    return known[from + size] !== "#";
  };
  // tail[k][i]: blocks k.. can go in the squares i..
  const tail = Array.from({ length: K + 1 }, () => new Array(n + 2).fill(false));
  tail[K][n] = tail[K][n + 1] = true;
  for (let i = n - 1; i >= 0; i -= 1) tail[K][i] = known[i] !== "#" && tail[K][i + 1];
  for (let k = K - 1; k >= 0; k -= 1) {
    for (let i = n - 1; i >= 0; i -= 1) {
      tail[k][i] = (known[i] !== "#" && tail[k][i + 1]) || (fits(i, blocks[k]) && tail[k + 1][i + blocks[k] + 1]);
    }
  }
  if (!tail[0][0]) return null;
  const full = new Array(n).fill(false);
  const empty = new Array(n).fill(false);
  const seen = new Set();
  const walk = (k, i) => {
    if (i >= n || seen.has(k * 100 + i)) return;
    seen.add(k * 100 + i);
    if (known[i] !== "#" && tail[k][i + 1]) {
      empty[i] = true;
      walk(k, i + 1);
    }
    if (k < K && fits(i, blocks[k]) && tail[k + 1][i + blocks[k] + 1]) {
      for (let j = i; j < i + blocks[k]; j += 1) full[j] = true;
      if (i + blocks[k] < n) empty[i + blocks[k]] = true;
      walk(k + 1, i + blocks[k] + 1);
    }
  };
  walk(0, 0);
  return full.map((f, i) => (f && empty[i] ? "?" : f ? "#" : ".")).join("");
}

// Solves line by line; null if that is not enough.
export function solve(rowClues, colClues) {
  let rows = rowClues.map(() => "?".repeat(colClues.length));
  for (;;) {
    const before = rows.join("");
    rows = rows.map((row, r) => deduce(row, rowClues[r]));
    if (rows.includes(null)) return null;
    const cols = columns(rows).map((col, c) => deduce(col, colClues[c]));
    if (cols.includes(null)) return null;
    rows = columns(cols);
    const now = rows.join("");
    if (!now.includes("?")) return rows;
    if (now === before) return null;
  }
}

export function randomPattern(size, rand = Math.random) {
  for (;;) {
    const rows = Array.from({ length: size }, () => Array.from({ length: size }, () => (rand() < 0.6 ? "#" : ".")).join(""));
    if (solve(rows.map(runs), columns(rows).map(runs))) return rows;
  }
}

export const nonogram = {
  id: "nonogram",
  levelPath: "$.kind",
  options: () => ({ kinds: KINDS, pictures: PICTURES.length }),

  create(payload, { recent = () => [] } = {}) {
    const kind = choice(payload.kind, Object.keys(KINDS), "kind", "picture");
    let solution;
    let title = null;
    if (kind === "picture") {
      // Not one of your last pictures.
      const seen = new Set(recent(Math.floor(PICTURES.length * 0.7)).map((s) => s.title));
      const left = PICTURES.filter((p) => !seen.has(p.title));
      ({ title, rows: solution } = left[Math.floor(Math.random() * left.length)]);
    } else solution = randomPattern(KINDS[kind]);
    return { state: { kind, title, solution, fill: solution.map((row) => ".".repeat(row.length)) } };
  },

  act(state, payload) {
    const { fill } = payload;
    if (!["save", "check"].includes(payload.action)) throw new HttpError(400, "action must be save or check.");
    const ok = Array.isArray(fill) && fill.length === state.solution.length &&
      fill.every((row, r) => typeof row === "string" && row.length === state.solution[r].length && /^[#x.]+$/.test(row));
    if (!ok) throw new HttpError(400, "fill must have one string of #, x and . per row.");
    state.fill = fill;
    if (fill.every((row, r) => row.replaceAll("x", ".") === state.solution[r])) return { status: "won" };
    if (payload.action === "save") return {};
    const wrong = fill.flatMap((row, r) => [...row].flatMap((ch, c) =>
      ((ch === "#" && state.solution[r][c] === ".") || (ch === "x" && state.solution[r][c] === "#") ? [[r, c]] : [])));
    return { reply: { wrong } };
  },

  view(state, status) {
    const over = status !== "playing";
    return {
      kind: state.kind, size: state.solution.length,
      rows: state.solution.map(runs), cols: columns(state.solution).map(runs),
      fill: state.fill, title: over ? state.title : null, solution: over ? state.solution : null
    };
  }
};
