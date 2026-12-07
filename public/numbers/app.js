import { $, api, el, start, statsLine, toast } from "/common.js";
import { rulesButton } from "/rules.js";

const SYMBOL = { "+": "+", "-": "−", "*": "×", "/": "÷" };
let play = null;
let tiles = [];       // { value, used, made }
let steps = [];       // { a, op, b, value, from: [i, j] }
let first = null;     // index of the first number picked
let op = null;
let selected = null;  // index of the number to answer with
let deadline = null;
let ticker = null;

const apply = (a, o, b) => (o === "+" ? a + b : o === "-" ? (a > b ? a - b : null) : o === "*" ? a * b : b && a % b === 0 ? a / b : null);

function reset() {
  tiles = play.numbers.map((value) => ({ value, used: false, made: false }));
  steps = [];
  first = null;
  op = null;
  selected = null;
}

function renderBoard() {
  const over = play.status !== "playing";
  $("#target").textContent = play.target;
  $("#numbers").replaceChildren(...tiles.map((t, i) => el("button", {
    type: "button", text: String(t.value), disabled: over || t.used,
    class: `${t.made ? "made" : ""} ${first === i ? "picked" : ""} ${selected === i ? "selected" : ""}`.trim(),
    onclick: () => pick(i)
  })));
  for (const button of document.querySelectorAll("#ops button")) {
    button.disabled = over || first === null;
    button.setAttribute("aria-pressed", String(op === button.dataset.op));
  }
  $("#steps").replaceChildren(...steps.map((s) => el("li", { text: `${s.a} ${SYMBOL[s.op]} ${s.b} = ${s.value}` })));
  for (const id of ["undo", "reset", "answer"]) $(`#${id}`).disabled = over;
}

function pick(i) {
  if (first === null || op === null) {
    // Choose the first operand (or the number to answer with).
    first = first === i ? null : i;
    selected = i;
    op = null;
    return renderBoard();
  }
  if (i === first) return renderBoard();
  const a = tiles[first].value;
  const b = tiles[i].value;
  const value = apply(a, op, b);
  if (value === null) {
    toast(op === "-" ? "Subtract the smaller from the larger: results must be positive." : "That does not divide exactly.");
    return;
  }
  tiles[first].used = true;
  tiles[i].used = true;
  tiles.push({ value, used: false, made: true });
  steps.push({ a, op, b, value, from: [first, i] });
  first = null;
  op = null;
  selected = tiles.length - 1;
  renderBoard();
}

document.querySelectorAll("#ops button").forEach((button) => button.addEventListener("click", () => {
  op = op === button.dataset.op ? null : button.dataset.op;
  renderBoard();
}));

$("#undo").addEventListener("click", () => {
  const step = steps.pop();
  if (!step) return;
  tiles.pop();
  for (const i of step.from) tiles[i].used = false;
  first = null;
  op = null;
  selected = null;
  renderBoard();
});
$("#reset").addEventListener("click", () => {
  reset();
  renderBoard();
});

function closest() {
  let best = null;
  tiles.forEach((t, i) => {
    if (!t.used && (best === null || Math.abs(t.value - play.target) < Math.abs(tiles[best].value - play.target))) best = i;
  });
  return best;
}

async function answer(index) {
  stopClock();
  const value = index === null || index === undefined ? null : tiles[index].value;
  try {
    ({ play } = await api(`api/plays/${play.id}`, {
      method: "POST", body: { action: "answer", steps: steps.map(({ a, op: o, b }) => ({ a, op: o, b })), value }
    }));
    renderResult();
    refreshStats();
  } catch (error) {
    toast(error.message);
  }
}

$("#answer").addEventListener("click", () => {
  if (selected === null || tiles[selected].used) return toast("Select the number you want to answer with.");
  answer(selected);
});

function renderResult() {
  renderBoard();
  const status = $("#status");
  status.className = "status-line";
  if (play.value === null) {
    status.textContent = "No answer: 0 points.";
    status.classList.add("bad");
  } else {
    status.textContent = play.distance === 0 ? `${play.value}: spot on! 10 points.`
      : `${play.value}, ${play.distance} away: ${play.score} point${play.score === 1 ? "" : "s"}.`;
    status.classList.add(play.score ? "good" : "bad");
  }
  const s = play.solution;
  const box = $("#solution");
  box.hidden = false;
  box.replaceChildren(
    el("h2", { text: s.distance === 0 ? `It can be done exactly:` : `The closest possible is ${s.value} (${s.distance} away):` }),
    el("ol", {}, s.steps.map((x) => el("li", { text: `${x.a} ${SYMBOL[x.op]} ${x.b} = ${x.value}` }))),
    s.steps.length ? null : el("p", { text: `${s.value} is already on the board.` }));
  $("#again").hidden = false;
  $("#clock").textContent = "";
}

function stopClock() {
  clearInterval(ticker);
  ticker = null;
}

function startClock() {
  stopClock();
  if (!play.seconds) {
    $("#clock").textContent = "";
    return;
  }
  // The clock counts from when the round started; reloading does not give more time.
  deadline = new Date(play.createdAt).getTime() + play.seconds * 1000;
  const tick = () => {
    const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    $("#clock").textContent = `${left}s`;
    $("#clock").classList.toggle("urgent", left <= 10);
    if (left === 0) {
      stopClock();
      toast("Time! Answering with your closest number.");
      answer(selected !== null && !tiles[selected].used ? selected : closest());
    }
  };
  tick();
  ticker = setInterval(tick, 250);
}

function show() {
  $("#game").hidden = false;
  $("#solution").hidden = true;
  $("#again").hidden = true;
  $("#status").textContent = "";
  reset();
  if (play.status === "playing") {
    renderBoard();
    startClock();
  } else renderResult();
}

async function newRound() {
  const body = { large: Number($("#large").value), seconds: Number($("#seconds").value) };
  localStorage.setItem("numbers", JSON.stringify(body));
  try {
    ({ play } = await api("api/new", { method: "POST", body }));
    show();
  } catch (error) {
    toast(error.message);
  }
}

async function refreshStats() {
  const { stats } = await api("api/current");
  statsLine($("#stats"), stats);
}

async function main() {
  await start();
  rulesButton("numbers");
  const saved = JSON.parse(localStorage.getItem("numbers") ?? "{}");
  if (saved.large !== undefined) $("#large").value = String(saved.large);
  if (saved.seconds !== undefined) $("#seconds").value = String(saved.seconds);
  const current = await api("api/current");
  statsLine($("#stats"), current.stats);
  if (current.play) {
    play = current.play;
    show();
  }
  $("#setup").addEventListener("submit", (event) => {
    event.preventDefault();
    newRound();
  });
  $("#again").addEventListener("click", newRound);
}

main().catch((error) => toast(error.message));
