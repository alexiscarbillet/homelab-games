// Crazy eights, two players, family rules. A card is 0 to 51 as in solitaire: suit = card / 13
// (spades, hearts, clubs, diamonds), rank = card % 13 (0 the ace, 12 the king).
// Play a card of the suit or the rank on top. An 8 goes on anything and names the suit. A 2
// makes the other side draw two, unless they answer with a 2 (it adds up). A jack or an ace
// gives you another turn (with two players a skip and a reverse come to the same). Instead of
// playing you draw one card: if it fits you may play it, otherwise or if you pass, the turn ends.
// The first to have no cards left wins.
import { HttpError } from "../http.js";
import { shuffle } from "../plays.js";
import { versus } from "../versus.js";

export const HAND = 7;
const ACE = 0;
const TWO = 1;
const EIGHT = 7;
const JACK = 10;
const LOG = 8;
const suit = (card) => Math.floor(card / 13);
const rank = (card) => card % 13;
const again = (card) => rank(card) === JACK || rank(card) === ACE;
const isCard = (card) => Number.isInteger(card) && card >= 0 && card < 52;
const sorted = (hand) => [...hand].sort((a, b) => suit(a) - suit(b) || rank(a) - rank(b));

export function deal(rand = Math.random) {
  const deck = shuffle(Array.from({ length: 52 }, (_, i) => i), rand);
  const hands = [deck.splice(0, HAND), deck.splice(0, HAND)];
  // The first card turned up is a plain one.
  const [top] = deck.splice(deck.findIndex((c) => ![ACE, TWO, EIGHT, JACK].includes(rank(c))), 1);
  return { hands, stock: deck, pile: [top], suit: suit(top), pending: 0, turn: 0, drawn: null, log: [] };
}

export function fits(state, card) {
  if (state.pending) return rank(card) === TWO;
  return rank(card) === EIGHT || suit(card) === state.suit || rank(card) === rank(state.pile.at(-1));
}

// What side may play now.
export function playable(state, side) {
  if (state.turn !== side) return [];
  if (state.drawn !== null) return fits(state, state.drawn) ? [state.drawn] : [];
  return state.hands[side].filter((card) => fits(state, card));
}

// Up to n cards from the stock; when it runs out, the played cards but the top one are shuffled.
function take(state, n, rand = Math.random) {
  const cards = [];
  while (cards.length < n) {
    if (!state.stock.length) {
      if (state.pile.length < 2) break;
      state.stock = shuffle(state.pile.splice(0, state.pile.length - 1), rand);
    }
    cards.push(state.stock.pop());
  }
  return cards;
}

function note(state, entry) {
  state.log.push(entry);
  if (state.log.length > LOG) state.log.shift();
}

const match = {
  create: () => ({ state: deal() }),
  turn: (state) => state.turn,

  act(state, side, payload) {
    const hand = state.hands[side];
    const other = 1 - side;
    switch (payload.action) {
      case "play": {
        const { card } = payload;
        if (!isCard(card) || !hand.includes(card)) throw new HttpError(400, "That card is not in your hand.");
        if (!playable(state, side).includes(card)) {
          throw new HttpError(400, state.pending ? `Play a 2 or draw ${state.pending}.` : state.drawn !== null
            ? "Play the card you drew, or pass." : "That card does not fit: same suit or same rank, or an 8.");
        }
        if (rank(card) === EIGHT && ![0, 1, 2, 3].includes(payload.suit)) throw new HttpError(400, "Name a suit for the 8.");
        hand.splice(hand.indexOf(card), 1);
        state.pile.push(card);
        state.drawn = null;
        state.suit = rank(card) === EIGHT ? payload.suit : suit(card);
        if (rank(card) === TWO) state.pending += 2;
        note(state, { side, play: card, suit: state.suit });
        if (!hand.length) return { over: { winner: side } };
        if (!again(card)) state.turn = other;
        return {};
      }
      case "draw": {
        if (state.drawn !== null) throw new HttpError(409, "You have drawn already: play that card, or pass.");
        if (state.pending) {
          const cards = take(state, state.pending);
          hand.push(...cards);
          note(state, { side, draw: cards.length, forced: true });
          state.pending = 0;
          state.turn = other;
          return { reply: { cards } };
        }
        const [card] = take(state, 1);
        note(state, { side, draw: card === undefined ? 0 : 1 });
        if (card === undefined) {
          state.turn = other;
          return {};
        }
        hand.push(card);
        if (fits(state, card)) state.drawn = card;
        else state.turn = other;
        return { reply: { cards: [card] } };
      }
      case "pass":
        if (state.drawn === null) throw new HttpError(409, "Draw a card first.");
        state.drawn = null;
        state.turn = other;
        note(state, { side, pass: true });
        return {};
      default:
        throw new HttpError(400, "action must be play, draw or pass.");
    }
  },

  view(state, side, over) {
    return {
      hand: sorted(state.hands[side]), theirCount: state.hands[1 - side].length,
      top: state.pile.at(-1), suit: state.suit, pending: state.pending, stock: state.stock.length,
      drawn: state.turn === side ? state.drawn : null, turn: state.turn,
      playable: over ? [] : playable(state, side),
      // What the other side drew stays hidden; their plays are on the pile anyway.
      log: state.log.map((entry) => ({ ...entry, side: entry.side === side ? "you" : "them" })),
      theirHand: over ? sorted(state.hands[1 - side]) : null
    };
  }
};

// The suit side holds most of, apart from 8s and the card about to go.
function bestSuit(hand, except) {
  const count = [0, 0, 0, 0];
  for (const card of hand) if (card !== except && rank(card) !== EIGHT) count[suit(card)] += 1;
  return count.indexOf(Math.max(...count));
}

export function choose(state, side, difficulty, rand = Math.random) {
  const options = playable(state, side);
  if (!options.length) return { action: state.drawn !== null ? "pass" : "draw" };
  const hand = state.hands[side];
  const theirs = state.hands[1 - side].length;
  let card;
  if (difficulty === "easy") card = options[Math.floor(rand() * options.length)];
  else {
    const worth = (c) => {
      const left = hand.filter((x) => x !== c);
      let v = left.filter((x) => suit(x) === (rank(c) === EIGHT ? bestSuit(hand, c) : suit(c))).length;
      if (rank(c) === EIGHT) v -= left.length > 1 ? 6 : 0;          // keep the 8s for when nothing else fits
      if (again(c)) v += 2;
      if (rank(c) === TWO) v += 1;
      if (difficulty === "hard" && theirs <= 2 && (rank(c) === TWO || again(c))) v += 6;
      return v + rand() * 0.5;
    };
    card = options.reduce((best, c) => (worth(c) > worth(best) ? c : best));
  }
  return rank(card) === EIGHT
    ? { action: "play", card, suit: difficulty === "easy" ? Math.floor(rand() * 4) : bestSuit(hand, card) }
    : { action: "play", card };
}

export const crazyeights = versus({
  id: "crazyeights",
  match,
  local: false,
  computer: (game, side, difficulty) => choose(game, side, difficulty)
});
