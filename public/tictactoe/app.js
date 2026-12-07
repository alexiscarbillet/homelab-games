import { $, api, el, start, toast } from "/common.js";
import { rulesButton } from "/rules.js";

let play = null;
let busy = false;

function render() {
  $("#game").hidden = false;
  const over = play.status !== "playing";
  const line = new Set(play.line);
  $("#board").replaceChildren(...[...play.board].map((ch, i) => el("button", {
    type: "button",
    class: `${ch === "X" ? "x" : ch === "O" ? "o" : ""} ${line.has(i) ? "win" : ""}`.trim(),
    text: ch === "." ? "" : ch,
    disabled: over || ch !== ".",
    "aria-label": ch === "." ? `Square ${i + 1}, empty` : `Square ${i + 1}, ${ch}`,
    onclick: () => move(i)
  })));
  const status = $("#status");
  status.className = "status-line";
  if (play.mode === "local") {
    status.textContent = !over ? `${play.turn} to play`
      : play.result === "draw" ? "Draw." : `${play.result} wins!`;
  } else {
    status.textContent = !over ? "Your move (X)"
      : play.result === "draw" ? "Draw." : play.result === "X" ? "You win!" : "The computer wins.";
    if (play.result === "X") status.classList.add("good");
    if (play.result === "O") status.classList.add("bad");
  }
  $("#again").hidden = !over;
}

async function move(cell) {
  if (busy) return;
  busy = true;
  try {
    const before = play.status;
    ({ play } = await api(`api/plays/${play.id}`, { method: "POST", body: { action: "move", cell } }));
    render();
    if (play.status !== before) refreshStats();
  } catch (error) {
    toast(error.message);
  } finally {
    busy = false;
  }
}

function options() {
  const value = { mode: $("#mode").value, difficulty: $("#difficulty").value, first: $("#first").value };
  localStorage.setItem("tictactoe", JSON.stringify(value));
  return value;
}

function syncFields() {
  const computer = $("#mode").value === "computer";
  $("#difficulty-field").hidden = !computer;
  $("#first-field").hidden = !computer;
}

async function newGame() {
  try {
    ({ play } = await api("api/new", { method: "POST", body: options() }));
    render();
    refreshStats();
  } catch (error) {
    toast(error.message);
  }
}

async function refreshStats() {
  const { stats } = await api("api/current");
  $("#stats").textContent = `Games ${stats.played} · won ${stats.won} · lost ${stats.lost} · drawn ${stats.finished}`;
}

async function main() {
  await start();
  rulesButton("tictactoe");
  const saved = JSON.parse(localStorage.getItem("tictactoe") ?? "{}");
  for (const key of ["mode", "difficulty", "first"]) if (saved[key]) $(`#${key}`).value = saved[key];
  syncFields();
  $("#mode").addEventListener("change", syncFields);
  const current = await api("api/current");
  refreshStats();
  if (current.play) {
    play = current.play;
    render();
  }
  $("#setup").addEventListener("submit", (event) => {
    event.preventDefault();
    newGame();
  });
  $("#again").addEventListener("click", newGame);
}

main().catch((error) => toast(error.message));
