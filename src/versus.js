// One set of rules, three ways to play: against the computer, two players on one device (both
// are rows of `plays`), or two accounts (engine.match, matches.js).
import { HttpError } from "./http.js";
import { choice } from "./plays.js";

export const LEVELS = ["easy", "medium", "hard"];

// computer(state, side, difficulty) returns the payload of the computer's next action.
export function versus({ id, match, computer, local = true }) {
  const modes = local ? ["computer", "local"] : ["computer"];

  function settle(state, over) {
    state.over = { winner: over.winner, reason: over.reason ?? null };
    if (state.mode === "local" || over.winner === null) return { status: "finished" };
    return { status: over.winner === state.you ? "won" : "lost" };
  }

  // The computer plays until it is your turn (it can have several moves in a row).
  function answer(state) {
    while (state.mode === "computer") {
      if (match.turn(state.game) === state.you) break;
      const { over } = match.act(state.game, 1 - state.you, computer(state.game, 1 - state.you, state.difficulty));
      if (over) return settle(state, over);
    }
    return {};
  }

  return {
    id,
    match,
    options: () => ({ modes, difficulties: LEVELS, first: ["you", "computer"] }),

    create(payload) {
      const mode = choice(payload.mode, modes, "mode", "computer");
      const difficulty = choice(payload.difficulty, LEVELS, "difficulty", "medium");
      const first = choice(payload.first, ["you", "computer"], "first", "you");
      const state = { mode, difficulty, you: mode === "computer" && first === "computer" ? 1 : 0, over: null, game: match.create(payload).state };
      answer(state);
      return { state };
    },

    act(state, payload) {
      if (match.anytime?.(payload)) return match.act(state.game, state.you, payload);
      const side = state.mode === "local" ? match.turn(state.game) : state.you;
      const { over, reply } = match.act(state.game, side, payload);
      return { reply, ...(over ? settle(state, over) : answer(state)) };
    },

    view(state, status) {
      const playing = status === "playing";
      const you = state.mode === "local" && playing ? match.turn(state.game) : state.you;
      return {
        kind: "solo", mode: state.mode, difficulty: state.difficulty, you, yourTurn: playing,
        winner: state.over?.winner ?? null, termination: state.over?.reason ?? null,
        ...match.view(state.game, you, !playing)
      };
    }
  };
}

// A match for a board game where everything is visible. rules:
//   initial()        a position {board, turn, ...}
//   moves(pos)       the legal moves of pos.turn, as whole numbers
//   play(pos, move)  the next position (pos is not changed)
//   end(pos)         null, or {winner: 0|1|null}
//   score(pos, side) how good it looks for side (bigger is better)
//   extra(pos)       more for the page
export function boardMatch(rules) {
  return {
    create: () => ({ state: { pos: rules.initial(), last: null } }),
    turn: (state) => state.pos.turn,
    act(state, side, payload) {
      if (payload.action !== "move") throw new HttpError(400, "action must be move.");
      if (!rules.moves(state.pos).includes(payload.move)) throw new HttpError(400, "That move is not possible here.");
      state.pos = rules.play(state.pos, payload.move);
      state.last = payload.move;
      const end = rules.end(state.pos);
      return end ? { over: end } : {};
    },
    view: (state, side, over) => ({
      board: state.pos.board, turn: state.pos.turn, last: state.last,
      moves: over ? [] : rules.moves(state.pos), ...rules.extra?.(state.pos)
    })
  };
}

const WIN = 100000;

function value(rules, pos, depth, low, high, me) {
  const end = rules.end(pos);
  if (end) return end.winner === null ? 0 : end.winner === me ? WIN + depth : -WIN - depth;
  if (depth === 0) return rules.score(pos, me);
  const mine = pos.turn === me;
  let best = mine ? -Infinity : Infinity;
  for (const move of rules.moves(pos)) {
    const v = value(rules, rules.play(pos, move), depth - 1, low, high, me);
    if (mine) {
      if (v > best) best = v;
      if (best > low) low = best;
    } else {
      if (v < best) best = v;
      if (best < high) high = best;
    }
    if (low >= high) break;
  }
  return best;
}

// Looks `depth` moves ahead (alpha-beta) and picks at random between equally good moves.
// slip: how often it plays any move instead.
export function chooseMove(rules, pos, { depth, slip = 0 }, rand = Math.random) {
  const moves = rules.moves(pos);
  if (moves.length === 1) return moves[0];
  if (rand() < slip) return moves[Math.floor(rand() * moves.length)];
  let best = -Infinity;
  let picks = [];
  for (const move of moves) {
    const v = value(rules, rules.play(pos, move), depth - 1, best === -Infinity ? best : best - 1, Infinity, pos.turn);
    if (v > best) [best, picks] = [v, [move]];
    else if (v === best) picks.push(move);
  }
  return picks[Math.floor(rand() * picks.length)];
}

export function boardGame(id, rules) {
  return versus({
    id,
    match: boardMatch(rules),
    computer: (game, side, difficulty) => ({ action: "move", move: chooseMove(rules, game.pos, rules.levels[difficulty]) })
  });
}
