// Rami, the French family rummy, for two. Two packs and four jokers: a card is 0 to 107, cards
// 0-103 are two packs (face = id % 52, suit = face / 13 as in solitaire, rank = face % 13, 0 the
// ace) and 104-107 the jokers. 13 cards each.
// A turn: draw (stock or the top discard), lay down melds and add cards to the melds on the
// table, then discard one card. A meld is a set (3 or 4 of a rank, all suits different) or a run
// (3 or more following cards of a suit; the ace goes below the 2 or above the king). A joker
// stands for any card, at most one per meld. Your first melds, laid down in one go, must be
// worth 51 points or more (2-10 their value, figures 10, the ace 11, or 1 below a 2; a joker is
// worth the card it stands for). After that you may also add to anyone's melds, and swap a joker
// on the table for the card it stands for. The first with no cards left wins.
// A meld on the table keeps its cards as {id, rank, suit, joker}, rank 0-13 (13: the ace above
// the king) and for a joker the card it stands for (suit null in a set: any missing one).
import { HttpError } from "../http.js";
import { shuffle } from "../plays.js";
import { versus } from "../versus.js";

export const HAND = 13;
export const OPENING = 51;
const LOG = 8;
export const isJoker = (id) => id >= 104;
const face = (id) => id % 52;
const suitOf = (id) => Math.floor(face(id) / 13);
const rankOf = (id) => face(id) % 13;
const isCard = (id) => Number.isInteger(id) && id >= 0 && id < 108;
const order = (id) => (isJoker(id) ? 1000 + id : suitOf(id) * 13 + rankOf(id));
const sorted = (hand) => [...hand].sort((a, b) => order(a) - order(b));

export function deal(rand = Math.random) {
  const deck = shuffle(Array.from({ length: 108 }, (_, i) => i), rand);
  const hands = [deck.splice(0, HAND), deck.splice(0, HAND)];
  return { hands, stock: deck.slice(1), discard: [deck[0]], melds: [], opened: [false, false], turn: 0, phase: "draw", taken: null, log: [] };
}

// A list of card ids as a meld, or null.
export function readMeld(ids) {
  if (!Array.isArray(ids) || ids.length < 3 || !ids.every(isCard) || new Set(ids).size !== ids.length) return null;
  const jokers = ids.filter(isJoker);
  const real = ids.filter((id) => !isJoker(id));
  if (jokers.length > 1 || real.length < 2) return null;
  const r0 = rankOf(real[0]);
  if (real.every((id) => rankOf(id) === r0)) {
    const suits = real.map(suitOf);
    if (new Set(suits).size !== suits.length || ids.length > 4) return null;
    return {
      kind: "set",
      cards: [...real.sort((a, b) => suitOf(a) - suitOf(b)).map((id) => ({ id, rank: r0, suit: suitOf(id), joker: false })),
        ...jokers.map((id) => ({ id, rank: r0, suit: null, joker: true }))]
    };
  }
  const s0 = suitOf(real[0]);
  if (!real.every((id) => suitOf(id) === s0)) return null;
  for (const aceHigh of [false, true]) {
    const at = new Map(real.map((id) => [rankOf(id) === 0 && aceHigh ? 13 : rankOf(id), id]));
    if (at.size !== real.length) continue;
    const ranks = [...at.keys()].sort((a, b) => a - b);
    const gaps = ranks.at(-1) - ranks[0] + 1 - ranks.length;
    if (gaps > jokers.length) continue;
    // A joker not needed in a gap goes on top, or below when the top is the ace.
    let low = ranks[0];
    let high = ranks.at(-1) + jokers.length - gaps;
    if (high > 13) [low, high] = [low - (high - 13), 13];
    if (low < 0 || (low === 0 && high === 13)) continue;
    const spare = [...jokers];
    const cards = [];
    for (let r = low; r <= high; r += 1) {
      cards.push(at.has(r) ? { id: at.get(r), rank: r, suit: s0, joker: false } : { id: spare.pop(), rank: r, suit: s0, joker: true });
    }
    return { kind: "run", cards };
  }
  return null;
}

const points = (rank) => (rank === 0 || rank === 13 ? 11 : Math.min(rank + 1, 10));
// A low ace (A-2-3) is worth 1.
export const meldPoints = (meld) => meld.cards.reduce((sum, c) =>
  sum + (meld.kind === "run" && c.rank === 0 ? 1 : points(c.rank)), 0);

// The card a joker on the table stands for, or null if card cannot take its place.
function replaces(meld, card) {
  const joker = meld.cards.find((c) => c.joker);
  if (!joker || isJoker(card)) return null;
  const same = rankOf(card) === joker.rank % 13;
  if (meld.kind === "run") return same && suitOf(card) === joker.suit ? joker : null;
  return same && !meld.cards.some((c) => !c.joker && c.suit === suitOf(card)) ? joker : null;
}

// Up to one card from the stock; when it runs out, the discards but the top one are shuffled in.
function fromStock(state, rand = Math.random) {
  if (!state.stock.length && state.discard.length > 1) {
    state.stock = shuffle(state.discard.splice(0, state.discard.length - 1), rand);
    state.reshuffled = (state.reshuffled ?? 0) + 1;
  }
  return state.stock.pop();
}
export const RESHUFFLES = 3;
export const TURNS = 300;

function note(state, entry) {
  state.log.push(entry);
  if (state.log.length > LOG) state.log.shift();
}

function fromHand(hand, ids) {
  if (!Array.isArray(ids) || !ids.every((id) => hand.includes(id)) || new Set(ids).size !== ids.length) {
    throw new HttpError(400, "Those cards are not all in your hand.");
  }
}

const match = {
  create: () => ({ state: deal() }),
  turn: (state) => state.turn,

  act(state, side, payload) {
    const hand = state.hands[side];
    const done = () => (hand.length ? {} : { over: { winner: side } });
    const needPlay = () => {
      if (state.phase !== "play") throw new HttpError(409, "Draw a card first.");
    };
    const needOpened = () => {
      if (!state.opened[side]) throw new HttpError(409, `First lay down melds worth ${OPENING} points or more.`);
    };
    const meldAt = (n) => {
      const meld = state.melds[n];
      if (!Number.isInteger(n) || !meld) throw new HttpError(400, "There is no such meld on the table.");
      return meld;
    };
    switch (payload.action) {
      case "draw": {
        if (state.phase !== "draw") throw new HttpError(409, "You have drawn already.");
        if (payload.from === "discard") {
          const card = state.discard.pop();
          if (card === undefined) throw new HttpError(409, "The discard pile is empty.");
          hand.push(card);
          state.taken = card;
          note(state, { side, took: card });
        } else if (payload.from === "stock") {
          const card = fromStock(state);
          // Nothing left, or the game goes round and round: nobody wins.
          if (card === undefined) return { over: { winner: null, reason: "no cards left" } };
          if ((state.reshuffled ?? 0) >= RESHUFFLES) { state.stock.push(card); return { over: { winner: null, reason: "the stock ran out three times" } }; }
          hand.push(card);
          note(state, { side, drew: true });
          state.taken = null;
          state.phase = "play";
          return { reply: { card } };
        } else throw new HttpError(400, "from must be stock or discard.");
        state.phase = "play";
        return {};
      }
      case "meld": {
        needPlay();
        const groups = payload.melds;
        if (!Array.isArray(groups) || !groups.length) throw new HttpError(400, "melds must be a list of card lists.");
        fromHand(hand, groups.flat());
        const melds = groups.map((ids) => {
          const meld = readMeld(ids);
          if (!meld) throw new HttpError(400, "Each meld must be a set (3 or 4 of a rank, all suits different) or a run (3 or more following cards of a suit), with at most one joker.");
          return meld;
        });
        const total = melds.reduce((sum, m) => sum + meldPoints(m), 0);
        if (!state.opened[side] && total < OPENING) {
          throw new HttpError(400, `Your first melds must be worth ${OPENING} points or more; these make ${total}.`);
        }
        state.opened[side] = true;
        for (const meld of melds) state.melds.push({ owner: side, ...meld });
        for (const id of groups.flat()) hand.splice(hand.indexOf(id), 1);
        note(state, { side, laid: melds.length, points: total });
        return done();
      }
      case "add": {
        needPlay();
        needOpened();
        const meld = meldAt(payload.meld);
        fromHand(hand, payload.cards);
        const next = readMeld([...meld.cards.map((c) => c.id), ...payload.cards]);
        if (!next || next.kind !== meld.kind) throw new HttpError(400, "Those cards do not fit that meld.");
        meld.cards = next.cards;
        for (const id of payload.cards) hand.splice(hand.indexOf(id), 1);
        note(state, { side, added: payload.cards });
        return done();
      }
      case "swap": {
        needPlay();
        needOpened();
        const meld = meldAt(payload.meld);
        fromHand(hand, [payload.card]);
        const joker = replaces(meld, payload.card);
        if (!joker) throw new HttpError(400, "That card is not the one the joker stands for.");
        const id = joker.id;
        Object.assign(joker, { id: payload.card, suit: suitOf(payload.card), joker: false });
        hand.splice(hand.indexOf(payload.card), 1, id);
        note(state, { side, swapped: payload.card });
        return {};
      }
      case "discard": {
        needPlay();
        const { card } = payload;
        fromHand(hand, [card]);
        if (card === state.taken && hand.length > 1) throw new HttpError(400, "Keep the card you took from the discard pile for now.");
        hand.splice(hand.indexOf(card), 1);
        state.discard.push(card);
        note(state, { side, discarded: card });
        if (!hand.length) return { over: { winner: side } };
        state.turns = (state.turns ?? 0) + 1;
        if (state.turns >= TURNS) return { over: { winner: null, reason: `${TURNS} turns without a winner` } };
        Object.assign(state, { turn: 1 - side, phase: "draw", taken: null });
        return {};
      }
      default:
        throw new HttpError(400, "action must be draw, meld, add, swap or discard.");
    }
  },

  view(state, side, over) {
    return {
      hand: sorted(state.hands[side]), theirCount: state.hands[1 - side].length,
      opened: state.opened[side], theirOpened: state.opened[1 - side], opening: OPENING,
      melds: state.melds.map((m) => ({ mine: m.owner === side, kind: m.kind, cards: m.cards })),
      discard: state.discard.at(-1) ?? null, discardCount: state.discard.length, stock: state.stock.length,
      phase: state.phase, turn: state.turn, taken: state.turn === side ? state.taken : null,
      // What the other side drew from the stock stays hidden.
      log: state.log.map((entry) => ({ ...entry, side: entry.side === side ? "you" : "them" })),
      theirHand: over ? sorted(state.hands[1 - side]) : null
    };
  }
};

// ---------------------------------------------------------------- the computer

// Melds that can be made from a hand, as {ids, joker} (joker: needs one).
function candidates(hand) {
  const real = hand.filter((id) => !isJoker(id));
  const out = [];
  const subsets = (list, size) => (size === 0 ? [[]] : list.flatMap((x, i) => subsets(list.slice(i + 1), size - 1).map((s) => [x, ...s])));
  for (let r = 0; r < 13; r += 1) {
    const bySuit = new Map();
    for (const id of real) if (rankOf(id) === r && !bySuit.has(suitOf(id))) bySuit.set(suitOf(id), id);
    const one = [...bySuit.values()];
    for (const size of [3, 4]) for (const ids of subsets(one, size)) out.push({ ids, joker: false });
    for (const size of [2, 3]) for (const ids of subsets(one, size)) out.push({ ids, joker: true });
  }
  for (let s = 0; s < 4; s += 1) {
    const at = new Map();
    for (const id of real) if (suitOf(id) === s && !at.has(rankOf(id))) at.set(rankOf(id), id);
    if (at.has(0)) at.set(13, at.get(0));
    for (let low = 0; low <= 13; low += 1) {
      let missing = 0;
      for (let high = low; high <= 13; high += 1) {
        if (!at.has(high)) missing += 1;
        if (missing > 1 || (high === 13 && low === 0)) break;
        const ids = [];
        for (let r = low; r <= high; r += 1) if (at.has(r)) ids.push(at.get(r));
        if (high - low + 1 >= 3 && at.has(low) && at.has(high) && ids.length >= 2) out.push({ ids, joker: missing === 1 });
      }
    }
  }
  return out.map((c) => {
    const meld = readMeld(c.joker ? [...c.ids, 104] : c.ids);
    return meld ? { ...c, points: meldPoints(meld) } : null;
  }).filter(Boolean);
}

// The disjoint melds worth the most points, as lists of ids.
export function plan(hand) {
  const jokers = hand.filter(isJoker);
  const list = candidates(hand).sort((a, b) => b.points - a.points);
  let best = { points: 0, melds: [] };
  let steps = 0;
  const search = (from, used, jokersLeft, points, melds) => {
    if (points > best.points) best = { points, melds: [...melds] };
    for (let i = from; i < list.length && steps < 20000; i += 1) {
      steps += 1;
      const c = list[i];
      if (c.ids.some((id) => used.has(id)) || (c.joker && !jokersLeft)) continue;
      const ids = c.joker ? [...c.ids, jokers[jokers.length - jokersLeft]] : c.ids;
      c.ids.forEach((id) => used.add(id));
      melds.push(ids);
      search(i + 1, used, jokersLeft - (c.joker ? 1 : 0), points + c.points, melds);
      melds.pop();
      c.ids.forEach((id) => used.delete(id));
    }
  };
  search(0, new Set(), jokers.length, 0, []);
  return best;
}

const fitsTable = (state, id) => state.melds.findIndex((m) => {
  const next = readMeld([...m.cards.map((c) => c.id), id]);
  return next && next.kind === m.kind;
});

// How much a card helps the rest of the hand: a joker, pairs, cards near in the same suit.
// A second copy of a card is worth nothing.
function keep(hand, id) {
  if (isJoker(id)) return 100;
  if (hand.some((other) => other !== id && !isJoker(other) && face(other) === face(id) && other < id)) return 0;
  const suits = new Set();
  const near = new Set();
  for (const other of hand) {
    if (other === id || isJoker(other)) continue;
    if (rankOf(other) === rankOf(id) && suitOf(other) !== suitOf(id)) suits.add(suitOf(other));
    const d = Math.abs(rankOf(other) - rankOf(id));
    if (suitOf(other) === suitOf(id) && (d === 1 || d === 2)) near.add(d === 1 ? rankOf(other) : 100 + rankOf(other));
  }
  return 3 * suits.size + [...near].reduce((v, n) => v + (n < 100 ? 3 : 1), 0);
}

export function choose(state, side, difficulty, rand = Math.random) {
  const hand = state.hands[side];
  const opened = state.opened[side];
  if (state.phase === "draw") {
    const top = state.discard.at(-1);
    if (top !== undefined && difficulty !== "easy") {
      const now = plan(hand);
      const with_ = plan([...hand, top]);
      const helps = with_.melds.some((m) => m.includes(top)) && with_.points > now.points &&
        (opened || with_.points >= OPENING || difficulty === "hard");
      if (helps || (opened && fitsTable(state, top) >= 0)) return { action: "draw", from: "discard" };
    }
    return { action: "draw", from: "stock" };
  }
  const best = plan(hand);
  if (best.melds.length && (opened || best.points >= OPENING)) return { action: "meld", melds: best.melds };
  if (opened && (difficulty !== "easy" || hand.length <= 3 || rand() < 0.5)) {
    for (const id of hand) {
      const at = fitsTable(state, id);
      // Jokers are kept for melds, unless only jokers are left.
      if (at >= 0 && (!isJoker(id) || hand.every(isJoker))) return { action: "add", meld: at, cards: [id] };
    }
    if (difficulty === "hard") {
      for (const id of hand) {
        const at = state.melds.findIndex((m) => replaces(m, id));
        if (at >= 0) return { action: "swap", meld: at, card: id };
      }
    }
  }
  const choices = hand.filter((id) => id !== state.taken || hand.length === 1);
  const plain = choices.filter((id) => !isJoker(id));
  const pool = plain.length ? plain : choices;
  if (difficulty === "easy") return { action: "discard", card: pool[Math.floor(rand() * pool.length)] };
  // Before opening, high cards count more: they make the 51 points.
  const cost = (id) => keep(hand, id) * 4 - points(rankOf(id)) * (opened ? 1 : 2.5) +
    (difficulty === "hard" && state.opened[1 - side] && fitsTable(state, id) >= 0 ? 30 : 0) + rand();
  return { action: "discard", card: pool.reduce((a, b) => (cost(b) < cost(a) ? b : a)) };
}

export const rami = versus({
  id: "rami",
  match,
  local: false,
  computer: (game, side, difficulty) => choose(game, side, difficulty)
});
