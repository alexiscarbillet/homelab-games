import { $, api, el, start, toast } from "/common.js";
import { rulesButton } from "/rules.js";

const KEYS = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };
const SWIPE = 24;
let play = null;
let best = 0;
let waiting = 0;
let queue = Promise.resolve();
let from = null;

function tileClass(v, i) {
  return ["mg-tile", v ? `v${Math.min(v, 4096)}` : "", v >= 1000 ? "long" : "",
    i === play.added ? "new" : "", play.merged.includes(i) ? "merged" : ""].filter(Boolean).join(" ");
}

function render() {
  $("#game").hidden = false;
  $("#board").replaceChildren(...play.board.map((v, i) => el("div", { class: tileClass(v, i), text: String(v || "") })));
  best = Math.max(best, play.points);
  $("#stats").replaceChildren(...[["Score", play.points], ["Best", best]].map(([label, value]) =>
    el("span", {}, `${label} `, el("strong", { text: String(value) }))));
  const status = $("#status");
  const over = play.status !== "playing";
  const top = Math.max(...play.board);
  status.className = `status-line ${top >= 2048 ? "good" : over ? "bad" : ""}`;
  status.textContent = over ? `No move left: ${play.points} points, highest tile ${top}.` : top >= 2048 ? `${top}! Keep going.` : "";
}

// Quick swipes wait for each other, up to a few.
function move(direction) {
  if (play?.status !== "playing" || waiting > 3) return;
  waiting += 1;
  queue = queue.then(async () => {
    if (play.status !== "playing") return;
    ({ play } = await api(`api/plays/${play.id}`, { method: "POST", body: { action: "move", direction } }));
    render();
  }).catch((error) => toast(error.message)).finally(() => { waiting -= 1; });
}

document.addEventListener("keydown", (event) => {
  if (!KEYS[event.key] || event.target.closest("dialog, select")) return;
  event.preventDefault();
  move(KEYS[event.key]);
});
$("#arrows").addEventListener("click", (event) => {
  const direction = event.target.closest("[data-d]")?.dataset.d;
  if (direction) move(direction);
});
const board = $("#board");
board.addEventListener("pointerdown", (event) => {
  from = [event.clientX, event.clientY];
  board.setPointerCapture(event.pointerId);
});
board.addEventListener("pointermove", (event) => {
  if (!from) return;
  const dx = event.clientX - from[0];
  const dy = event.clientY - from[1];
  if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE) return;
  from = null;
  move(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : (dy > 0 ? "down" : "up"));
});
for (const type of ["pointerup", "pointercancel"]) board.addEventListener(type, () => { from = null; });

async function newGame() {
  if (play?.status === "playing" && play.moves > 0 && !confirm("Start a new game? Your score is kept.")) return;
  try {
    ({ play } = await api("api/new", { method: "POST", body: {} }));
    render();
  } catch (error) {
    toast(error.message);
  }
}

async function main() {
  await start();
  rulesButton("merge");
  const { play: current, stats } = await api("api/current");
  best = stats.bestScore ?? 0;
  $("#new").addEventListener("click", newGame);
  if (current) {
    play = current;
    render();
  } else await newGame();
}

main().catch((error) => toast(error.message));
