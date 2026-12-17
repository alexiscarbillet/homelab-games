// Minesweeper. The mines are laid at the first tap, away from it. The page only gets the squares
// already open. Opening an open number whose flags are all set opens the squares around it.
import { HttpError } from "../http.js";
import { choice, shuffle } from "../plays.js";

// At most 12 across, so squares stay big enough for a finger on a phone.
export const SIZES = {
  easy: { width: 9, height: 9, mines: 10 },
  medium: { width: 10, height: 16, mines: 25 },
  hard: { width: 12, height: 20, mines: 46 }
};

export function around({ width, height }, i) {
  const r = Math.floor(i / width);
  const c = i % width;
  const out = [];
  for (let y = Math.max(0, r - 1); y <= Math.min(height - 1, r + 1); y += 1) {
    for (let x = Math.max(0, c - 1); x <= Math.min(width - 1, c + 1); x += 1) {
      if (y !== r || x !== c) out.push(y * width + x);
    }
  }
  return out;
}

const near = (state, i) => around(state, i).filter((k) => state.field.includes(k)).length;

// Opens a square, and everything around it while there is no mine nearby.
function open(state, start) {
  const todo = [start];
  const opened = new Set(state.open);
  while (todo.length) {
    const i = todo.pop();
    if (opened.has(i) || state.flags.includes(i)) continue;
    opened.add(i);
    if (state.field.includes(i)) {
      state.boom = i;
      break;
    }
    if (near(state, i) === 0) todo.push(...around(state, i));
  }
  state.open = [...opened];
}

export const minesweeper = {
  id: "minesweeper",
  levelPath: "$.level",
  options: () => ({ levels: SIZES }),

  create(payload) {
    const level = choice(payload.level, Object.keys(SIZES), "level", "easy");
    return { state: { level, ...SIZES[level], field: null, open: [], flags: [], boom: null } };
  },

  act(state, payload) {
    const { cell } = payload;
    if (!Number.isInteger(cell) || cell < 0 || cell >= state.width * state.height) {
      throw new HttpError(400, "cell must be a square of the board.");
    }
    if (payload.action === "flag") {
      if (state.open.includes(cell)) throw new HttpError(400, "That square is already open.");
      state.flags = state.flags.includes(cell) ? state.flags.filter((i) => i !== cell) : [...state.flags, cell];
      return {};
    }
    if (payload.action !== "open") throw new HttpError(400, "action must be open or flag.");
    if (!state.field) {
      const safe = new Set([cell, ...around(state, cell)]);
      const all = Array.from({ length: state.width * state.height }, (_, i) => i).filter((i) => !safe.has(i));
      state.field = shuffle(all).slice(0, state.mines);
    }
    if (state.open.includes(cell)) {
      const sides = around(state, cell);
      if (sides.filter((i) => state.flags.includes(i)).length !== near(state, cell)) return {};
      for (const i of sides) if (state.boom === null) open(state, i);
    } else open(state, cell);
    if (state.boom !== null) return { status: "lost" };
    return state.open.length === state.width * state.height - state.mines ? { status: "won" } : {};
  },

  // cells: null closed, 0-8 open, "flag"; at the end also "mine", "boom" and "wrong" (a flag
  // with no mine).
  view(state, status) {
    const over = status !== "playing";
    const opened = new Set(state.open);
    const flags = new Set(state.flags);
    const field = new Set(state.field ?? []);
    const cells = Array.from({ length: state.width * state.height }, (_, i) => {
      if (i === state.boom) return "boom";
      if (opened.has(i)) return near(state, i);
      if (flags.has(i)) return over && !field.has(i) ? "wrong" : "flag";
      return over && field.has(i) ? "mine" : null;
    });
    return { level: state.level, width: state.width, height: state.height, mines: state.mines, flags: flags.size, cells };
  }
};
