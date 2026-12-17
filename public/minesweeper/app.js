import { $, api, el, formatTime, start, stopwatch, toast } from "/common.js";
import { rulesButton } from "/rules.js";

const SIGN = { flag: "⚑", wrong: "⚑", mine: "✹", boom: "✹" };
const clock = stopwatch($("#timer"));
let play = null;
let flagging = false;
let queue = Promise.resolve();

function render() {
  $("#game").hidden = false;
  const board = $("#board");
  board.style.gridTemplateColumns = `repeat(${play.width}, minmax(0, 1fr))`;
  board.style.maxWidth = `${play.width * 40}px`;
  board.replaceChildren(...play.cells.map((v, i) => el("button", {
    type: "button", "data-i": i, class: `ms-cell ${typeof v === "number" ? `open n${v}` : v ?? ""}`.trim(),
    text: typeof v === "number" ? String(v || "") : SIGN[v] ?? "",
    "aria-label": `Row ${Math.floor(i / play.width) + 1}, column ${(i % play.width) + 1}: ${v === null ? "closed" : v}`
  })));
  $("#left").textContent = `${play.mines - play.flags} left`;
  const status = $("#status");
  status.className = `status-line ${{ won: "good", lost: "bad" }[play.status] ?? ""}`;
  status.textContent = { won: `Cleared in ${formatTime(play.elapsedSeconds)}!`, lost: "Boom. Try again?" }[play.status] ?? "";
}

// Taps wait for each other, so quick ones are never lost.
function act(action, cell) {
  queue = queue.then(async () => {
    if (play?.status !== "playing") return;
    ({ play } = await api(`api/plays/${play.id}`, { method: "POST", body: { action, cell, elapsedSeconds: clock.seconds } }));
    render();
    if (play.status !== "playing") {
      clock.stop();
      await refreshStats();
    }
  }).catch((error) => toast(error.message));
}

function tap(event, flag) {
  const node = event.target.closest(".ms-cell");
  if (!node || play?.status !== "playing") return;
  const i = Number(node.dataset.i);
  const value = play.cells[i];
  if (typeof value === "number") {
    if (value) act("open", i);
  } else if (flag) act("flag", i);
  else if (value !== "flag") act("open", i);
}
$("#board").addEventListener("click", (event) => tap(event, flagging));
$("#board").addEventListener("contextmenu", (event) => {
  event.preventDefault();
  tap(event, true);
});
$("#flag").addEventListener("click", () => {
  flagging = !flagging;
  $("#flag").setAttribute("aria-pressed", String(flagging));
});

async function refreshStats() {
  const { play: current, stats } = await api("api/current");
  const best = stats.fastestByLevel;
  $("#stats").textContent = [`Won ${stats.won} of ${stats.played}`,
    ...["easy", "medium", "hard"].filter((l) => best[l] !== undefined).map((l) => `best ${l} ${formatTime(best[l])}`)].join(" · ");
  return current;
}

function open(next) {
  play = next;
  render();
  clock.start(play.elapsedSeconds);
}

async function main() {
  await start();
  rulesButton("minesweeper");
  $("#level").value = localStorage.getItem("minesweeper") ?? "easy";
  const current = await refreshStats();
  if (current) open(current);
  $("#setup").addEventListener("submit", async (event) => {
    event.preventDefault();
    const level = $("#level").value;
    if (play?.status === "playing" && play.cells.some((v) => typeof v === "number") &&
      !confirm("Start a new game? The one in progress counts as lost.")) return;
    localStorage.setItem("minesweeper", level);
    try {
      open((await api("api/new", { method: "POST", body: { level } })).play);
      refreshStats();
    } catch (error) {
      toast(error.message);
    }
  });
}

main().catch((error) => toast(error.message));
