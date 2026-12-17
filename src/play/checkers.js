// Checkers (English draughts, 8x8): men move and take forwards, kings both ways by one square,
// taking is compulsory, and a piece that can take again must go on.
// board: -1 free, 0/1 a man, 2/3 a king of side 0/1. Side 0 starts at the bottom and moves up.
// A move is from * 64 + to, one jump at a time; while a piece is taking, the turn stays and
// `chain` is its square. 40 moves each without taking or moving a man is a draw.
import { boardGame } from "../versus.js";

const QUIET_LIMIT = 80;
const DIAGONALS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const square = (r, c) => (r >= 0 && c >= 0 && r < 8 && c < 8 ? r * 8 + c : -1);
// STEPS[i]: [row direction, next square, square beyond] for the four diagonals.
const STEPS = Array.from({ length: 64 }, (_, i) => DIAGONALS.map(([dr, dc]) => {
  const r = Math.floor(i / 8);
  const c = i % 8;
  return [dr, square(r + dr, c + dc), square(r + 2 * dr, c + 2 * dc)];
}).filter(([, near]) => near !== -1));

const goes = (piece, dr) => piece > 1 || dr === (piece === 0 ? -1 : 1);

function jumps(board, i) {
  const piece = board[i];
  const out = [];
  for (const [dr, near, far] of STEPS[i]) {
    if (far === -1 || !goes(piece, dr)) continue;
    if (board[near] !== -1 && (board[near] & 1) !== (piece & 1) && board[far] === -1) out.push(i * 64 + far);
  }
  return out;
}

function legal({ board, turn, chain }) {
  if (chain !== null) return jumps(board, chain);
  const takes = [];
  const steps = [];
  for (let i = 0; i < 64; i += 1) {
    const piece = board[i];
    if (piece === -1 || (piece & 1) !== turn) continue;
    takes.push(...jumps(board, i));
    if (takes.length) continue;
    for (const [dr, near] of STEPS[i]) if (goes(piece, dr) && board[near] === -1) steps.push(i * 64 + near);
  }
  return takes.length ? takes : steps;
}

export const rules = {
  levels: { easy: { depth: 1, slip: 0.35 }, medium: { depth: 3, slip: 0.05 }, hard: { depth: 7 } },
  initial() {
    const board = Array.from({ length: 64 }, (_, i) => {
      const r = Math.floor(i / 8);
      if ((r + (i % 8)) % 2 === 0) return -1;
      return r < 3 ? 1 : r > 4 ? 0 : -1;
    });
    return { board, turn: 0, chain: null, quiet: 0 };
  },
  moves: legal,
  play(pos, move) {
    const from = Math.floor(move / 64);
    const to = move % 64;
    const board = pos.board.slice();
    const piece = board[from];
    const take = Math.abs(to - from) > 9;
    board[from] = -1;
    if (take) board[(from + to) / 2] = -1;
    const row = Math.floor(to / 8);
    const crowned = piece < 2 && row === (piece === 0 ? 0 : 7);
    board[to] = crowned ? piece + 2 : piece;
    const quiet = take || piece < 2 ? 0 : pos.quiet + 1;
    // A man that becomes a king stops there.
    if (take && !crowned && jumps(board, to).length) return { board, turn: pos.turn, chain: to, quiet };
    return { board, turn: 1 - pos.turn, chain: null, quiet };
  },
  end(pos) {
    if (!legal(pos).length) return { winner: 1 - pos.turn };
    return pos.quiet >= QUIET_LIMIT ? { winner: null, reason: "40 moves each without a capture" } : null;
  },
  score(pos, side) {
    let total = 0;
    for (let i = 0; i < 64; i += 1) {
      const piece = pos.board[i];
      if (piece === -1) continue;
      const row = Math.floor(i / 8);
      const worth = piece > 1 ? 160 : 100 + 2 * (piece === 0 ? 7 - row : row);
      total += (piece & 1) === side ? worth : -worth;
    }
    return total;
  },
  extra: (pos) => ({ chain: pos.chain })
};

export const checkers = boardGame("checkers", rules);
