import { $, el, toast } from "/common.js";
import { versusPage } from "/versus.js";

const WIDTH = 7;

function draw(game, act) {
  const line = new Set(game.line);
  const open = new Set(game.yourTurn ? game.moves : []);
  $("#board").replaceChildren(...Array.from({ length: WIDTH }, (_, c) => el("button", {
    type: "button", class: "four-column", disabled: !open.has(c), "aria-label": `Column ${c + 1}`,
    onclick: () => act({ action: "move", move: c })
  }, Array.from({ length: 6 }, (__, r) => {
    const i = r * WIDTH + c;
    const side = game.board[i];
    return el("span", { class: `four-hole ${side === -1 ? "" : `side-${side}`} ${line.has(i) ? "win" : ""} ${i === game.placed ? "last" : ""}`.trim() });
  }))));
}

versusPage({ id: "fourinarow", draw }).catch((error) => toast(error.message));
