import { $, el, toast } from "/common.js";
import { back, card, shortName, SUITS, SUIT_NAMES } from "/cards.js";
import { versusPage } from "/versus.js";

let eight = null;   // the 8 waiting for its suit

function lastLine(game) {
  const who = (e) => (e.side === "you" ? "You" : game.opponent ?? "The computer");
  const entry = game.log.at(-1);
  if (!entry) return "";
  if (entry.play !== undefined) {
    const named = entry.play % 13 === 7 ? `, asking for ${SUIT_NAMES[entry.suit]}` : "";
    return `${who(entry)} played ${shortName(entry.play)}${named}.`;
  }
  if (entry.draw !== undefined) return `${who(entry)} drew ${entry.draw === 1 ? "a card" : `${entry.draw} cards`}.`;
  return `${who(entry)} passed.`;
}

function draw(game, act) {
  const over = game.status !== "playing";
  const mine = game.yourTurn && !over;
  const playable = new Set(game.playable);
  $("#their-label").textContent = `${game.opponent ?? "The computer"}: ${game.theirCount} card${game.theirCount === 1 ? "" : "s"}`;
  $("#their-hand").replaceChildren(...(game.theirHand
    ? game.theirHand.map((c) => card(c))
    : Array.from({ length: Math.min(game.theirCount, 12) }, () => back())));
  $("#stock").replaceChildren(back({
    count: game.stock, label: game.pending ? `Draw ${game.pending}` : "Draw a card",
    disabled: !mine || game.drawn !== null, onclick: () => act({ action: "draw" })
  }));
  $("#top").replaceChildren(card(game.top));
  $("#suit-now").textContent = game.top % 13 === 7 ? `Asks for ${SUITS[game.suit]}` : "Top card";
  $("#last").textContent = lastLine(game);
  $("#hand").replaceChildren(...game.hand.map((c) => card(c, {
    extra: [playable.has(c) ? "fits" : "", c === game.drawn ? "new" : ""].join(" "),
    disabled: !mine || !playable.has(c),
    onclick: () => {
      if (c % 13 !== 7) return act({ action: "play", card: c });
      eight = c;
      draw(game, act);
    }
  })));
  const picking = mine && eight !== null && game.hand.includes(eight);
  $("#suit-pick").hidden = !picking;
  if (picking) {
    $("#suit-pick").replaceChildren(el("span", { text: "The 8 asks for:" }), ...SUITS.map((s, n) => el("button", {
      type: "button", class: `button suit-button ${n % 2 ? "red" : ""}`, "aria-label": SUIT_NAMES[n], text: s,
      onclick: () => { const c = eight; eight = null; act({ action: "play", card: c, suit: n }); }
    })), el("button", { type: "button", class: "button quiet", text: "Cancel", onclick: () => { eight = null; draw(game, act); } }));
  }
  $("#pass").hidden = !mine || game.drawn === null;
  $("#pass").onclick = () => act({ action: "pass" });
}

function describe(game) {
  if (game.status !== "playing" || !game.yourTurn) return null;
  if (game.pending) return game.playable.length ? `Play a 2, or draw ${game.pending}` : `Draw ${game.pending}`;
  if (game.drawn !== null) return "It fits: play it, or pass";
  const last = game.log.at(-1);
  if (last?.side === "you" && last.play !== undefined) return "Another turn";
  return game.playable.length ? "Your turn" : "Nothing fits: draw a card";
}

versusPage({ id: "crazyeights", draw, describe }).catch((error) => toast(error.message));
