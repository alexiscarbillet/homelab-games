// Number target: reach a three-digit target from six numbers with +, -, x and /. You choose how
// many "large" numbers (25, 50, 75, 100) to take; the rest are small (two of each 1-10). Every
// step must give a whole, positive number, and each number is used at most once. Exact: 10
// points; within 5: 7; within 10: 5. After you answer, the solver shows the best it can do.
import { HttpError } from "../http.js";
import { choice, shuffle } from "../plays.js";

const LARGE = [25, 50, 75, 100];
const SMALL = [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10];
const OPS = ["+", "-", "*", "/"];

export function apply(a, op, b) {
  switch (op) {
    case "+": return a + b;
    case "-": return a > b ? a - b : null;
    case "*": return a * b;
    case "/": return b !== 0 && a % b === 0 ? a / b : null;
    default: return null;
  }
}

// Exhaustive search over pairs, with the usual pruning (no x1, /1, or steps that give back an
// operand). Returns the closest value and its steps; stops at the first exact answer.
export function solve(numbers, target) {
  let best = { value: null, distance: Infinity, steps: [] };
  const steps = [];
  const search = (list) => {
    for (const n of list) {
      const distance = Math.abs(n - target);
      if (distance < best.distance) best = { value: n, distance, steps: [...steps] };
    }
    if (best.distance === 0 || list.length < 2) return;
    for (let i = 0; i < list.length; i += 1) {
      for (let j = 0; j < list.length; j += 1) {
        if (i === j) continue;
        const a = list[i];
        const b = list[j];
        const rest = list.filter((_, k) => k !== i && k !== j);
        for (const op of OPS) {
          if ((op === "+" || op === "*") && i > j) continue;   // commutative: one order
          if ((op === "*" || op === "/") && (a === 1 || b === 1)) continue;
          const value = apply(a, op, b);
          if (value === null || value === a || value === b) continue;
          steps.push({ a, op, b, value });
          search([...rest, value]);
          steps.pop();
          if (best.distance === 0) return;
        }
      }
    }
  };
  search(numbers);
  return best;
}

export function points(distance) {
  if (distance === 0) return 10;
  if (distance <= 5) return 7;
  if (distance <= 10) return 5;
  return 0;
}

// Replays the player's steps; returns the numbers then available (unused ones and results), or
// throws a 400 with the reason.
export function check(numbers, steps) {
  if (!Array.isArray(steps) || steps.length > 5) throw new HttpError(400, "steps must be a list of up to 5 steps.");
  const pool = [...numbers];
  for (const step of steps) {
    const { a, op, b } = step ?? {};
    for (const n of [a, b]) {
      const at = pool.indexOf(n);
      if (!Number.isInteger(n) || at < 0) throw new HttpError(400, `${n} is not one of the numbers left.`);
      pool.splice(at, 1);
    }
    const value = apply(a, op, b);
    if (value === null) throw new HttpError(400, `${a} ${op} ${b} does not give a whole positive number.`);
    pool.push(value);
  }
  return pool;
}

export const numbers = {
  id: "numbers",
  options: () => ({ large: [0, 1, 2, 3, 4], seconds: [30, 60, 0] }),

  create(payload) {
    const large = choice(payload.large, [0, 1, 2, 3, 4], "large", 1);
    const seconds = choice(payload.seconds, [30, 60, 0], "seconds", 60);
    const picked = [...shuffle([...LARGE]).slice(0, large), ...shuffle([...SMALL]).slice(0, 6 - large)];
    const target = 101 + Math.floor(Math.random() * 899);
    return { state: { numbers: picked, target, seconds, answer: null, value: null, solution: null } };
  },

  act(state, payload) {
    if (payload.action !== "answer") throw new HttpError(400, "action must be answer.");
    // value: the number you answer with, one of those you have after your steps (null: no answer,
    // e.g. the clock ran out with nothing chosen).
    const steps = payload.steps ?? [];
    const pool = check(state.numbers, steps);
    const value = payload.value ?? null;
    if (value !== null && !pool.includes(value)) throw new HttpError(400, "Answer with one of your numbers.");
    state.answer = steps;
    state.value = value;
    state.solution = solve(state.numbers, state.target);
    const distance = value === null ? Infinity : Math.abs(value - state.target);
    const score = points(distance);
    state.distance = Number.isFinite(distance) ? distance : null;
    return { status: distance === 0 ? "won" : score > 0 ? "finished" : "lost", score };
  },

  view(state, status) {
    return {
      numbers: state.numbers,
      target: state.target,
      seconds: state.seconds,
      answer: state.answer,
      value: state.value,
      distance: state.distance ?? null,
      solution: status === "playing" ? null : state.solution
    };
  }
};
