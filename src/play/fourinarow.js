// Four in a row: 7 columns of 6. A move is a column; the disc falls to the lowest free square.
// board: 42 squares from the top left, -1 free, 0 or 1 a side's disc.
import { boardGame } from "../versus.js";

export const WIDTH = 7;
export const HEIGHT = 6;
const LINES = [];
for (let r = 0; r < HEIGHT; r += 1) {
  for (let c = 0; c < WIDTH; c += 1) {
    for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
      const er = r + 3 * dr;
      const ec = c + 3 * dc;
      if (er < HEIGHT && ec >= 0 && ec < WIDTH) LINES.push([0, 1, 2, 3].map((k) => (r + k * dr) * WIDTH + c + k * dc));
    }
  }
}
const THROUGH = Array.from({ length: WIDTH * HEIGHT }, (_, i) => LINES.filter((line) => line.includes(i)));
const CENTRE_FIRST = [3, 2, 4, 1, 5, 0, 6];
const WORTH = [0, 1, 6, 30, 0];

export const rules = {
  levels: { easy: { depth: 1, slip: 0.25 }, medium: { depth: 3, slip: 0.05 }, hard: { depth: 6 } },
  initial: () => ({ board: new Array(WIDTH * HEIGHT).fill(-1), turn: 0, line: [] }),
  moves: (pos) => (pos.line.length ? [] : CENTRE_FIRST.filter((c) => pos.board[c] === -1)),
  play(pos, column) {
    const board = pos.board.slice();
    let i = column;
    while (i + WIDTH < board.length && board[i + WIDTH] === -1) i += WIDTH;
    board[i] = pos.turn;
    const line = THROUGH[i].find((l) => l.every((k) => board[k] === pos.turn)) ?? [];
    return { board, turn: 1 - pos.turn, line, placed: i };
  },
  end(pos) {
    if (pos.line.length) return { winner: 1 - pos.turn };
    return pos.board.slice(0, WIDTH).includes(-1) ? null : { winner: null };
  },
  score(pos, side) {
    let total = 0;
    for (const line of LINES) {
      let mine = 0;
      let theirs = 0;
      for (const i of line) {
        if (pos.board[i] === side) mine += 1;
        else if (pos.board[i] !== -1) theirs += 1;
      }
      if (!theirs) total += WORTH[mine];
      else if (!mine) total -= WORTH[theirs];
    }
    return total;
  },
  extra: (pos) => ({ line: pos.line, placed: pos.placed ?? null })
};

export const fourinarow = boardGame("fourinarow", rules);
