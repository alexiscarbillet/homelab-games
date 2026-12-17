// 2048 (its id is "merge": game ids are letters only). Slide the 4x4 board; equal tiles that
// meet merge and their sum is added to the score. The game goes on after 2048, until no move is
// left: "won" if 2048 was reached, else "finished".
import { HttpError } from "../http.js";
import { choice } from "../plays.js";

const N = 4;
// The squares of each line, from the side the tiles slide to.
const LINES = {
  left: (k) => [0, 1, 2, 3].map((j) => k * N + j),
  right: (k) => [3, 2, 1, 0].map((j) => k * N + j),
  up: (k) => [0, 1, 2, 3].map((j) => j * N + k),
  down: (k) => [3, 2, 1, 0].map((j) => j * N + k)
};

export function slide(board, direction) {
  const next = new Array(N * N).fill(0);
  let gained = 0;
  const merged = [];
  for (let k = 0; k < N; k += 1) {
    const line = LINES[direction](k);
    const tiles = line.map((i) => board[i]).filter(Boolean);
    let at = 0;
    for (let t = 0; t < tiles.length; t += 1) {
      let tile = tiles[t];
      if (tile === tiles[t + 1]) {
        tile *= 2;
        gained += tile;
        merged.push(line[at]);
        t += 1;
      }
      next[line[at]] = tile;
      at += 1;
    }
  }
  return { board: next, gained, merged, moved: next.some((v, i) => v !== board[i]) };
}

function add(state, rand = Math.random) {
  const free = state.board.flatMap((v, i) => (v ? [] : [i]));
  const i = free[Math.floor(rand() * free.length)];
  state.board[i] = rand() < 0.9 ? 2 : 4;
  state.added = i;
}

export const merge = {
  id: "merge",
  // An abandoned game's score counts too.
  bestOfAll: true,
  options: () => ({ directions: Object.keys(LINES) }),

  create() {
    const state = { board: new Array(N * N).fill(0), score: 0, moves: 0, merged: [], added: null };
    add(state);
    add(state);
    return { state };
  },

  act(state, payload) {
    if (payload.action !== "move") throw new HttpError(400, "action must be move.");
    const result = slide(state.board, choice(payload.direction, Object.keys(LINES), "direction"));
    if (!result.moved) return { score: state.score };
    state.board = result.board;
    state.merged = result.merged;
    state.score += result.gained;
    state.moves += 1;
    add(state);
    if (Object.keys(LINES).some((d) => slide(state.board, d).moved)) return { score: state.score };
    return { status: Math.max(...state.board) >= 2048 ? "won" : "finished", score: state.score };
  },

  view: (state) => ({ board: state.board, points: state.score, moves: state.moves, merged: state.merged, added: state.added })
};
