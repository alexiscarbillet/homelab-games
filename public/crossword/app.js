import { $, ALPHABETS, api, el, formatTime, setupPickers, start, statsLine, stopwatch, toast, typedLetter } from "/common.js";
import { rulesButton } from "/rules.js";

let play = null;
let fill = [];              // rows of letters, "." empty, "#" block
let cursor = null;          // { r, c }
let direction = "across";
let saveTimer = null;
const clock = stopwatch($("#timer"));

const isBlock = (r, c) => play.blocks[r]?.[c] !== ".";
const input = (r, c) => $(`#grid input[data-r="${r}"][data-c="${c}"]`);

function cluesAt(r, c) {
  return play.clues.map((clue, index) => ({ clue, index })).filter(({ clue }) =>
    clue.direction === "across"
      ? clue.r === r && c >= clue.c && c < clue.c + clue.length
      : clue.c === c && r >= clue.r && r < clue.r + clue.length);
}

function currentClue() {
  if (!cursor) return null;
  const list = cluesAt(cursor.r, cursor.c);
  return list.find((x) => x.clue.direction === direction) ?? list[0] ?? null;
}

function squaresOf(clue) {
  return Array.from({ length: clue.length }, (_, i) =>
    clue.direction === "across" ? [clue.r, clue.c + i] : [clue.r + i, clue.c]);
}

function render() {
  $("#game").hidden = false;
  $("#title").textContent = `${play.theme} · ${play.clues.length} words`;
  fill = play.fill.map((row) => row);
  const numbers = new Map(play.clues.map((clue) => [`${clue.r},${clue.c}`, clue.number]));
  const grid = $("#grid");
  grid.style.gridTemplateColumns = `repeat(${play.width}, 1fr)`;
  const done = play.status !== "playing";
  grid.replaceChildren(...play.blocks.flatMap((row, r) => [...row].map((ch, c) => {
    if (ch === "#") return el("div", { class: "cw-cell block" });
    const value = fill[r][c] === "." ? "" : fill[r][c];
    return el("div", { class: "cw-cell", "data-r": r, "data-c": c },
      numbers.has(`${r},${c}`) ? el("span", { class: "num", text: String(numbers.get(`${r},${c}`)) }) : null,
      el("input", {
        "data-r": r, "data-c": c, value, maxlength: 2, autocomplete: "off", autocapitalize: "characters",
        spellcheck: "false", "aria-label": `Row ${r + 1}, column ${c + 1}`, readonly: done
      }));
  })));
  renderClues();
  const status = $("#status");
  status.className = "status-line";
  status.textContent = play.status === "won"
    ? `Solved in ${formatTime(play.elapsedSeconds)}${play.reveals ? ` with ${play.reveals} square${play.reveals > 1 ? "s" : ""} revealed` : ""}!`
    : play.status === "lost" ? "Answers shown." : "";
  if (play.status === "won") status.classList.add("good");
  for (const id of ["check", "reveal-square", "reveal-word", "give-up"]) $(`#${id}`).disabled = done;
  if (done) clock.stop();
  else clock.start(play.elapsedSeconds);
  if (!done) {
    const first = play.clues[0];
    move(first.r, first.c, first.direction);
  }
}

function renderClues() {
  for (const dir of ["across", "down"]) {
    $(`#${dir}`).replaceChildren(...play.clues.map((clue, index) => ({ clue, index }))
      .filter(({ clue }) => clue.direction === dir)
      .map(({ clue, index }) => el("li", {
        "data-index": index,
        class: squaresOf(clue).every(([r, c]) => fill[r][c] !== ".") ? "done" : "",
        onclick: () => move(clue.r, clue.c, clue.direction)
      }, el("b", { text: String(clue.number) }), clue.clue, ` (${clue.length})`,
      clue.word ? el("span", { class: "muted", text: ` - ${clue.word}` }) : null)));
  }
}

function paint() {
  for (const node of document.querySelectorAll(".cw-cell.in-word, .cw-cell.current")) node.classList.remove("in-word", "current");
  for (const node of document.querySelectorAll(".cw-clues li.active")) node.classList.remove("active");
  const active = currentClue();
  if (!active) return;
  for (const [r, c] of squaresOf(active.clue)) input(r, c).parentElement.classList.add("in-word");
  input(cursor.r, cursor.c).parentElement.classList.add("current");
  $(`.cw-clues li[data-index="${active.index}"]`)?.classList.add("active");
  $("#current-clue").textContent = `${active.clue.number} ${active.clue.direction}: ${active.clue.clue} (${active.clue.length})`;
}

function move(r, c, dir = direction) {
  if (isBlock(r, c)) return;
  cursor = { r, c };
  const list = cluesAt(r, c);
  direction = list.some((x) => x.clue.direction === dir) ? dir : list[0]?.clue.direction ?? dir;
  input(r, c).focus();
  paint();
}

function step(dr, dc) {
  let r = cursor.r + dr;
  let c = cursor.c + dc;
  while (r >= 0 && c >= 0 && r < play.height && c < play.width) {
    if (!isBlock(r, c)) return move(r, c);
    r += dr;
    c += dc;
  }
}

function setLetter(r, c, ch) {
  fill[r] = `${fill[r].slice(0, c)}${ch}${fill[r].slice(c + 1)}`;
  input(r, c).value = ch === "." ? "" : ch;
  input(r, c).parentElement.classList.remove("wrong");
  scheduleSave();
}

function scheduleSave() {
  $("#saved").textContent = "";
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => send({ action: "save" }), 1200);
}

async function send(body) {
  clearTimeout(saveTimer);
  try {
    const result = await api(`api/plays/${play.id}`, { method: "POST", body: { ...body, fill, elapsedSeconds: clock.seconds } });
    const before = play.status;
    play = result.play;
    $("#saved").textContent = "Saved";
    if (body.action === "reveal") {
      fill = play.fill.map((row) => row);
      for (const node of document.querySelectorAll("#grid input")) {
        const ch = fill[Number(node.dataset.r)][Number(node.dataset.c)];
        node.value = ch === "." ? "" : ch;
      }
    }
    if (play.status !== before) {
      render();
      refreshStats();
    } else renderClues();
    paint();
    return result.reply;
  } catch (error) {
    toast(error.message);
    return null;
  }
}

$("#grid").addEventListener("click", (event) => {
  const target = event.target.closest("input");
  if (!target) return;
  const r = Number(target.dataset.r);
  const c = Number(target.dataset.c);
  if (cursor && cursor.r === r && cursor.c === c) move(r, c, direction === "across" ? "down" : "across");
  else move(r, c);
});

$("#grid").addEventListener("keydown", (event) => {
  if (!cursor || play.status !== "playing") return;
  const keys = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
  if (keys[event.key]) {
    event.preventDefault();
    return step(...keys[event.key]);
  }
  if (event.key === " ") {
    event.preventDefault();
    return move(cursor.r, cursor.c, direction === "across" ? "down" : "across");
  }
  if (event.key === "Backspace" || event.key === "Delete") {
    event.preventDefault();
    if (fill[cursor.r][cursor.c] !== "." || event.key === "Delete") setLetter(cursor.r, cursor.c, ".");
    else {
      direction === "across" ? step(0, -1) : step(-1, 0);
      setLetter(cursor.r, cursor.c, ".");
    }
    return renderClues();
  }
  const letter = typedLetter(event.key, ALPHABETS[play.lang]);
  if (letter && !event.ctrlKey && !event.metaKey) {
    event.preventDefault();
    setLetter(cursor.r, cursor.c, letter);
    const [dr, dc] = direction === "across" ? [0, 1] : [1, 0];
    if (!isBlock(cursor.r + dr, cursor.c + dc) && cursor.r + dr < play.height && cursor.c + dc < play.width) step(dr, dc);
    renderClues();
    paint();
  }
});
// Phones type through the input event (no usable key codes).
$("#grid").addEventListener("input", (event) => {
  const target = event.target;
  const letter = typedLetter([...target.value].at(-1) ?? "", ALPHABETS[play.lang]);
  const r = Number(target.dataset.r);
  const c = Number(target.dataset.c);
  setLetter(r, c, letter ?? ".");
  if (letter) direction === "across" ? step(0, 1) : step(1, 0);
  renderClues();
  paint();
});

$("#check").addEventListener("click", async () => {
  const reply = await send({ action: "check" });
  if (!reply) return;
  for (const [r, c] of reply.wrong) input(r, c).parentElement.classList.add("wrong");
  toast(reply.wrong.length ? `${reply.wrong.length} wrong square${reply.wrong.length > 1 ? "s" : ""}.` : "No mistakes so far.");
});
$("#reveal-square").addEventListener("click", async () => {
  if (!cursor) return;
  await send({ action: "reveal", r: cursor.r, c: cursor.c });
});
$("#reveal-word").addEventListener("click", async () => {
  const active = currentClue();
  if (!active) return;
  await send({ action: "reveal", clue: active.index });
});
$("#give-up").addEventListener("click", async () => {
  await send({ action: "give-up" });
});

async function refreshStats() {
  const { stats } = await api("api/current");
  statsLine($("#stats"), stats);
}

window.addEventListener("pagehide", () => {
  if (play?.status === "playing" && saveTimer) {
    fetch(`api/plays/${play.id}`, {
      method: "POST", keepalive: true, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "save", fill, elapsedSeconds: clock.seconds })
    });
  }
});

async function main() {
  await start();
  rulesButton("crossword");
  const [options, current] = await Promise.all([api("api/options"), api("api/current")]);
  const read = setupPickers(options, "crossword");
  statsLine($("#stats"), current.stats);
  if (current.play) {
    play = current.play;
    render();
  }
  $("#setup").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      ({ play } = await api("api/new", { method: "POST", body: read() }));
      render();
      refreshStats();
    } catch (error) {
      toast(error.message);
    }
  });
}

main().catch((error) => toast(error.message));
