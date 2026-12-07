// Darts, 501: each player starts on 501 and subtracts every dart; first to exactly 0 wins.
// Double out (default): the last dart must be a double or the bullseye; going below 0, to 1, or
// to 0 without a double is a bust and the visit's darts do not count. Works as a scorer for a
// real board (tap where each dart landed) or as a game against the computer, whose darts land
// around where it aims with a scatter set by its level.
//
// A dart: { s: 0-20 or 25, m: 1-3 } (m 2 on 25 = bullseye, 50; s 0 = miss). The state keeps
// every dart thrown; scores are worked out by replaying them, so undo is simply "drop darts".
import { HttpError } from "../http.js";
import { choice } from "../plays.js";

export const START = 501;
export const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
// Board radii in mm (regulation board).
const R = { bull: 6.35, outer: 15.9, tripleIn: 99, tripleOut: 107, doubleIn: 162, doubleOut: 170 };
const SCATTER = { easy: 45, medium: 24, pro: 13 };   // standard deviation in mm

export const dartScore = ({ s, m }) => s * m;
export const isDouble = ({ s, m }) => m === 2 && s > 0;
export const label = ({ s, m }) => (s === 0 ? "Miss" : s === 25 ? (m === 2 ? "Bull" : "25") : `${["", "", "D", "T"][m]}${s}`);

function validDart(dart) {
  const { s, m } = dart ?? {};
  const ok = (s === 0 && m === 1) || (Number.isInteger(s) && s >= 1 && s <= 20 && [1, 2, 3].includes(m)) || (s === 25 && [1, 2].includes(m));
  if (!ok) throw new HttpError(400, "A dart is {s: 0-20 or 25, m: 1-3} (bull: s 25, m 2).");
  return { s, m };
}

// Where a dart at (x, y) mm from the centre lands (y up).
export function segmentAt(x, y) {
  const r = Math.hypot(x, y);
  if (r <= R.bull) return { s: 25, m: 2 };
  if (r <= R.outer) return { s: 25, m: 1 };
  if (r > R.doubleOut) return { s: 0, m: 1 };
  const angle = (Math.atan2(x, y) * 180) / Math.PI;           // 0 = straight up, clockwise
  const s = ORDER[Math.round(((angle + 360) % 360) / 18) % 20];
  const m = r >= R.doubleIn ? 2 : r >= R.tripleIn && r <= R.tripleOut ? 3 : 1;
  return { s, m };
}

// The middle of a target, for aiming.
export function aimPoint({ s, m }) {
  if (s === 25) return [0, m === 2 ? 0 : 11];
  const radius = m === 3 ? (R.tripleIn + R.tripleOut) / 2 : m === 2 ? (R.doubleIn + R.doubleOut) / 2 : 135;
  const angle = (ORDER.indexOf(s) * 18 * Math.PI) / 180;
  return [radius * Math.sin(angle), radius * Math.cos(angle)];
}

function gaussian(rand) {
  return Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
}

// Checkout routes: the fewest darts (at most `darts`) to score `left` exactly, ending on a double
// (or not, without double out). Prefers trebles of 20/19 and the bull early and D20/D16 to finish.
const ALL_DARTS = [
  ...[20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1].flatMap((s) => [{ s, m: 3 }, { s, m: 1 }]),
  { s: 25, m: 1 }, { s: 25, m: 2 },
  ...[20, 16, 18, 12, 10, 8, 19, 17, 15, 14, 13, 11, 9, 7, 6, 5, 4, 3, 2, 1].map((s) => ({ s, m: 2 }))
];
const FINISHES = [...[20, 16, 18, 12, 10, 8, 4, 2, 19, 17, 15, 14, 13, 11, 9, 7, 6, 5, 3, 1].map((s) => ({ s, m: 2 })), { s: 25, m: 2 }];

export function checkout(left, darts = 3, doubleOut = true) {
  if (left <= 0 || left > 180) return null;
  const finals = doubleOut ? FINISHES : ALL_DARTS;
  const rank = (route) => finals.indexOf(route.at(-1));
  for (let n = 1; n <= darts; n += 1) {
    // Of the routes with n darts, the one ending on the most favoured finish.
    const route = (need, k) => {
      if (k === 1) {
        const last = finals.find((d) => dartScore(d) === need);
        return last ? [last] : null;
      }
      let best = null;
      for (const d of ALL_DARTS) {
        const rest = need - dartScore(d);
        if (rest < (doubleOut ? 2 : 1)) continue;
        const tail = route(rest, k - 1);
        if (tail && (!best || rank(tail) < rank(best.slice(1)))) best = [d, ...tail];
      }
      return best;
    };
    const found = route(left, n);
    if (found) return found;
  }
  return null;
}

// What the computer aims at: a checkout when one is in reach, else T20 (T19 to leave a better
// finish when 20s would leave an awkward number).
function target(left, dartsLeft, doubleOut) {
  const route = checkout(left, dartsLeft, doubleOut);
  if (route) return route[0];
  if (left > 60) return left - 60 >= 2 || !doubleOut ? { s: 20, m: 3 } : { s: 19, m: 3 };
  // Set up a double with a single.
  for (const d of [32, 40, 16, 24, 36, 20, 8]) if (left - d >= 1 && left - d <= 20) return { s: left - d, m: 1 };
  return { s: 20, m: 1 };
}

export function throwAt(aim, level, rand = Math.random) {
  const [x, y] = aimPoint(aim);
  const sigma = SCATTER[level];
  return segmentAt(x + gaussian(rand) * sigma, y + gaussian(rand) * sigma);
}

// Replays the darts: remaining scores, whose turn, the current visit, and the winner.
export function replay(state) {
  const players = state.players.map((p) => ({ ...p, left: START, thrown: 0, visits: [] }));
  let turn = 0;
  let visit = [];
  let winner = null;
  const close = (bust) => {
    const p = players[turn];
    const total = visit.reduce((n, d) => n + dartScore(d), 0);
    p.visits.push({ darts: visit, total: bust ? 0 : total, bust });
    if (bust) p.left += total;
    visit = [];
    turn = (turn + 1) % players.length;
  };
  for (const dart of state.darts) {
    if (winner !== null) break;
    const p = players[turn];
    visit.push(dart);
    p.thrown += 1;
    p.left -= dartScore(dart);
    const bust = p.left < 0 || (state.doubleOut && p.left === 1) || (p.left === 0 && state.doubleOut && !isDouble(dart));
    if (p.left === 0 && !bust) {
      p.visits.push({ darts: visit, total: visit.reduce((n, d) => n + dartScore(d), 0), bust: false });
      winner = turn;
      visit = [];
    } else if (bust || visit.length === 3) {
      close(bust);
    }
  }
  return { players, turn, visit, winner };
}

function computerVisits(state, rand) {
  for (let guard = 0; guard < 6; guard += 1) {
    const now = replay(state);
    if (now.winner !== null || !state.players[now.turn].computer) return;
    const p = now.players[now.turn];
    const aim = target(p.left, 3 - now.visit.length, state.doubleOut);
    state.darts.push(throwAt(aim, state.level, rand));
  }
}

function result(state) {
  const now = replay(state);
  if (now.winner === null) return {};
  if (state.mode === "local") return { status: "finished" };
  const you = now.players[0];
  return now.winner === 0 ? { status: "won", score: you.thrown } : { status: "lost", score: you.thrown };
}

export const darts = {
  id: "darts",
  options: () => ({ modes: ["computer", "local"], levels: Object.keys(SCATTER), start: START }),

  create(payload) {
    const mode = choice(payload.mode, ["computer", "local"], "mode", "computer");
    const level = choice(payload.level, Object.keys(SCATTER), "level", "medium");
    const doubleOut = payload.doubleOut === undefined ? true : payload.doubleOut === true;
    let players;
    if (mode === "computer") {
      players = [{ name: "You" }, { name: "Computer", computer: true }];
    } else {
      const names = Array.isArray(payload.players) ? payload.players : ["Player 1", "Player 2"];
      players = names.map((n) => String(n ?? "").trim().slice(0, 24)).filter(Boolean).map((name) => ({ name }));
      if (players.length < 1 || players.length > 4) throw new HttpError(400, "Between 1 and 4 players.");
    }
    return { state: { mode, level, doubleOut, players, darts: [] } };
  },

  act(state, payload) {
    switch (payload.action) {
      case "throw": {
        const now = replay(state);
        if (state.players[now.turn].computer) throw new HttpError(409, "It is the computer's turn.");
        state.darts.push(validDart(payload.dart));
        computerVisits(state, Math.random);
        return result(state);
      }
      case "undo": {
        // Drop the last dart you threw, and any computer darts after it.
        let i = state.darts.length - 1;
        const owner = (index) => replay({ ...state, darts: state.darts.slice(0, index) }).turn;
        while (i >= 0 && state.players[owner(i)].computer) i -= 1;
        if (i < 0) throw new HttpError(409, "No dart to take back.");
        state.darts = state.darts.slice(0, i);
        return {};
      }
      default:
        throw new HttpError(400, "action must be throw or undo.");
    }
  },

  view(state) {
    const now = replay(state);
    const current = now.players[now.turn];
    return {
      mode: state.mode,
      level: state.level,
      doubleOut: state.doubleOut,
      turn: now.turn,
      winner: now.winner,
      visit: now.visit.map((d) => ({ ...d, label: label(d), score: dartScore(d) })),
      players: now.players.map((p) => ({
        name: p.name, computer: Boolean(p.computer), left: p.left, thrown: p.thrown,
        average: p.thrown ? Math.round(((START - p.left) / p.thrown) * 300) / 100 : 0,
        visits: p.visits.slice(-8).map((v) => ({ total: v.total, bust: v.bust, darts: v.darts.map(label) }))
      })),
      checkout: now.winner === null
        ? (checkout(current.left, 3 - now.visit.length, state.doubleOut) ?? []).map(label)
        : []
    };
  }
};
