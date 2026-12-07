import { $, ALPHABETS, api, el, setupPickers, start, statsLine, toast } from "/common.js";
import { rulesButton } from "/rules.js";

const SIZE = 15;
const CENTER = 7 * SIZE + 7;
let options = null;
let play = null;
let points = {};
let rackOrder = [];         // indexes into play.rack, in the order shown
let pending = new Map();    // board square -> { slot, letter, blank }
let selectedSlot = null;
let selectedSquare = null;
let exchanging = false;
let exchangeSlots = new Set();
let hint = null;           // reserved for a ghost display of suggestions
let previewTimer = null;
let busy = false;

const usedSlots = () => new Set([...pending.values()].map((p) => p.slot));

function tile(letter, { blank = false, extra = "" } = {}) {
  return el("div", { class: `tile ${blank ? "blank" : ""} ${extra}`.trim() },
    letter === "?" ? "" : letter, el("sub", { text: blank || letter === "?" ? "" : String(points[letter] ?? "") }));
}

function renderBoard() {
  const last = new Set(play.last);
  const hinted = new Map((hint?.tiles ?? []).map((t) => [t.r * SIZE + t.c, t]));
  $("#board").replaceChildren(...play.board.map((ch, i) => {
    const premium = options.premiums[i];
    const square = el("div", {
      class: `tl-sq ${premium} ${i === CENTER && !ch ? "start" : ""} ${selectedSquare === i ? "selected" : ""}`.trim(),
      "data-i": i, text: !ch && !pending.has(i) && !hinted.has(i) ? premium : ""
    });
    if (ch) {
      const blank = ch !== ch.toUpperCase();
      square.append(tile(ch.toUpperCase(), { blank, extra: last.has(i) ? "last" : "" }));
    } else if (pending.has(i)) {
      const p = pending.get(i);
      square.append(tile(p.letter, { blank: p.blank, extra: "pending" }));
    } else if (hinted.has(i)) {
      const t = hinted.get(i);
      square.append(tile(t.letter, { blank: t.blank, extra: "ghost" }));
    }
    return square;
  }));
}

function renderRack() {
  const used = usedSlots();
  $("#rack").replaceChildren(...rackOrder.map((slot) => {
    const letter = play.rack[slot];
    const node = tile(letter, { blank: letter === "?" });
    node.dataset.slot = slot;
    if (used.has(slot)) node.classList.add("used");
    if (selectedSlot === slot || exchangeSlots.has(slot)) node.classList.add("selected");
    return node;
  }));
}

function describe(entry) {
  const who = entry.who === "you" ? "You" : "Computer";
  switch (entry.kind) {
    case "play": return `${who}: ${entry.words.join(", ")} (+${entry.score})`;
    case "exchange": return `${who} exchanged tiles`;
    case "pass": return `${who} passed`;
    case "resign": return `${who} resigned`;
    case "out": return `${who} went out: +${entry.score} from the other rack`;
    case "blocked": return "Six scoreless turns: game over";
    default: return who;
  }
}

function render() {
  $("#game").hidden = false;
  points = options.languages.find((l) => l.id === play.lang).points;
  if (rackOrder.length !== play.rack.length || rackOrder.some((s) => s >= play.rack.length)) rackOrder = play.rack.map((_, i) => i);
  renderBoard();
  renderRack();
  $("#score-you").textContent = play.scores.you;
  $("#score-computer").textContent = play.scores.computer;
  $("#bag").textContent = `${play.bag} tile${play.bag === 1 ? "" : "s"} in the bag · computer holds ${play.computerTiles}`;
  $("#history").replaceChildren(...[...play.history].reverse().map((h) => el("li", { text: describe(h) })));
  const over = play.status !== "playing";
  for (const id of ["play", "recall", "shuffle", "hint", "exchange", "pass", "resign"]) $(`#${id}`).disabled = over || busy;
  $("#exchange").disabled ||= play.bag < 7;
  const result = $("#result");
  result.className = "status-line";
  result.textContent = !over ? ""
    : play.status === "won" ? "You win!" : play.status === "lost" ? "The computer wins." : "A tie!";
  if (play.status === "won") result.classList.add("good");
  if (play.status === "lost") result.classList.add("bad");
  if (over && play.computerRack) result.textContent += ` Computer's last tiles: ${play.computerRack.join(" ") || "none"}.`;
  $("#letter-values").textContent = Object.entries(points).map(([ch, n]) => `${ch} ${n}`).join(" · ") + " · blank 0";
}

function placements() {
  return [...pending].map(([i, p]) => ({ r: Math.floor(i / SIZE), c: i % SIZE, letter: p.letter, blank: p.blank }));
}

function schedulePreview() {
  clearTimeout(previewTimer);
  const box = $("#preview");
  box.className = "status-line";
  if (!pending.size) {
    box.textContent = "";
    return;
  }
  previewTimer = setTimeout(async () => {
    try {
      const { reply } = await api(`api/plays/${play.id}`, { method: "POST", body: { action: "check", tiles: placements() } });
      box.textContent = `${reply.words.join(", ")}: ${reply.score} points`;
      box.classList.add("good");
    } catch (error) {
      box.textContent = error.message;
      box.classList.add("bad");
    }
  }, 350);
}

function chooseBlank() {
  const dialog = $("#blank-dialog");
  return new Promise((resolve) => {
    $("#blank-letters").replaceChildren(...[...ALPHABETS[play.lang]].map((letter) =>
      el("button", { type: "button", text: letter, onclick: () => { dialog.close(letter); } })));
    dialog.addEventListener("close", () => resolve(dialog.returnValue && dialog.returnValue !== "cancel" ? dialog.returnValue : null), { once: true });
    dialog.returnValue = "";
    dialog.showModal();
  });
}

async function put(slot, square) {
  const letter = play.rack[slot];
  let chosen = letter;
  if (letter === "?") {
    chosen = await chooseBlank();
    if (!chosen) return;
  }
  pending.set(square, { slot, letter: chosen, blank: letter === "?" });
  selectedSlot = null;
  selectedSquare = null;
  hint = null;
  renderBoard();
  renderRack();
  schedulePreview();
}

$("#board").addEventListener("click", (event) => {
  const square = event.target.closest(".tl-sq");
  if (!square || play.status !== "playing" || exchanging) return;
  const i = Number(square.dataset.i);
  if (pending.has(i)) {
    pending.delete(i);
    renderBoard();
    renderRack();
    schedulePreview();
    return;
  }
  if (play.board[i]) return;
  if (selectedSlot !== null) put(selectedSlot, i);
  else {
    selectedSquare = selectedSquare === i ? null : i;
    renderBoard();
  }
});

$("#rack").addEventListener("click", (event) => {
  const node = event.target.closest(".tile");
  if (!node || play.status !== "playing") return;
  const slot = Number(node.dataset.slot);
  if (usedSlots().has(slot)) return;
  if (exchanging) {
    exchangeSlots.has(slot) ? exchangeSlots.delete(slot) : exchangeSlots.add(slot);
  } else if (selectedSquare !== null) {
    put(slot, selectedSquare);
    return;
  } else {
    selectedSlot = selectedSlot === slot ? null : slot;
  }
  renderRack();
});

function recall() {
  pending.clear();
  selectedSlot = null;
  selectedSquare = null;
  renderBoard();
  renderRack();
  schedulePreview();
}

async function act(body) {
  if (busy) return null;
  busy = true;
  render();
  try {
    const before = play.status;
    const result = await api(`api/plays/${play.id}`, { method: "POST", body });
    play = result.play;
    pending.clear();
    hint = null;
    selectedSlot = null;
    selectedSquare = null;
    if (play.status !== before) refreshStats();
    return result;
  } catch (error) {
    toast(error.message);
    return null;
  } finally {
    busy = false;
    render();
    schedulePreview();
  }
}

$("#play").addEventListener("click", () => {
  if (!pending.size) return toast("Place some tiles first.");
  act({ action: "play", tiles: placements() });
});
$("#recall").addEventListener("click", recall);
$("#shuffle").addEventListener("click", () => {
  for (let i = rackOrder.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [rackOrder[i], rackOrder[j]] = [rackOrder[j], rackOrder[i]];
  }
  renderRack();
});
$("#hint").addEventListener("click", async () => {
  recall();
  const result = await act({ action: "hint" });
  if (!result) return;
  if (!result.reply) return toast("No word fits: exchange or pass.");
  // Put the suggested tiles on the board as pending tiles (Recall takes them back).
  const free = new Set(play.rack.map((_, slot) => slot));
  for (const t of result.reply.tiles) {
    const slot = [...free].find((s) => play.rack[s] === (t.blank ? "?" : t.letter));
    if (slot === undefined) continue;
    free.delete(slot);
    pending.set(t.r * SIZE + t.c, { slot, letter: t.letter, blank: t.blank });
  }
  renderBoard();
  renderRack();
  schedulePreview();
});
$("#exchange").addEventListener("click", () => {
  if (!exchanging) {
    recall();
    exchanging = true;
    exchangeSlots = new Set();
    $("#exchange").textContent = "Confirm exchange";
    $("#exchange").setAttribute("aria-pressed", "true");
    toast("Pick the tiles to give back, then press Confirm exchange.");
    renderRack();
    return;
  }
  const letters = [...exchangeSlots].map((slot) => play.rack[slot]);
  exchanging = false;
  exchangeSlots = new Set();
  $("#exchange").textContent = "Exchange";
  $("#exchange").setAttribute("aria-pressed", "false");
  if (letters.length) act({ action: "exchange", letters });
  else renderRack();
});
$("#pass").addEventListener("click", () => {
  if (confirm("Pass this turn?")) act({ action: "pass" });
});
$("#resign").addEventListener("click", () => {
  if (confirm("Resign this game?")) act({ action: "resign" });
});

async function refreshStats() {
  const { stats } = await api("api/current");
  statsLine($("#stats"), stats, { score: true });
}

async function main() {
  await start();
  rulesButton("tiles");
  let current;
  [options, current] = await Promise.all([api("api/options"), api("api/current")]);
  const read = setupPickers(options, "tiles", { themes: false });
  statsLine($("#stats"), current.stats, { score: true });
  if (current.play) {
    play = current.play;
    render();
  }
  $("#setup").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (play?.status === "playing" && !confirm("Start a new game? The one in progress counts as lost.")) return;
    try {
      ({ play } = await api("api/new", { method: "POST", body: read() }));
      rackOrder = [];
      recall();
      render();
      refreshStats();
    } catch (error) {
      toast(error.message);
    }
  });
}

main().catch((error) => toast(error.message));
