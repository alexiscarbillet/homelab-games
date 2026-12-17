import { $, api, el, formatTime, start, stopwatch, toast } from "/common.js";
import { rulesButton } from "/rules.js";

const LOOK = { "#": "ng-cell full", x: "ng-cell cross", ".": "ng-cell" };
const clock = stopwatch($("#timer"));
let play = null;
let fill = [];              // rows of "#", "x" or "."
let pen = "#";
let stroke = null;          // the mark being dragged
let saveTimer = null;
let queue = Promise.resolve();

const runs = (line) => [...line.join("").matchAll(/#+/g)].map((m) => m[0].length);
const cellAt = (r, c) => $(`#board [data-r="${r}"][data-c="${c}"]`);
const paint = (r, c) => { cellAt(r, c).className = LOOK[fill[r][c]]; };

// Clues whose runs are all there are greyed out (right or not: Check tells).
function markClues() {
  const same = (line, clue) => (runs(line).join() || "0") === clue.join();
  play.rows.forEach((clue, r) => $(`#row-${r}`).classList.toggle("done", same(fill[r], clue)));
  play.cols.forEach((clue, c) => $(`#col-${c}`).classList.toggle("done", same(fill.map((row) => row[c]), clue)));
}

function render() {
  $("#game").hidden = false;
  const over = play.status !== "playing";
  fill = (play.status === "lost" ? play.solution : play.fill).map((row) => [...row]);
  const numbers = (clue) => clue.map((n) => el("span", { text: String(n) }));
  const board = $("#board");
  board.style.gridTemplateColumns = `auto repeat(${play.size}, minmax(0, 1fr))`;
  board.style.maxWidth = `${(play.size + 3) * 42}px`;
  board.replaceChildren(
    el("span"),
    ...play.cols.map((clue, c) => el("div", { class: "ng-clue col", id: `col-${c}` }, numbers(clue))),
    ...play.rows.flatMap((clue, r) => [
      el("div", { class: "ng-clue row-clue", id: `row-${r}` }, numbers(clue)),
      ...Array.from({ length: play.size }, (_, c) => el("div", { "data-r": r, "data-c": c }))
    ]));
  fill.forEach((row, r) => row.forEach((_, c) => paint(r, c)));
  markClues();
  const status = $("#status");
  status.className = `status-line ${play.status === "won" ? "good" : ""}`;
  status.textContent = play.status === "won" ? `${play.title ? `${play.title}! ` : ""}Solved in ${formatTime(play.elapsedSeconds)}.`
    : play.status === "lost" ? `The answer${play.title ? `: ${play.title}` : ""}.` : "";
  for (const id of ["check", "give-up"]) $(`#${id}`).hidden = over;
}

function send(action) {
  clearTimeout(saveTimer);
  const { id } = play;
  queue = queue.then(async () => {
    if (play.id !== id || play.status !== "playing") return;
    const body = { action, fill: fill.map((row) => row.join("")), elapsedSeconds: clock.seconds };
    const { play: next, reply } = await api(`api/plays/${id}`, { method: "POST", body });
    if (play.id !== id) return;
    play = next;
    if (play.status !== "playing") {
      stroke = null;
      clock.stop();
      render();
      await refreshStats();
    } else if (reply) {
      for (const [r, c] of reply.wrong) cellAt(r, c).classList.add("wrong");
      toast(reply.wrong.length ? `${reply.wrong.length} wrong so far, in red.` : "No mistake so far.");
    }
  }).catch((error) => toast(error.message));
}

function mark(node) {
  if (!node) return;
  const r = Number(node.dataset.r);
  const c = Number(node.dataset.c);
  if (stroke === null) stroke = fill[r][c] === "." ? pen : ".";
  // A drag only fills empty squares, so it never eats into other marks.
  else if (stroke !== "." && fill[r][c] !== ".") return;
  if (fill[r][c] === stroke) return;
  fill[r][c] = stroke;
  paint(r, c);
  markClues();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => send("save"), 500);
}

const board = $("#board");
board.addEventListener("pointerdown", (event) => {
  const node = event.target.closest(".ng-cell");
  if (!node || play?.status !== "playing") return;
  event.preventDefault();
  stroke = null;
  mark(node);
  board.setPointerCapture(event.pointerId);
});
board.addEventListener("pointermove", (event) => {
  if (stroke !== null) mark(document.elementFromPoint(event.clientX, event.clientY)?.closest(".ng-cell"));
});
for (const type of ["pointerup", "pointercancel"]) board.addEventListener(type, () => { stroke = null; });

function choosePen(next) {
  pen = next;
  $("#pen-fill").setAttribute("aria-pressed", String(pen === "#"));
  $("#pen-cross").setAttribute("aria-pressed", String(pen === "x"));
}
$("#pen-fill").addEventListener("click", () => choosePen("#"));
$("#pen-cross").addEventListener("click", () => choosePen("x"));
$("#check").addEventListener("click", () => send("check"));
$("#give-up").addEventListener("click", () => {
  if (confirm("Show the answer? It counts as lost.")) send("give-up");
});

async function refreshStats() {
  const { play: current, stats } = await api("api/current");
  $("#stats").textContent = `Solved ${stats.won} of ${stats.played}`;
  return current;
}

function open(next) {
  play = next;
  render();
  clock.start(play.elapsedSeconds);
}

async function main() {
  await start();
  rulesButton("nonogram");
  $("#kind").value = localStorage.getItem("nonogram") ?? "picture";
  const current = await refreshStats();
  if (current) open(current);
  $("#setup").addEventListener("submit", async (event) => {
    event.preventDefault();
    const kind = $("#kind").value;
    if (play?.status === "playing" && fill.some((row) => row.includes("#")) && !confirm("Start a new puzzle? This one counts as lost.")) return;
    localStorage.setItem("nonogram", kind);
    clearTimeout(saveTimer);
    try {
      open((await api("api/new", { method: "POST", body: { kind } })).play);
      refreshStats();
    } catch (error) {
      toast(error.message);
    }
  });
}

main().catch((error) => toast(error.message));
