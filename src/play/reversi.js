// Reversi on 8x8. A move is the square to place a disc on. Side 0 is dark and starts. A side
// with no move is skipped; the game ends when neither can play.
import { boardGame } from "../versus.js";

const SIZE = 8;
const DIRECTIONS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
// For each square, the squares seen in each direction.
const RAYS = Array.from({ length: 64 }, (_, i) => DIRECTIONS.map(([dr, dc]) => {
  const ray = [];
  let r = Math.floor(i / SIZE) + dr;
  let c = (i % SIZE) + dc;
  while (r >= 0 && c >= 0 && r < SIZE && c < SIZE) {
    ray.push(r * SIZE + c);
    r += dr;
    c += dc;
  }
  return ray;
}).filter((ray) => ray.length > 1));
// Corners are good for ever; the squares next to them give them away.
const EDGE = [100, -20, 10, 5, 5, 10, -20, 100];
const WEIGHT = Array.from({ length: 64 }, (_, i) => {
  const r = Math.floor(i / SIZE);
  const c = i % SIZE;
  if (r === 0 || r === 7) return EDGE[c];
  if (c === 0 || c === 7) return EDGE[r];
  return (r === 1 || r === 6) && (c === 1 || c === 6) ? -50 : 0;
});

export function flips(board, side, i) {
  if (board[i] !== -1) return [];
  const out = [];
  for (const ray of RAYS[i]) {
    let n = 0;
    while (n < ray.length && board[ray[n]] === 1 - side) n += 1;
    if (n && n < ray.length && board[ray[n]] === side) out.push(...ray.slice(0, n));
  }
  return out;
}

const movesFor = (board, side) => {
  const out = [];
  for (let i = 0; i < 64; i += 1) if (board[i] === -1 && flips(board, side, i).length) out.push(i);
  return out;
};
export const count = (board, side) => board.reduce((n, v) => n + (v === side ? 1 : 0), 0);

export const rules = {
  levels: { easy: { depth: 1, slip: 0.4 }, medium: { depth: 2, slip: 0.05 }, hard: { depth: 5 } },
  initial() {
    const board = new Array(64).fill(-1);
    board[27] = board[36] = 1;
    board[28] = board[35] = 0;
    return { board, turn: 0, skipped: false, over: false };
  },
  moves: (pos) => (pos.over ? [] : movesFor(pos.board, pos.turn)),
  play(pos, i) {
    const board = pos.board.slice();
    for (const k of flips(board, pos.turn, i)) board[k] = pos.turn;
    board[i] = pos.turn;
    if (movesFor(board, 1 - pos.turn).length) return { board, turn: 1 - pos.turn, skipped: false, over: false };
    const again = movesFor(board, pos.turn).length > 0;
    return { board, turn: pos.turn, skipped: again, over: !again };
  },
  end(pos) {
    if (!pos.over) return null;
    const difference = count(pos.board, 0) - count(pos.board, 1);
    return { winner: difference > 0 ? 0 : difference < 0 ? 1 : null };
  },
  score(pos, side) {
    let total = 0;
    for (let i = 0; i < 64; i += 1) if (pos.board[i] !== -1) total += pos.board[i] === side ? WEIGHT[i] : -WEIGHT[i];
    const free = movesFor(pos.board, pos.turn).length * 4;
    return total + (pos.turn === side ? free : -free);
  },
  extra: (pos) => ({ counts: [count(pos.board, 0), count(pos.board, 1)], skipped: pos.skipped })
};

export const reversi = boardGame("reversi", rules);
