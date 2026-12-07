// Word tiles: a 15x15 board, squares numbered r * 15 + c. A square holds "" (empty), a capital
// letter, or a lower-case letter for a blank tile played as that letter (worth 0).
//
// Bonus squares (this game's own layout, symmetric in both axes and both diagonals): DL/TL
// double/triple the letter, DW/TW double/triple the word. The centre is the start square, with
// no bonus.
export const SIZE = 15;
export const CENTER = 7 * SIZE + 7;
export const RACK = 7;
export const BINGO = 50;

const QUARTER = {
  TW: [[0, 5]],
  DW: [[2, 2], [3, 6]],
  TL: [[1, 4], [5, 5], [0, 7]],
  DL: [[0, 2], [2, 7], [3, 3], [6, 6]]
};

export const PREMIUMS = (() => {
  const squares = new Array(SIZE * SIZE).fill("");
  for (const [kind, list] of Object.entries(QUARTER)) {
    for (const [a, b] of list) {
      for (const [r, c] of [[a, b], [b, a]]) {
        for (const rr of [r, SIZE - 1 - r]) for (const cc of [c, SIZE - 1 - c]) squares[rr * SIZE + cc] = kind;
      }
    }
  }
  return squares;
})();

export const emptyBoard = () => new Array(SIZE * SIZE).fill("");

export const isBlankTile = (ch) => ch !== "" && ch !== ch.toUpperCase();

// Points of a board square's tile (blank 0).
export const tilePoints = (ch, points) => (isBlankTile(ch) ? 0 : points[ch] ?? 0);

// Words a placement makes: the main word along its line and one cross word per new tile, each
// with its score. `placements`: [{ i, ch }] (ch lower case for a blank). Returns null if the
// tiles are not in one line or leave a gap.
export function wordsFormed(board, placements, points) {
  const placed = new Map(placements.map((p) => [p.i, p.ch]));
  const at = (r, c) => (r < 0 || c < 0 || r >= SIZE || c >= SIZE ? "" : placed.get(r * SIZE + c) ?? board[r * SIZE + c]);
  const rows = new Set(placements.map((p) => Math.floor(p.i / SIZE)));
  const cols = new Set(placements.map((p) => p.i % SIZE));
  if (rows.size > 1 && cols.size > 1) return null;

  const word = (r, c, dr, dc) => {
    while (at(r - dr, c - dc)) { r -= dr; c -= dc; }
    const squares = [];
    for (; at(r, c); r += dr, c += dc) squares.push(r * SIZE + c);
    return squares;
  };
  const score = (squares) => {
    let sum = 0;
    let factor = 1;
    for (const i of squares) {
      const ch = placed.get(i) ?? board[i];
      let value = tilePoints(ch, points);
      if (placed.has(i)) {
        const bonus = PREMIUMS[i];
        if (bonus === "DL") value *= 2;
        else if (bonus === "TL") value *= 3;
        else if (bonus === "DW") factor *= 2;
        else if (bonus === "TW") factor *= 3;
      }
      sum += value;
    }
    return sum * factor;
  };
  const text = (squares) => squares.map((i) => (placed.get(i) ?? board[i]).toUpperCase()).join("");

  const first = placements[0].i;
  const r0 = Math.floor(first / SIZE);
  const c0 = first % SIZE;
  // A single tile: its line is whichever direction makes a word.
  const across = placements.length > 1 ? rows.size === 1 : (at(r0, c0 - 1) || at(r0, c0 + 1)) !== "";
  const [dr, dc] = across ? [0, 1] : [1, 0];
  const main = word(r0, c0, dr, dc);
  if (!placements.every((p) => main.includes(p.i))) return null;   // a gap in the line

  const words = [];
  if (main.length > 1) words.push({ word: text(main), squares: main, score: score(main) });
  for (const { i } of placements) {
    const cross = word(Math.floor(i / SIZE), i % SIZE, dc, dr);
    if (cross.length > 1) words.push({ word: text(cross), squares: cross, score: score(cross) });
  }
  const total = words.reduce((n, w) => n + w.score, 0) + (placements.length === RACK ? BINGO : 0);
  return { words, score: total, across };
}
