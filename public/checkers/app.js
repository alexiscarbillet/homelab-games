import { $, el, toast } from "/common.js";
import { versusPage } from "/versus.js";

let selected = null;

function draw(game, act) {
  const moves = game.yourTurn ? game.moves.map((m) => [Math.floor(m / 64), m % 64]) : [];
  const sources = new Set(moves.map(([from]) => from));
  if (game.chain !== null) selected = game.chain;                // it must go on with this piece
  if (!sources.has(selected)) selected = sources.size === 1 ? [...sources][0] : null;
  const targets = new Set(moves.filter(([from]) => from === selected).map(([, to]) => to));
  const last = game.last === null ? [] : [Math.floor(game.last / 64), game.last % 64];
  // Your side is at the bottom; two players on one device keep the board still.
  const order = [...game.board.keys()];
  if (game.mode !== "local" && game.you === 1) order.reverse();
  $("#board").replaceChildren(...order.map((i) => {
    const piece = game.board[i];
    const dark = (Math.floor(i / 8) + (i % 8)) % 2 === 1;
    return el("button", {
      type: "button",
      class: `sq ${dark ? "dark" : "light"} ${last.includes(i) ? "last" : ""} ${i === selected ? "selected" : ""} ${targets.has(i) ? "target" : ""}`,
      disabled: !sources.has(i) && !targets.has(i),
      "aria-label": `Row ${Math.floor(i / 8) + 1}, column ${(i % 8) + 1}${piece === -1 ? "" : `, ${piece & 1 ? "white" : "red"}${piece > 1 ? " king" : ""}`}`,
      onclick() {
        if (targets.has(i)) {
          const move = selected * 64 + i;
          selected = null;
          act({ action: "move", move });
        } else {
          selected = i;
          draw(game, act);
        }
      }
    }, piece === -1 ? null : el("span", { class: `disc side-${piece & 1} ${sources.has(i) ? "can" : ""}`, text: piece > 1 ? "♛︎" : "" }));
  }));
}

function describe(game) {
  if (game.status !== "playing" || !game.yourTurn || game.mode === "local") return null;
  if (game.chain !== null) return "Your turn: take again";
  return game.moves.some((m) => Math.abs((m % 64) - Math.floor(m / 64)) > 9) ? "Your turn: you must take" : null;
}

versusPage({ id: "checkers", draw, describe }).catch((error) => toast(error.message));
