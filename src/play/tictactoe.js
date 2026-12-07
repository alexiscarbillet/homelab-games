// Tic-tac-toe against the computer or two players on one device. The board is 9 characters
// ("X", "O" or "."), row by row. Against the computer you are X. Easy plays at random (but
// takes a win it sees), medium plays the perfect move two times out of three, hard never loses
// (minimax).
import { HttpError } from "../http.js";
import { choice } from "../plays.js";

const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

export function winner(board) {
  for (const [a, b, c] of LINES) {
    if (board[a] !== "." && board[a] === board[b] && board[a] === board[c]) return { mark: board[a], line: [a, b, c] };
  }
  return board.includes(".") ? null : { mark: "draw", line: [] };
}

const free = (board) => [...board].flatMap((ch, i) => (ch === "." ? [i] : []));
const put = (board, i, mark) => `${board.slice(0, i)}${mark}${board.slice(i + 1)}`;

// Score from O's point of view: +10 win (sooner is better), -10 loss, 0 draw.
function minimax(board, turn, depth) {
  const end = winner(board);
  if (end) return end.mark === "O" ? 10 - depth : end.mark === "X" ? depth - 10 : 0;
  const scores = free(board).map((i) => minimax(put(board, i, turn), turn === "O" ? "X" : "O", depth + 1));
  return turn === "O" ? Math.max(...scores) : Math.min(...scores);
}

export function bestMoves(board) {
  const scored = free(board).map((i) => [i, minimax(put(board, i, "O"), "X", 1)]);
  const top = Math.max(...scored.map(([, s]) => s));
  return scored.filter(([, s]) => s === top).map(([i]) => i);
}

export function computerMove(board, difficulty, rand = Math.random) {
  const options = free(board);
  const winning = options.find((i) => winner(put(board, i, "O"))?.mark === "O");
  const random = () => options[Math.floor(rand() * options.length)];
  if (difficulty === "easy") return winning ?? random();
  if (difficulty === "medium" && rand() < 1 / 3) return winning ?? random();
  const best = bestMoves(board);
  return best[Math.floor(rand() * best.length)];
}

function finish(state) {
  const end = winner(state.board);
  if (!end) return {};
  state.line = end.line;
  state.result = end.mark;
  if (state.mode === "local") return { status: "finished" };
  if (end.mark === "draw") return { status: "finished", score: 0 };
  return end.mark === "X" ? { status: "won", score: 1 } : { status: "lost", score: -1 };
}

export const tictactoe = {
  id: "tictactoe",
  options: () => ({ modes: ["computer", "local"], difficulties: ["easy", "medium", "hard"], first: ["you", "computer"] }),

  create(payload) {
    const mode = choice(payload.mode, ["computer", "local"], "mode", "computer");
    const difficulty = choice(payload.difficulty, ["easy", "medium", "hard"], "difficulty", "hard");
    const first = choice(payload.first, ["you", "computer"], "first", "you");
    const state = { mode, difficulty, board: ".........", turn: "X", result: null, line: [] };
    if (mode === "computer" && first === "computer") {
      state.board = put(state.board, computerMove(state.board, difficulty), "O");
    }
    return { state };
  },

  act(state, payload) {
    if (payload.action !== "move") throw new HttpError(400, "action must be move.");
    const cell = payload.cell;
    if (!Number.isInteger(cell) || cell < 0 || cell > 8 || state.board[cell] !== ".") {
      throw new HttpError(400, "cell must be a free square from 0 to 8.");
    }
    const mark = state.mode === "local" ? state.turn : "X";
    state.board = put(state.board, cell, mark);
    state.turn = mark === "X" ? "O" : "X";
    const over = finish(state);
    if (over.status || state.mode === "local") return over;
    state.board = put(state.board, computerMove(state.board, state.difficulty), "O");
    state.turn = "X";
    return finish(state);
  },

  view(state) {
    return {
      mode: state.mode, difficulty: state.difficulty, board: state.board, turn: state.turn,
      result: state.result, line: state.line
    };
  }
};
