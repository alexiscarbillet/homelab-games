// Sudoku solver and generator. A grid is an 81-character string, row by row, "0" for empty.

export const RANKS = [
  // id, label, givens (inclusive range): fewer starting numbers, harder puzzle.
  { id: "beginner", label: "Beginner", min: 46, max: 50 },
  { id: "easy", label: "Easy", min: 40, max: 45 },
  { id: "medium", label: "Medium", min: 34, max: 39 },
  { id: "hard", label: "Hard", min: 30, max: 33 },
  { id: "expert", label: "Expert", min: 26, max: 29 },
  { id: "master", label: "Master", min: 22, max: 25 }
];

const ALL = 0x3fe;   // bits 1..9
const box = (i) => 3 * Math.floor(Math.floor(i / 9) / 3) + Math.floor((i % 9) / 3);
const bitCount = (n) => { let c = 0; while (n) { n &= n - 1; c += 1; } return c; };

// Small seeded PRNG (mulberry32): the same seed always gives the same puzzles.
export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(list, rand) {
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// Counts solutions up to `limit`; `found` receives the first one. Constraint masks plus "fewest
// candidates first" make a hard 9x9 take well under a millisecond.
export function solve(grid, { limit = 2, rand = null } = {}) {
  const cells = Array.from(grid, Number);
  const rows = new Array(9).fill(0);
  const cols = new Array(9).fill(0);
  const boxes = new Array(9).fill(0);
  for (let i = 0; i < 81; i += 1) {
    const v = cells[i];
    if (!v) continue;
    const bit = 1 << v;
    if ((rows[Math.floor(i / 9)] | cols[i % 9] | boxes[box(i)]) & bit) return { count: 0, solution: null };
    rows[Math.floor(i / 9)] |= bit;
    cols[i % 9] |= bit;
    boxes[box(i)] |= bit;
  }
  let count = 0;
  let solution = null;
  const search = () => {
    let best = -1;
    let bestMask = 0;
    let bestCount = 10;
    for (let i = 0; i < 81; i += 1) {
      if (cells[i]) continue;
      const mask = ALL & ~(rows[Math.floor(i / 9)] | cols[i % 9] | boxes[box(i)]);
      const n = bitCount(mask);
      if (n === 0) return false;
      if (n < bestCount) {
        best = i;
        bestMask = mask;
        bestCount = n;
        if (n === 1) break;
      }
    }
    if (best < 0) {
      count += 1;
      solution ??= cells.join("");
      return count >= limit;
    }
    const digits = [];
    for (let v = 1; v <= 9; v += 1) if (bestMask & (1 << v)) digits.push(v);
    if (rand) shuffle(digits, rand);
    const r = Math.floor(best / 9);
    const c = best % 9;
    const b = box(best);
    for (const v of digits) {
      const bit = 1 << v;
      cells[best] = v;
      rows[r] |= bit;
      cols[c] |= bit;
      boxes[b] |= bit;
      const stop = search();
      cells[best] = 0;
      rows[r] &= ~bit;
      cols[c] &= ~bit;
      boxes[b] &= ~bit;
      if (stop) return true;
    }
    return false;
  };
  search();
  return { count, solution };
}

// A puzzle with exactly one solution and `target` givens, or null if random removal got stuck
// above it (the puzzle became minimal: removing any further number allows a second solution).
export function generate(rand, target) {
  const { solution } = solve("0".repeat(81), { limit: 1, rand });
  const cells = Array.from(solution);
  let givens = 81;
  for (const i of shuffle([...Array(81).keys()], rand)) {
    if (givens === target) break;
    const kept = cells[i];
    cells[i] = "0";
    if (solve(cells.join("")).count === 1) givens -= 1;
    else cells[i] = kept;
  }
  return givens === target ? { puzzle: cells.join(""), solution } : null;
}

export function rankOf(givens) {
  return RANKS.find((r) => givens >= r.min && givens <= r.max)?.id ?? null;
}

// Does `grid` keep every given of `puzzle` and hold only digits?
export function respects(puzzle, grid) {
  if (typeof grid !== "string" || !/^[0-9]{81}$/.test(grid)) return false;
  for (let i = 0; i < 81; i += 1) if (puzzle[i] !== "0" && grid[i] !== puzzle[i]) return false;
  return true;
}
