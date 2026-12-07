import { $, api, el, formatTime, setupPickers, start, statsLine, stopwatch, toast } from "/common.js";
import { rulesButton } from "/rules.js";

const COLORS = 5;
let play = null;
let picked = null;          // [r, c] waiting for the second tap
let dragFrom = null;
let dragTo = null;
const clock = stopwatch($("#timer"));

const cellAt = (r, c) => $(`#grid [data-r="${r}"][data-c="${c}"]`);

function lineCells(from, to) {
  if (!from || !to) return [];
  const dr = Math.sign(to[0] - from[0]);
  const dc = Math.sign(to[1] - from[1]);
  const rows = Math.abs(to[0] - from[0]);
  const cols = Math.abs(to[1] - from[1]);
  if (rows && cols && rows !== cols) return [from];
  const length = Math.max(rows, cols) + 1;
  return Array.from({ length }, (_, i) => [from[0] + dr * i, from[1] + dc * i]);
}

function paintFound() {
  for (const node of document.querySelectorAll(".ws-cell")) node.style.background = "";
  const paint = (from, to, color) => {
    for (const [r, c] of lineCells(from, to)) cellAt(r, c).style.background = color;
  };
  play.found.forEach((f, i) => paint(f.from, f.to, `var(--found-${(i % COLORS) + 1})`));
  if (play.solution) {
    play.solution.forEach((s, i) => {
      if (play.found.some((f) => f.index === i)) return;
      for (const [r, c] of lineCells(s.from, s.to)) cellAt(r, c).classList.add("missed");
    });
  }
}

function render() {
  $("#game").hidden = false;
  $("#title").textContent = `${play.theme} · ${play.difficulty}`;
  const grid = $("#grid");
  grid.style.gridTemplateColumns = `repeat(${play.size}, 1fr)`;
  grid.replaceChildren(...play.rows.flatMap((row, r) => [...row].map((ch, c) =>
    el("div", { class: "ws-cell", "data-r": r, "data-c": c, role: "gridcell", text: ch }))));
  renderWords();
  paintFound();
  if (play.status === "playing") clock.start(play.elapsedSeconds);
  else clock.stop();
}

function renderWords() {
  const found = new Set(play.found.map((f) => f.index));
  $("#words").replaceChildren(...play.words.map((w, i) => el("li", { class: found.has(i) ? "found" : "", text: w.display })));
  $("#count").textContent = `${found.size} / ${play.words.length}`;
  const status = $("#status");
  status.className = "status-line";
  if (play.status === "won") {
    status.textContent = `All found in ${formatTime(play.elapsedSeconds)}!`;
    status.classList.add("good");
  } else if (play.status === "lost") {
    status.textContent = "Answers shown.";
  } else status.textContent = "";
  $("#give-up").hidden = play.status !== "playing";
}

function highlight(from, to) {
  for (const node of document.querySelectorAll(".ws-cell.selecting, .ws-cell.start")) node.classList.remove("selecting", "start");
  if (picked) cellAt(...picked).classList.add("start");
  for (const [r, c] of lineCells(from, to)) cellAt(r, c)?.classList.add("selecting");
}

async function submit(from, to) {
  highlight(null, null);
  if (play.status !== "playing") return;
  try {
    const { play: next, reply } = await api(`api/plays/${play.id}`, {
      method: "POST", body: { action: "find", from, to, elapsedSeconds: clock.seconds }
    });
    play = next;
    if (reply.found) {
      renderWords();
      paintFound();
      if (play.status !== "playing") {
        clock.stop();
        refreshStats();
      }
    }
  } catch (error) {
    toast(error.message);
  }
}

function cellFromEvent(event) {
  const node = document.elementFromPoint(event.clientX, event.clientY)?.closest?.(".ws-cell");
  return node ? [Number(node.dataset.r), Number(node.dataset.c)] : null;
}

const grid = $("#grid");
grid.addEventListener("pointerdown", (event) => {
  const cell = cellFromEvent(event);
  if (!cell || play?.status !== "playing") return;
  event.preventDefault();
  dragFrom = cell;
  dragTo = cell;
  highlight(dragFrom, dragTo);
});
grid.addEventListener("pointermove", (event) => {
  if (!dragFrom) return;
  const cell = cellFromEvent(event);
  if (cell) {
    dragTo = cell;
    highlight(dragFrom, dragTo);
  }
});
window.addEventListener("pointerup", () => {
  if (!dragFrom) return;
  const [from, to] = [dragFrom, dragTo];
  dragFrom = null;
  if (from[0] !== to[0] || from[1] !== to[1]) {
    picked = null;
    submit(from, to);
  } else if (picked) {
    const first = picked;
    picked = null;
    submit(first, from);
  } else {
    picked = from;
    highlight(null, null);
  }
});

async function refreshStats() {
  const { stats } = await api("api/current");
  statsLine($("#stats"), stats);
}

async function main() {
  await start();
  rulesButton("wordsearch");
  const [options, current] = await Promise.all([api("api/options"), api("api/current")]);
  const read = setupPickers(options, "wordsearch");
  statsLine($("#stats"), current.stats);
  if (current.play) {
    play = current.play;
    render();
  }
  $("#setup").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      ({ play } = await api("api/new", { method: "POST", body: read() }));
      picked = null;
      render();
      refreshStats();
    } catch (error) {
      toast(error.message);
    }
  });
  $("#give-up").addEventListener("click", async () => {
    // Starting nothing new: mark this one as given up by asking for the answers.
    ({ play } = await api(`api/plays/${play.id}`, { method: "POST", body: { action: "give-up", elapsedSeconds: clock.seconds } }));
    clock.stop();
    render();
    refreshStats();
  });
}

main().catch((error) => toast(error.message));
