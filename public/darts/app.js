import { $, api, el, start, statsLine, toast } from "/common.js";
import { rulesButton } from "/rules.js";

const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const SVG = "http://www.w3.org/2000/svg";
let play = null;
let busy = false;

function svg(tag, attributes) {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attributes)) node.setAttribute(k, v);
  return node;
}

// Point at radius r, angle a degrees clockwise from the top (SVG y points down).
const at = (r, a) => [r * Math.sin((a * Math.PI) / 180), -r * Math.cos((a * Math.PI) / 180)];

function ring(r1, r2, a1, a2) {
  const [x1, y1] = at(r2, a1);
  const [x2, y2] = at(r2, a2);
  const [x3, y3] = at(r1, a2);
  const [x4, y4] = at(r1, a1);
  return `M${x1} ${y1} A${r2} ${r2} 0 0 1 ${x2} ${y2} L${x3} ${y3} A${r1} ${r1} 0 0 0 ${x4} ${y4} Z`;
}

function drawBoard() {
  const board = $("#board");
  board.append(svg("circle", { r: 200, class: "db-surround" }));
  ORDER.forEach((s, i) => {
    const a1 = i * 18 - 9;
    const a2 = i * 18 + 9;
    const dark = i % 2 === 0;
    const parts = [[15.9, 99, 1], [99, 107, 3], [107, 162, 1], [162, 170, 2]];
    for (const [r1, r2, m] of parts) {
      const kind = m === 1 ? (dark ? "db-dark" : "db-light") : (dark ? "db-red" : "db-green");
      board.append(svg("path", { d: ring(r1, r2, a1, a2), class: `db-seg ${kind}`, "data-s": s, "data-m": m }));
    }
    const [x, y] = at(186, i * 18);
    const text = svg("text", { x, y, class: "db-number", "text-anchor": "middle", "dominant-baseline": "central" });
    text.textContent = String(s);
    board.append(text);
  });
  board.append(svg("circle", { r: 15.9, class: "db-seg db-green", "data-s": 25, "data-m": 1 }));
  board.append(svg("circle", { r: 6.35, class: "db-seg db-red", "data-s": 25, "data-m": 2 }));
}

function render() {
  $("#game").hidden = false;
  const over = play.status !== "playing";
  const current = play.players[play.turn];
  $("#players-board").replaceChildren(...play.players.map((p, i) => el("div", {
    class: `card darts-player ${i === play.turn && !over ? "active" : ""} ${play.winner === i ? "winner" : ""}`.trim()
  },
  el("div", { class: "row title-row" }, el("strong", { text: p.name }), el("span", { class: "darts-left", text: String(p.left) })),
  el("p", { class: "muted small", text: `Average ${p.average} per 3 darts · ${p.thrown} darts` }),
  el("p", { class: "small" }, p.visits.slice(-4).reverse().map((v) =>
    el("span", { class: `darts-visit-chip ${v.bust ? "bust" : ""}`.trim(), text: v.bust ? `bust (${v.darts.join(" ")})` : `${v.total} (${v.darts.join(" ")})` }))))));
  $("#visit-label").textContent = over ? "Last visit" : `${current.name}: this visit`;
  $("#visit").replaceChildren(...[0, 1, 2].map((k) => el("span", { class: "darts-slot", text: play.visit[k] ? play.visit[k].label : "–" })));
  $("#checkout").textContent = play.checkout.length ? `Checkout: ${play.checkout.join(" → ")}` : "";
  const status = $("#status");
  status.className = "status-line";
  if (over) {
    const winner = play.players[play.winner];
    status.textContent = play.mode === "computer" ? (play.winner === 0 ? `You win in ${winner.thrown} darts!` : "The computer wins.") : `${winner.name} wins!`;
    status.classList.add(play.mode === "computer" && play.winner !== 0 ? "bad" : "good");
  } else status.textContent = `${current.name} to throw: ${current.left} left`;
  $("#miss").disabled = over || busy;
  $("#undo").disabled = busy || play.players.every((p) => p.thrown === 0);
  $("#again").hidden = !over;
}

async function act(body) {
  if (busy) return;
  busy = true;
  try {
    const before = play;
    ({ play } = await api(`api/plays/${play.id}`, { method: "POST", body }));
    // Tell what the computer threw, if it just had a visit.
    const cpu = play.players.findIndex((p) => p.computer);
    if (cpu >= 0 && play.players[cpu].thrown > before.players[cpu].thrown) {
      const last = play.players[cpu].visits.at(-1);
      if (last) toast(`Computer: ${last.darts.join(", ")}${last.bust ? " (bust)" : ` = ${last.total}`}`);
    }
    if (play.status !== before.status) refreshStats();
  } catch (error) {
    toast(error.message);
  } finally {
    busy = false;
    render();
  }
}

$("#board").addEventListener("click", (event) => {
  const seg = event.target.closest(".db-seg");
  if (!seg || play?.status !== "playing") return;
  act({ action: "throw", dart: { s: Number(seg.dataset.s), m: Number(seg.dataset.m) } });
});
$("#miss").addEventListener("click", () => act({ action: "throw", dart: { s: 0, m: 1 } }));
$("#undo").addEventListener("click", () => act({ action: "undo" }));

function syncFields() {
  const computer = $("#mode").value === "computer";
  $("#level-field").hidden = !computer;
  $("#players-field").hidden = computer;
}

async function newGame() {
  const body = {
    mode: $("#mode").value,
    level: $("#level").value,
    doubleOut: $("#double-out").checked,
    players: $("#players").value.split(",").map((s) => s.trim()).filter(Boolean)
  };
  localStorage.setItem("darts", JSON.stringify(body));
  try {
    ({ play } = await api("api/new", { method: "POST", body }));
    render();
    refreshStats();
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
  rulesButton("darts");
  drawBoard();
  const saved = JSON.parse(localStorage.getItem("darts") ?? "{}");
  if (saved.mode) $("#mode").value = saved.mode;
  if (saved.level) $("#level").value = saved.level;
  if (saved.doubleOut === false) $("#double-out").checked = false;
  if (saved.players?.length) $("#players").value = saved.players.join(", ");
  syncFields();
  $("#mode").addEventListener("change", syncFields);
  const current = await api("api/current");
  statsLine($("#stats"), current.stats);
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
