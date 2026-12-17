// Solitaire (Klondike). A card is 0 to 51: suit = card / 13 (spades, hearts, clubs, diamonds, so
// odd suits are red), rank = card % 13 (0 the ace, 12 the king). The page never gets the cards
// that are face down.
//   stock, waste   the last card is the top one
//   home           how many cards each suit has on its foundation
//   piles          seven of {down, up}; the last card is the front one
// Sources: "w", "h<suit>", "t<pile>:<how many cards>". Targets: "h", "t<pile>".
import { HttpError } from "../http.js";
import { choice, shuffle } from "../plays.js";

const UNDO_LIMIT = 60;
const suit = (card) => Math.floor(card / 13);
const rank = (card) => card % 13;
const red = (card) => suit(card) % 2 === 1;

export function deal(rand = Math.random) {
  const deck = shuffle(Array.from({ length: 52 }, (_, i) => i), rand);
  const piles = Array.from({ length: 7 }, (_, n) => ({ down: deck.splice(0, n), up: deck.splice(0, 1) }));
  return { stock: deck, waste: [], home: [0, 0, 0, 0], piles };
}

// The cards a source would move, front one last; null if there is no such source.
function cardsOf(table, from) {
  if (from === "w") return table.waste.length ? [table.waste.at(-1)] : null;
  const home = /^h([0-3])$/.exec(from);
  if (home) return table.home[home[1]] ? [home[1] * 13 + table.home[home[1]] - 1] : null;
  const pile = /^t([0-6]):(\d{1,2})$/.exec(from);
  if (!pile) return null;
  const { up } = table.piles[pile[1]];
  const n = Number(pile[2]);
  return n >= 1 && n <= up.length ? up.slice(-n) : null;
}

export function targets(table, from) {
  const cards = cardsOf(table, from);
  if (!cards) return [];
  const [first] = cards;
  const out = [];
  if (cards.length === 1 && from[0] !== "h" && table.home[suit(first)] === rank(first)) out.push("h");
  const empty = [];
  table.piles.forEach(({ up, down }, p) => {
    if (from[0] === "t" && from[1] === String(p)) return;
    if (!up.length) {
      // Moving a king that already starts its pile to another empty one changes nothing.
      const pointless = from[0] === "t" && cards.length === table.piles[from[1]].up.length && !table.piles[from[1]].down.length;
      if (rank(first) === 12 && !down.length && !pointless) empty.push(`t${p}`);
    } else if (red(up.at(-1)) !== red(first) && rank(up.at(-1)) === rank(first) + 1) out.push(`t${p}`);
  });
  return [...out, ...empty.slice(0, 1)];
}

function move(table, from, to) {
  const cards = cardsOf(table, from);
  if (from === "w") table.waste.pop();
  else if (from[0] === "h") table.home[from[1]] -= 1;
  else {
    const pile = table.piles[from[1]];
    pile.up.splice(-cards.length);
    if (!pile.up.length && pile.down.length) pile.up.push(pile.down.pop());
  }
  if (to === "h") table.home[suit(cards[0])] += 1;
  else table.piles[to[1]].up.push(...cards);
}

const done = (table) => table.home.every((n) => n === 13);

export const solitaire = {
  id: "solitaire",
  options: () => ({ draw: [1, 3] }),

  create(payload) {
    return { state: { draw: choice(payload.draw, [1, 3], "draw", 1), moves: 0, undo: [], table: deal() } };
  },

  act(state, payload) {
    const { table } = state;
    const before = JSON.stringify(table);
    switch (payload.action) {
      case "undo":
        if (!state.undo.length) throw new HttpError(409, "Nothing to undo.");
        state.table = JSON.parse(state.undo.pop());
        state.moves += 1;
        return {};
      case "draw":
        if (table.stock.length) table.waste.push(...table.stock.splice(-state.draw).reverse());
        else if (table.waste.length) [table.stock, table.waste] = [table.waste.reverse(), []];
        else throw new HttpError(409, "No cards left to turn.");
        break;
      case "move": {
        const { from, to } = payload;
        if (typeof from !== "string" || typeof to !== "string" || !allowed(table, from, to)) {
          throw new HttpError(400, "That card cannot go there.");
        }
        move(table, from, to);
        break;
      }
      case "finish": {
        // Everything that can go home, again and again.
        let moved = false;
        for (let again = true; again;) {
          again = false;
          for (const from of ["w", ...table.piles.map((_, p) => `t${p}:1`)]) {
            if (targets(table, from)[0] !== "h") continue;
            move(table, from, "h");
            again = moved = true;
          }
        }
        if (!moved) throw new HttpError(409, "No card can go home now.");
        break;
      }
      default:
        throw new HttpError(400, "action must be draw, move, undo or finish.");
    }
    state.undo.push(before);
    if (state.undo.length > UNDO_LIMIT) state.undo.shift();
    state.moves += 1;
    return done(table) ? { status: "won" } : {};
  },

  view({ draw, moves, undo, table }, status) {
    const sources = ["w", ...table.home.map((_, s) => `h${s}`),
      ...table.piles.flatMap(({ up }, p) => up.map((_, i) => `t${p}:${up.length - i}`))];
    return {
      draw, moves, canUndo: undo.length > 0,
      stock: table.stock.length, waste: table.waste.slice(-3), wasteCount: table.waste.length, home: table.home,
      piles: table.piles.map(({ down, up }) => ({ down: down.length, up })),
      // Where each card may go, best first.
      targets: status !== "playing" ? {} : Object.fromEntries(sources.map((s) => [s, targets(table, s)]).filter(([, t]) => t.length))
    };
  }
};

// The page is offered one empty pile for a king; any other empty one is as good.
function allowed(table, from, to) {
  const list = targets(table, from);
  if (list.includes(to)) return true;
  const pile = /^t([0-6])$/.exec(to);
  return Boolean(pile) && !table.piles[pile[1]].up.length && from !== to &&
    list.some((t) => t[0] === "t" && !table.piles[t[1]].up.length);
}
