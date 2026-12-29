// Quick eye: any two cards share exactly one symbol; tap it on your card or on the pile's. The
// pile's card then becomes yours and the pile shows the next one. Alone against the clock, or a
// race where both sides may tap at any time: two players on one device, or two accounts.
// game: {deck, top, hands, locked, last}. deck: cards, each a list of 8 symbols (0 to 56) in the
// order they are drawn; top: the pile's card; hands[side]: that side's card; locked[side]: when
// (ms) it may tap again after a wrong symbol; last: the last symbol found {side, symbol}.
import { HttpError } from "../http.js";
import { choice, shuffle } from "../plays.js";

const ORDER = 7;
export const LOCK_MS = 2000;
export const LENGTHS = { short: 10, medium: 20, long: 40 };   // cards to clear, alone
export const GOALS = [5, 10, 15];                             // points to win a race

// The projective plane of order 7: 57 lines (cards) of 8 points (symbols), and any two lines
// meet in exactly one point. Points: (x, y) is 7x + y, the slopes are 49 to 55, 56 is vertical.
export function allCards() {
  const n = [...Array(ORDER).keys()];
  return [
    ...n.flatMap((slope) => n.map((from) => [...n.map((x) => x * ORDER + ((slope * x + from) % ORDER)), 49 + slope])),
    ...n.map((x) => [...n.map((y) => x * ORDER + y), 56]),
    [...n.map((slope) => 49 + slope), 56]
  ];
}

function deal(sides, rounds) {
  const deck = shuffle(allCards()).slice(0, sides + rounds).map((card) => shuffle(card));
  return { deck, top: sides, hands: [...Array(sides).keys()], locked: Array(sides).fill(0), last: null };
}

// {right: true}; {right: false, wait} for a wrong symbol; {wait} while blocked; {late: true}
// when the pile had already changed (the other side was faster), which costs nothing.
function tap(game, side, { symbol, round }) {
  if (!Number.isInteger(symbol) || !Number.isInteger(round)) throw new HttpError(400, "symbol and round must be whole numbers.");
  if (round !== game.top) return { late: true };
  const mine = game.deck[game.hands[side]];
  const pile = game.deck[game.top];
  if (!mine.includes(symbol) && !pile.includes(symbol)) throw new HttpError(400, "That symbol is not on the cards.");
  const now = Date.now();
  if (now < game.locked[side]) return { wait: game.locked[side] - now };
  if (!mine.includes(symbol) || !pile.includes(symbol)) {
    game.locked[side] = now + LOCK_MS;
    return { right: false, wait: LOCK_MS };
  }
  game.hands[side] = game.top;
  game.top += 1;
  game.last = { side, symbol };
  return { right: true };
}

const cards = (game, side) => ({ mine: game.deck[game.hands[side]], pile: game.deck[game.top] });

const match = {
  create(payload) {
    const goal = choice(payload.goal, GOALS, "goal", 10);
    return { state: { goal, ready: [false, false], scores: [0, 0], game: deal(2, 2 * goal - 1) } };
  },

  // Both say they are ready, in any order; then both may tap at any time.
  turn: ({ ready }) => (ready[0] === ready[1] ? null : ready[0] ? 1 : 0),

  act(state, side, payload) {
    const started = state.ready[0] && state.ready[1];
    if (payload.action === "ready") {
      if (started) throw new HttpError(409, "The race has already started.");
      state.ready[side] = true;
      return {};
    }
    if (payload.action !== "tap") throw new HttpError(400, "action must be ready or tap.");
    if (!started) throw new HttpError(409, "Both players must be ready first.");
    const reply = tap(state.game, side, payload);
    if (reply.right) state.scores[side] += 1;
    return { reply, ...(state.scores[side] >= state.goal ? { over: { winner: side } } : {}) };
  },

  // The cards stay hidden until both are ready.
  view({ goal, ready, scores, game }, side, over) {
    const started = ready[0] && ready[1];
    return {
      goal, ready: ready[side], started, round: game.top,
      scores: { you: scores[side], them: scores[1 - side] },
      cards: started && !over ? cards(game, side) : null,
      last: game.last && { you: game.last.side === side, symbol: game.last.symbol }
    };
  }
};

export const quickeye = {
  id: "quickeye",
  levelPath: "$.level",
  match,
  options: () => ({ modes: ["solo", "local"], levels: LENGTHS, goals: GOALS }),

  // On one device the race is the match's, already started, and a tap says whose it is.
  create(payload) {
    if (choice(payload.mode, ["solo", "local"], "mode", "solo") === "local") {
      const { state } = match.create(payload);
      return { state: { mode: "local", winner: null, race: { ...state, ready: [true, true] } } };
    }
    const level = choice(payload.level, Object.keys(LENGTHS), "level", "short");
    return { state: { level, found: 0, mistakes: 0, game: deal(1, LENGTHS[level]) } };
  },

  act(state, payload) {
    if (payload.action !== "tap") throw new HttpError(400, "action must be tap.");
    if (state.mode === "local") {
      if (payload.side !== 0 && payload.side !== 1) throw new HttpError(400, "side must be 0 or 1.");
      const { reply, over } = match.act(state.race, payload.side, payload);
      if (over) state.winner = over.winner;
      return { reply, ...(over ? { status: "finished" } : {}) };
    }
    const reply = tap(state.game, 0, payload);
    if (reply.right) state.found += 1;
    if (reply.right === false) state.mistakes += 1;
    return { reply, ...(state.found === LENGTHS[state.level] ? { status: "won" } : {}) };
  },

  view(state, status) {
    if (state.mode === "local") {
      const { goal, scores, game } = state.race;
      const hands = game.hands.map((card) => game.deck[card]);
      return {
        kind: "local", goal, scores, winner: state.winner, round: game.top, last: game.last,
        cards: status === "playing" ? { hands, pile: game.deck[game.top] } : null
      };
    }
    const { level, found, mistakes, game } = state;
    return {
      kind: "solo", level, total: LENGTHS[level], found, mistakes, round: game.top,
      cards: status === "playing" ? cards(game, 0) : null,
      last: game.last && { you: true, symbol: game.last.symbol }
    };
  }
};
