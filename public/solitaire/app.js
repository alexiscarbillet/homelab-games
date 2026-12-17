import { $, api, el, formatTime, start, stopwatch, toast } from "/common.js";
import { rulesButton } from "/rules.js";

// U+FE0E asks for the plain symbol, not the emoji.
const SUITS = ["♠︎", "♥︎", "♣︎", "♦︎"];
const SUIT_NAMES = ["spades", "hearts", "clubs", "diamonds"];
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const clock = stopwatch($("#timer"));
let play = null;
let selected = null;        // a source: "w", "h0", "t3:2" (src/play/solitaire.js)
let busy = false;

const classes = (...names) => names.filter(Boolean).join(" ");

function card(value, { source = null, extra = "" } = {}) {
  const s = Math.floor(value / 13);
  return el("button", {
    type: "button", class: classes("pc", s % 2 && "red", source && play.targets[source] && "movable", extra),
    "data-source": source, "aria-label": `${RANKS[value % 13]} of ${SUIT_NAMES[s]}`
  }, el("span", { class: "rank", text: RANKS[value % 13] }), el("span", { class: "suit", text: SUITS[s] }));
}

function render() {
  $("#game").hidden = false;
  const goals = new Set(play.targets[selected] ?? []);
  const stock = el("button", {
    type: "button", id: "stock", class: classes("pc", play.stock ? "back" : "empty"), disabled: !play.stock && !play.wasteCount,
    "aria-label": play.stock ? `Turn over, ${play.stock} cards left` : "Start the stock again",
    text: play.stock ? String(play.stock) : "↻"
  });
  const waste = play.waste.map((value, i) => card(value, i === play.waste.length - 1
    ? { source: "w", extra: selected === "w" ? "selected" : "" } : {}));
  const homes = play.home.map((n, s) => el("div", { class: classes("pc-slot", goals.has("h") && "goal"), "data-target": "h" },
    n ? card(s * 13 + n - 1, { source: `h${s}`, extra: selected === `h${s}` ? "selected" : "" })
      : el("span", { class: "pc-empty", text: SUITS[s] })));
  const piles = play.piles.map(({ down, up }, p) => {
    const picked = selected?.startsWith(`t${p}:`) ? Number(selected.slice(3)) : 0;
    return el("div", { class: classes("pile", goals.has(`t${p}`) && "goal"), "data-target": `t${p}` },
      !down && !up.length ? el("span", { class: "pc-empty" }) : null,
      Array.from({ length: down }, () => el("div", { class: "pc back" })),
      up.map((value, i) => card(value, { source: `t${p}:${up.length - i}`, extra: up.length - i <= picked ? "selected" : "" })));
  });
  $("#table").replaceChildren(
    el("div", { class: "sol-top" }, stock, el("div", { class: "waste" }, waste), el("div", { class: "homes" }, homes)),
    el("div", { class: "piles" }, piles));
  $("#undo").disabled = !play.canUndo || play.status !== "playing";
  $("#finish").disabled = !Object.entries(play.targets).some(([from, to]) => to[0] === "h" && (from === "w" || from.endsWith(":1")));
  const status = $("#status");
  status.className = `status-line ${play.status === "won" ? "good" : ""}`;
  status.textContent = play.status === "won" ? `You win! ${play.moves} moves, ${formatTime(play.elapsedSeconds)}.` : "";
}

async function act(body) {
  if (busy || play.status !== "playing") return;
  busy = true;
  selected = null;
  try {
    ({ play } = await api(`api/plays/${play.id}`, { method: "POST", body: { ...body, elapsedSeconds: clock.seconds } }));
    if (play.status !== "playing") {
      clock.stop();
      refreshStats();
    }
  } catch (error) {
    toast(error.message);
  } finally {
    busy = false;
    render();
  }
}

const isEmptyPile = (target) => target?.[0] === "t" && !play.piles[target[1]].up.length;

$("#table").addEventListener("click", (event) => {
  if (play.status !== "playing" || busy) return;
  if (event.target.closest("#stock")) {
    act({ action: "draw" });
    return;
  }
  const source = event.target.closest("[data-source]")?.dataset.source ?? null;
  const target = event.target.closest("[data-target]")?.dataset.target ?? null;
  const goals = play.targets[selected] ?? [];
  if (selected && source === selected) {
    act({ action: "move", from: selected, to: goals[0] });
    return;
  }
  // The server names one empty pile for a king; any other empty one will do.
  if (selected && (goals.includes(target) || (isEmptyPile(target) && goals.some(isEmptyPile)))) {
    act({ action: "move", from: selected, to: target });
    return;
  }
  selected = source && play.targets[source] ? source : null;
  render();
});
$("#undo").addEventListener("click", () => act({ action: "undo" }));
$("#finish").addEventListener("click", () => act({ action: "finish" }));

async function refreshStats() {
  const { play: current, stats } = await api("api/current");
  $("#stats").textContent = `Won ${stats.won} of ${stats.played}${stats.fastestSeconds === null ? "" : ` · fastest ${formatTime(stats.fastestSeconds)}`}`;
  return current;
}

function open(next) {
  play = next;
  selected = null;
  render();
  clock.start(play.elapsedSeconds);
}

async function main() {
  await start();
  rulesButton("solitaire");
  $("#draw").value = localStorage.getItem("solitaire") ?? "1";
  const current = await refreshStats();
  if (current) open(current);
  $("#setup").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (play?.status === "playing" && play.moves > 0 && !confirm("Start a new game? The one in progress counts as lost.")) return;
    const draw = Number($("#draw").value);
    localStorage.setItem("solitaire", String(draw));
    try {
      open((await api("api/new", { method: "POST", body: { draw } })).play);
      refreshStats();
    } catch (error) {
      toast(error.message);
    }
  });
}

main().catch((error) => toast(error.message));
