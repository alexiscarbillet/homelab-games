import { $, el, toast } from "/common.js";
import { versusPage } from "/versus.js";

function draw(game, act) {
  const open = new Set(game.yourTurn ? game.moves : []);
  const name = (side) => (side === 0 ? "Dark" : "Light");
  $("#count").replaceChildren(...[0, 1].flatMap((side) => [
    el("span", { class: `disc small side-${side}`, "aria-hidden": "true" }),
    el("strong", { text: ` ${game.counts[side]} ` }),
    el("span", { class: "muted", text: `${name(side)}${game.mode !== "local" && game.you === side ? " (you)" : ""}  ` })
  ]));
  $("#board").replaceChildren(...game.board.map((side, i) => el("button", {
    type: "button", class: `sq ${open.has(i) ? "target" : ""} ${i === game.last ? "last" : ""}`.trim(), disabled: !open.has(i),
    "aria-label": `Row ${Math.floor(i / 8) + 1}, column ${(i % 8) + 1}${side === -1 ? "" : `, ${name(side).toLowerCase()}`}`,
    onclick: () => act({ action: "move", move: i })
  }, side === -1 ? null : el("span", { class: `disc side-${side}` }))));
}

function describe(game) {
  if (game.status !== "playing" || !game.skipped || game.mode === "local") return null;
  return game.yourTurn ? "Your turn again: the other side has no move" : "You have no move: the other side plays again";
}

versusPage({ id: "reversi", draw, describe }).catch((error) => toast(error.message));
