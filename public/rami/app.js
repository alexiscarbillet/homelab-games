import { $, el, toast } from "/common.js";
import { back, card, shortName } from "/cards.js";
import { versusPage } from "/versus.js";

let shown = null;          // the game the choices below belong to
let selected = new Set();  // cards picked in the hand
let pending = [];          // melds made but not laid down yet (sent together: the opening needs it)
let swapping = false;

function lastLine(game) {
  const who = (e) => (e.side === "you" ? "You" : game.opponent ?? "The computer");
  return game.log.slice(-2).map((e) => {
    if (e.took !== undefined) return `${who(e)} took ${shortName(e.took)}.`;
    if (e.drew) return `${who(e)} drew a card.`;
    if (e.laid) return `${who(e)} laid down ${e.laid} meld${e.laid > 1 ? "s" : ""} (${e.points} points).`;
    if (e.added) return `${who(e)} added ${e.added.map(shortName).join(" ")}.`;
    if (e.swapped !== undefined) return `${who(e)} swapped ${shortName(e.swapped)} for a joker.`;
    return `${who(e)} discarded ${shortName(e.discarded)}.`;
  }).join(" ");
}

function meldBox(meld, { onclick, disabled, extra = "" } = {}) {
  const cards = meld.cards.map((c) => card(c.id, { as: c.joker ? { rank: c.rank, suit: c.suit } : null }));
  const label = `${meld.kind === "set" ? "Set" : "Run"}: ${meld.cards.map((c) => (c.joker ? "joker" : shortName(c.id))).join(" ")}`;
  if (!onclick) return el("div", { class: `meld ${extra}`.trim(), "aria-label": label }, cards);
  return el("button", { type: "button", class: `meld ${extra}`.trim(), disabled, "aria-label": label, onclick }, cards);
}

function draw(game, act) {
  if (shown !== game.id) [shown, selected, pending, swapping] = [game.id, new Set(), [], false];
  const again = () => draw(game, act);
  const hand = new Set(game.hand);
  pending = pending.filter((group) => group.every((id) => hand.has(id)));
  const held = new Set(pending.flat());
  selected = new Set([...selected].filter((id) => hand.has(id) && !held.has(id)));
  const over = game.status !== "playing";
  const mine = game.yourTurn && !over;
  const drawing = mine && game.phase === "draw";
  const playing = mine && game.phase === "play";

  const them = game.opponent ?? "The computer";
  $("#their-label").textContent = `${them}: ${game.theirCount} card${game.theirCount === 1 ? "" : "s"}${game.theirOpened ? "" : " · not opened yet"}`;
  $("#their-hand").replaceChildren(...(game.theirHand
    ? game.theirHand.map((c) => card(c))
    : Array.from({ length: Math.min(game.theirCount, 14) }, () => back())));
  $("#stock").replaceChildren(back({ count: game.stock, label: "Draw a card", disabled: !drawing, onclick: () => act({ action: "draw", from: "stock" }) }));
  $("#top").replaceChildren(game.discard === null ? el("span", { class: "pc-empty" })
    : card(game.discard, { disabled: !drawing, onclick: () => act({ action: "draw", from: "discard" }) }));
  $("#last").textContent = lastLine(game);

  $("#melds").replaceChildren(...(game.melds.length ? game.melds.map((meld, n) => meldBox(meld, {
    extra: meld.mine ? "mine" : "theirs",
    disabled: !playing || !game.opened || !selected.size,
    onclick: () => {
      const cards = [...selected];
      if (swapping) {
        if (cards.length !== 1) return toast("Pick the one card the joker stands for.");
        swapping = false;
        return act({ action: "swap", meld: n, card: cards[0] });
      }
      return act({ action: "add", meld: n, cards });
    }
  })) : [el("p", { class: "muted small", text: "No melds on the table yet." })]));

  $("#pending").hidden = !pending.length;
  $("#pending").replaceChildren(el("span", { class: "muted small", text: "Ready to lay down:" }),
    ...pending.map((ids) => meldBox({ kind: "", cards: ids.map((id) => ({ id, joker: false })) }, { extra: "waiting" })));

  $("#hand").replaceChildren(...game.hand.filter((id) => !held.has(id)).map((id) => card(id, {
    extra: [selected.has(id) && "picked", id === game.taken && "taken"].filter(Boolean).join(" "),
    disabled: over,
    onclick: () => {
      if (selected.has(id)) selected.delete(id);
      else selected.add(id);
      again();
    }
  })));

  $("#group").disabled = !playing || selected.size < 3;
  $("#group").onclick = () => { pending.push([...selected]); selected.clear(); again(); };
  $("#lay").hidden = !pending.length;
  $("#lay").disabled = !playing;
  $("#lay").onclick = () => act({ action: "meld", melds: pending });
  $("#clear").hidden = !pending.length;
  $("#clear").onclick = () => { pending = []; again(); };
  $("#swap").hidden = !game.opened || !game.melds.some((m) => m.cards.some((c) => c.joker));
  $("#swap").setAttribute("aria-pressed", String(swapping));
  $("#swap").disabled = !playing;
  $("#swap").onclick = () => { swapping = !swapping; again(); };
  $("#discard").disabled = !playing || selected.size !== 1;
  $("#discard").onclick = () => act({ action: "discard", card: [...selected][0] });

  $("#help").textContent = over ? "" : game.opened
    ? "Pick cards, then Make a meld and Lay down, or tap a meld on the table to add them to it. Finish with one card: Discard."
    : `Pick cards for each meld and press Make a meld; when they make ${game.opening} points or more, Lay down. Then pick one card to discard.`;
}

function describe(game) {
  if (game.status !== "playing" || !game.yourTurn) return null;
  if (game.phase === "draw") return "Your turn: draw a card, or take the discard";
  return game.opened ? "Lay down or add to the table, then discard" : `Lay down ${game.opening} points or more to open, then discard`;
}

versusPage({ id: "rami", draw, describe }).catch((error) => toast(error.message));
