// Playing cards for the card games. A card is 0 to 51 (suit = card / 13: spades, hearts, clubs,
// diamonds; rank = card % 13, 0 the ace); Rami adds a second pack (52-103, same faces) and the
// jokers (104 and up). Sizes come from --w on a parent (common.css).
import { el } from "/common.js";

// U+FE0E asks for the plain symbol, not the emoji.
export const SUITS = ["♠︎", "♥︎", "♣︎", "♦︎"];
export const SUIT_NAMES = ["spades", "hearts", "clubs", "diamonds"];
export const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const RANK_NAMES = ["Ace", "2", "3", "4", "5", "6", "7", "8", "9", "10", "Jack", "Queen", "King"];

export const isJoker = (id) => id >= 104;
export const suitOf = (id) => Math.floor((id % 52) / 13);
export const rankOf = (id) => id % 13;
export const cardName = (id) => (isJoker(id) ? "Joker" : `${RANK_NAMES[rankOf(id)]} of ${SUIT_NAMES[suitOf(id)]}`);
export const shortName = (id) => (isJoker(id) ? "joker" : `${RANKS[rankOf(id)]}${SUITS[suitOf(id)]}`);

// A face-up card: a button when onclick is given, otherwise a plain box.
//   as: {rank, suit} for a joker on the table, shown small under the joker sign
export function card(id, { onclick, extra = "", as = null, disabled = false } = {}) {
  const joker = isJoker(id);
  const red = !joker && suitOf(id) % 2 === 1;
  const parts = joker
    ? [el("span", { class: "rank", text: "★" }), as ? el("span", { class: "as", text: `${RANKS[as.rank % 13]}${as.suit === null ? "" : SUITS[as.suit]}` }) : null]
    : [el("span", { class: "rank", text: RANKS[rankOf(id)] }), el("span", { class: "suit", text: SUITS[suitOf(id)] })];
  const classes = ["pc", red && "red", joker && "joker", onclick && !disabled && "movable", extra].filter(Boolean).join(" ");
  if (!onclick) return el("span", { class: classes, role: "img", "aria-label": cardName(id) }, parts);
  return el("button", { type: "button", class: classes, disabled, "aria-label": cardName(id), onclick }, parts);
}

// A face-down card, or a pile of them showing how many.
export function back({ count = null, onclick, label, disabled = false } = {}) {
  const text = count === null ? "" : String(count);
  if (!onclick) return el("span", { class: "pc back", role: "img", "aria-label": label ?? "A card face down", text });
  return el("button", { type: "button", class: "pc back", disabled, "aria-label": label, onclick, text });
}
