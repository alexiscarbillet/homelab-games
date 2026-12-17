import { rulesButton } from "/rules.js";
const THEMES = [["auto", "Like the device"], ["light", "Light"], ["dark", "Night"], ["paper", "Paper"], ["mint", "Mint"]];
const $ = (id) => document.getElementById(id);
const views = ["login", "home", "rank", "puzzle", "settings"];
const SAVE_DELAY_MS = 800;

const state = { user: null, ranks: [], list: { rank: null, status: "unsolved" } };

// ---------------------------------------------------------------- helpers

async function api(path, { method = "GET", body, keepalive = false } = {}) {
  const response = await fetch(path, {
    method,
    keepalive,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    signedOut();
    throw new Error(data.error ?? "Open this page with your personal lab certificate.");
  }
  if (!response.ok) throw Object.assign(new Error(data.error ?? `Request failed (${response.status}).`), { status: response.status });
  return data;
}

function el(tag, { className, text, attrs = {} } = {}, children = []) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  for (const child of children) node.append(child);
  return node;
}

function show(name) {
  if (name !== "puzzle") leavePuzzle();
  for (const view of views) $(`view-${view}`).hidden = view !== name;
  for (const link of document.querySelectorAll("[data-nav]")) {
    link.classList.toggle("active", link.dataset.nav === (name === "settings" ? "settings" : "home"));
  }
}

let toastTimer;
function toast(message) {
  $("toast").textContent = message;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("toast").hidden = true; }, 4000);
}

const clock = (seconds) => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = String(seconds % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
};
const rankLabel = (id) => state.ranks.find((r) => r.id === id)?.label ?? id;
const counted = (n, word) => `${n || "no"} ${word}${n === 1 ? "" : "s"}`;

// ---------------------------------------------------------------- puzzle of the day

function dailyResult(p) {
  return `${clock(p.elapsedSeconds)} · ${counted(p.mistakes, "mistake")} · ${counted(p.hints, "hint")}`;
}

// What the others did today: whether they started or finished, and how, once you are done.
function otherText(other) {
  if (other.status === "playing") return `${other.name}: started`;
  if (other.elapsedSeconds === undefined) return `${other.name}: solved`;
  return `${other.name}: solved in ${dailyResult(other)}`;
}

function renderDailyCard(day) {
  const p = day.progress;
  $("daily-card").hidden = false;
  $("daily-title").textContent = `${day.weekday} · ${day.rank.label}`;
  $("daily-status").textContent = !p ? "Not started" : p.status === "solved"
    ? `Solved in ${dailyResult(p)}` : `In progress · ${clock(p.elapsedSeconds)}`;
  $("daily-others-line").textContent = day.others.length ? day.others.map(otherText).join(" · ") : "";
}

function renderDailyResults(day) {
  const done = day.progress?.status === "solved";
  $("daily-results").hidden = false;
  $("daily-others").replaceChildren(...(day.others.length
    ? day.others.map((o) => el("li", { text: otherText(o) }))
    : [el("li", { className: "muted", text: "Nobody else has played yet." })]));
  const { played, solved, streak } = day.stats;
  $("daily-stats").textContent = [
    done || !day.others.some((o) => o.status === "solved") ? null : "Their times show once you are done.",
    `You: ${solved} solved of ${played} played${streak ? ` · streak ${streak}` : ""}.`
  ].filter(Boolean).join(" ");
}

// ---------------------------------------------------------------- lists

async function loadRanks() {
  const data = await api("api/ranks");
  state.ranks = data.ranks;
  return data;
}

async function showHome() {
  show("home");
  const [{ ranks, inProgress }, day] = await Promise.all([loadRanks(), api("api/daily")]);
  renderDailyCard(day);
  $("continue-box").hidden = inProgress.length === 0;
  $("continue").replaceChildren(...inProgress.map((p) => el("li", {}, [
    el("a", { className: "card continue-row", attrs: { href: `#/puzzle/${p.id}` } }, [
      el("strong", { text: `${rankLabel(p.rank)} #${p.id}` }),
      el("span", { className: "muted", text: ` · ${p.filled} of 81 filled · ${clock(p.elapsedSeconds)}` })
    ])
  ])));
  $("ranks").replaceChildren(...ranks.map((r) => {
    const bar = el("div", { className: "progress", attrs: { "aria-hidden": "true" } }, [
      el("span", { className: "solved" }), el("span", { className: "playing" })
    ]);
    bar.children[0].style.width = `${(100 * r.solved) / r.total}%`;
    bar.children[1].style.width = `${(100 * r.playing) / r.total}%`;
    return el("a", { className: "card rank", attrs: { href: `#/rank/${r.id}` } }, [
      el("h2", { text: r.label }),
      el("p", { className: "muted", text: `${r.min}–${r.max} starting numbers` }),
      el("p", { className: "muted", text: `${r.solved} solved · ${r.playing} in progress · ${r.total} puzzles` }),
      bar
    ]);
  }));
}

async function showRank(id, status) {
  show("rank");
  if (!state.ranks.length) await loadRanks();
  const rank = state.ranks.find((r) => r.id === id);
  if (!rank) return showHome();
  if (state.list.rank !== id) state.list.rank = id;
  if (status) state.list.status = status;
  $("rank-title").textContent = rank.label;
  $("rank-hint").textContent = `${rank.min}–${rank.max} numbers given at the start.`;
  for (const button of $("filters").children) {
    button.setAttribute("aria-selected", String(button.dataset.status === state.list.status));
  }
  const data = await api(`api/puzzles?rank=${id}&status=${state.list.status}&limit=300`);
  $("list-count").textContent = data.total ? `${data.total} puzzles` : "Nothing here yet.";
  $("tiles").replaceChildren(...data.items.map((p) => el("a", {
    className: `puzzle-tile ${p.status}`,
    text: String(p.id),
    attrs: { href: `#/puzzle/${p.id}`, title: `${p.givens} given · ${p.status}` }
  })));
}

// ---------------------------------------------------------------- the board

const game = {
  puzzle: null,          // { id, rank, givens, puzzle, solution }
  grid: [],              // 81 numbers, 0 empty
  notes: [],             // 81 bitmasks
  selected: -1,
  notesMode: false,
  history: [],           // [{ index, value, notes }] before each change
  elapsed: 0,
  mistakes: 0,
  hints: 0,
  solved: false,
  timer: null,
  saveTimer: null,
  dirty: false,
  daily: null            // { date, label } for the puzzle of the day
};

const row = (i) => Math.floor(i / 9);
const col = (i) => i % 9;
const boxOf = (i) => 3 * Math.floor(row(i) / 3) + Math.floor(col(i) / 3);
const peers = (i) => [...Array(81).keys()].filter((j) => j !== i &&
  (row(j) === row(i) || col(j) === col(i) || boxOf(j) === boxOf(i)));
const given = (i) => game.puzzle.puzzle[i] !== "0";
const wrong = (i) => game.grid[i] !== 0 && game.grid[i] !== Number(game.puzzle.solution[i]);

function buildGrid() {
  const grid = $("grid");
  if (grid.children.length) return;
  for (let i = 0; i < 81; i += 1) {
    const cell = el("button", {
      className: "cell",
      attrs: { type: "button", role: "gridcell", "data-index": String(i), "aria-label": `Row ${row(i) + 1}, column ${col(i) + 1}` }
    });
    if (col(i) % 3 === 2 && col(i) < 8) cell.classList.add("edge-right");
    if (row(i) % 3 === 2 && row(i) < 8) cell.classList.add("edge-bottom");
    grid.append(cell);
  }
  grid.addEventListener("click", (event) => {
    const cell = event.target.closest(".cell");
    if (cell) select(Number(cell.dataset.index));
  });
  $("pad").replaceChildren(...Array.from({ length: 9 }, (_, k) => {
    const button = el("button", { className: "pad-key", text: String(k + 1), attrs: { type: "button" } });
    button.addEventListener("click", () => enter(k + 1));
    return button;
  }));
}

function render() {
  const showMistakes = state.user.showMistakes;
  const focus = game.selected >= 0 ? game.grid[game.selected] : 0;
  const peerSet = new Set(game.selected >= 0 ? peers(game.selected) : []);
  for (const cell of $("grid").children) {
    const i = Number(cell.dataset.index);
    const v = game.grid[i];
    cell.classList.toggle("given", given(i));
    cell.classList.toggle("selected", i === game.selected);
    cell.classList.toggle("peer", peerSet.has(i));
    cell.classList.toggle("same", focus !== 0 && v === focus && i !== game.selected);
    cell.classList.toggle("wrong", showMistakes && !given(i) && wrong(i));
    if (v) {
      cell.replaceChildren(el("span", { className: "value", text: String(v) }));
      cell.setAttribute("aria-label", `Row ${row(i) + 1}, column ${col(i) + 1}: ${v}`);
    } else {
      const marks = el("span", { className: "notes", attrs: { "aria-hidden": "true" } });
      for (let d = 1; d <= 9; d += 1) {
        marks.append(el("span", { text: game.notes[i] & (1 << d) ? String(d) : "" }));
      }
      cell.replaceChildren(marks);
      cell.setAttribute("aria-label", `Row ${row(i) + 1}, column ${col(i) + 1}: empty`);
    }
  }
  // Pad keys for digits already placed nine times are dimmed.
  const counts = new Array(10).fill(0);
  for (const v of game.grid) counts[v] += 1;
  for (const [k, key] of [...$("pad").children].entries()) key.classList.toggle("done", counts[k + 1] >= 9);
  $("notes-toggle").setAttribute("aria-pressed", String(game.notesMode));
  $("timer").textContent = clock(game.elapsed);
  $("puzzle-meta").textContent = [
    game.daily?.label,
    `${game.puzzle.givens} given`,
    state.user.showMistakes ? `${game.mistakes} ${game.mistakes === 1 ? "mistake" : "mistakes"}` : null,
    game.hints ? `${game.hints} ${game.hints === 1 ? "hint" : "hints"}` : null
  ].filter(Boolean).join(" · ");
}

function select(i) {
  game.selected = i;
  render();
}

function remember(i) {
  game.history.push({ index: i, value: game.grid[i], notes: game.notes.slice() });
  if (game.history.length > 500) game.history.shift();
}

function enter(digit) {
  const i = game.selected;
  if (game.solved || i < 0 || given(i)) return;
  remember(i);
  if (game.notesMode && game.grid[i] === 0) {
    game.notes[i] ^= 1 << digit;
  } else {
    game.grid[i] = game.grid[i] === digit ? 0 : digit;
    if (game.grid[i] !== 0) {
      if (wrong(i)) game.mistakes += 1;
      else for (const j of peers(i)) game.notes[j] &= ~(1 << digit);   // tidy pencil marks
      game.notes[i] = 0;
    }
  }
  changed();
}

function erase() {
  const i = game.selected;
  if (game.solved || i < 0 || given(i) || (game.grid[i] === 0 && game.notes[i] === 0)) return;
  remember(i);
  game.grid[i] = 0;
  game.notes[i] = 0;
  changed();
}

function undo() {
  const last = game.history.pop();
  if (!last || game.solved) return;
  game.grid[last.index] = last.value;
  game.notes = last.notes;
  game.selected = last.index;
  changed();
}

function hint() {
  if (game.solved) return;
  let i = game.selected;
  if (i < 0 || given(i) || (game.grid[i] !== 0 && !wrong(i))) {
    i = game.grid.findIndex((v, j) => v === 0 || wrong(j));
  }
  if (i < 0) return;
  remember(i);
  game.grid[i] = Number(game.puzzle.solution[i]);
  game.notes[i] = 0;
  game.hints += 1;
  game.selected = i;
  changed();
}

function changed() {
  game.dirty = true;
  if (game.grid.join("") === game.puzzle.solution) {
    game.solved = true;
    stopTimer();
    $("feedback").textContent = `Solved in ${clock(game.elapsed)}${game.mistakes ? ` with ${counted(game.mistakes, "mistake")}` : ""}${game.hints ? ` and ${counted(game.hints, "hint")}` : ""}.`;
    save(true);
  } else {
    scheduleSave();
  }
  render();
}

function payload() {
  return {
    grid: game.grid.join(""),
    notes: game.notes,
    elapsedSeconds: game.elapsed,
    mistakes: game.mistakes,
    hints: game.hints
  };
}

function scheduleSave() {
  clearTimeout(game.saveTimer);
  game.saveTimer = setTimeout(() => save(), SAVE_DELAY_MS);
}

async function save(announce = false, keepalive = false) {
  clearTimeout(game.saveTimer);
  if (!game.puzzle || !game.dirty) return;
  game.dirty = false;
  const daily = game.daily;
  try {
    if (daily) {
      const day = await api("api/daily", { method: "PUT", body: { date: daily.date, ...payload() }, keepalive });
      if (game.daily === daily) renderDailyResults(day);
      return;
    }
    const { progress } = await api(`api/puzzles/${game.puzzle.id}/progress`, { method: "PUT", body: payload(), keepalive });
    if (announce && progress.bestSeconds !== null) toast(`Best time on this puzzle: ${clock(progress.bestSeconds)}.`);
    state.ranks = [];
  } catch (error) {
    // After midnight, a puzzle of the day never saved is over: today's comes instead.
    if (daily && error.status === 409) {
      toast(error.message);
      if (game.daily === daily && location.hash === "#/daily") {
        game.puzzle = null;
        showDaily().catch((e) => toast(e.message));
      }
      return;
    }
    game.dirty = true;
    toast(`Not saved: ${error.message}`);
  }
}

function startTimer() {
  stopTimer();
  game.timer = setInterval(() => {
    if (document.hidden || game.solved) return;
    game.elapsed += 1;
    $("timer").textContent = clock(game.elapsed);
    if (game.elapsed % 15 === 0) {   // keep the saved time close without a request a second
      game.dirty = true;
      save();
    }
  }, 1000);
}

function stopTimer() {
  clearInterval(game.timer);
  game.timer = null;
}

function leavePuzzle() {
  if (!game.puzzle) return;
  stopTimer();
  save(false, true);
}

function openBoard(puzzle, progress, daily) {
  Object.assign(game, {
    puzzle,
    grid: Array.from(progress?.grid ?? puzzle.puzzle, Number),
    notes: progress?.notes?.length === 81 ? progress.notes : new Array(81).fill(0),
    selected: -1,
    notesMode: false,
    history: [],
    elapsed: progress?.elapsedSeconds ?? 0,
    mistakes: progress?.mistakes ?? 0,
    hints: progress?.hints ?? 0,
    solved: progress?.status === "solved",
    dirty: false,
    daily
  });
  // The puzzle of the day is played once: no restart, no next.
  $("restart").hidden = Boolean(daily);
  $("next").hidden = Boolean(daily);
  $("daily-results").hidden = true;
}

async function showPuzzle(id) {
  leavePuzzle();
  show("puzzle");
  buildGrid();
  if (!state.ranks.length) await loadRanks();
  const { puzzle, progress } = await api(`api/puzzles/${id}`);
  openBoard(puzzle, progress, null);
  game.dirty = !progress;   // first visit: save so it shows under "In progress"
  $("puzzle-title").textContent = `${rankLabel(puzzle.rank)} #${puzzle.id}`;
  $("puzzle-back").href = `#/rank/${puzzle.rank}`;
  $("feedback").textContent = game.solved
    ? `Solved${progress.bestSeconds !== null ? ` · best ${clock(progress.bestSeconds)}` : ""}. Restart to play it again.`
    : "";
  render();
  if (!game.solved) startTimer();
  if (game.dirty) save();
}

// The same puzzle for everyone today. Saved from the first number (or 15 seconds in).
async function showDaily() {
  leavePuzzle();
  show("puzzle");
  buildGrid();
  const day = await api("api/daily");
  openBoard(day.puzzle, day.progress, { date: day.date, label: day.rank.label });
  $("puzzle-title").textContent = `Puzzle of the day · ${day.weekday}`;
  $("puzzle-back").href = "#/";
  $("feedback").textContent = game.solved ? `Solved in ${dailyResult(day.progress)}. A new one comes at midnight.` : "";
  render();
  renderDailyResults(day);
  if (!game.solved) startTimer();
}

async function restartPuzzle() {
  if (!confirm("Clear this board and start again? Your best time is kept.")) return;
  await api(`api/puzzles/${game.puzzle.id}/restart`, { method: "POST", body: {} });
  game.puzzle = null;   // nothing to save for the old board
  await showPuzzle(Number(location.hash.split("/")[2]));
}

async function nextPuzzle() {
  await save();
  const { id } = await api(`api/puzzles/next?rank=${game.puzzle.rank}&after=${game.puzzle.id}`);
  if (id === null) toast("Every puzzle of this rank is solved.");
  else location.hash = `#/puzzle/${id}`;
}

function onKey(event) {
  if ($("view-puzzle").hidden || event.ctrlKey && event.key !== "z" || event.metaKey || event.altKey) return;
  if (event.target.closest("input, select, textarea")) return;
  const key = event.key;
  if (/^[1-9]$/.test(key)) enter(Number(key));
  else if (key === "Backspace" || key === "Delete" || key === "0") erase();
  else if (key === "n" || key === "N") { game.notesMode = !game.notesMode; render(); }
  else if (key === "z" || key === "Z") undo();
  else if (key.startsWith("Arrow")) {
    const i = Math.max(game.selected, 0);
    const [dr, dc] = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[key];
    select(((row(i) + dr + 9) % 9) * 9 + ((col(i) + dc + 9) % 9));
  } else return;
  event.preventDefault();
}

// ---------------------------------------------------------------- settings and shell

function applyTheme() {
  document.body.dataset.theme = state.user?.theme ?? "auto";
}

function showSettings() {
  show("settings");
  $("show-mistakes").checked = state.user.showMistakes;
  $("themes").replaceChildren(...THEMES.map(([id, label]) => {
    const button = el("button", {
      className: "theme",
      attrs: { type: "button", role: "radio", "aria-checked": String(state.user.theme === id), "data-theme": id }
    }, [el("span", { className: "swatch", attrs: { "aria-hidden": "true" } }, [el("span", { text: "5" })]), el("span", { text: label })]);
    button.addEventListener("click", () => updateSettings({ theme: id }));
    return button;
  }));
}

async function updateSettings(change) {
  try {
    const { user } = await api("api/me/settings", { method: "PUT", body: change });
    state.user = user;
    applyTheme();
    showSettings();
  } catch (error) {
    toast(error.message);
  }
}

function signedOut() {
  game.puzzle = null;
  stopTimer();
  state.user = null;
  $("nav").hidden = true;
  $("user-tools").hidden = true;
  show("login");
}

function signedIn(user) {
  state.user = user;
  applyTheme();
  $("nav").hidden = false;
  $("user-tools").hidden = false;
  $("user-name").textContent = user.username;
  if (!document.querySelector("#user-tools .button")) rulesButton("sudoku");
}

async function route() {
  if (!state.user) return show("login");
  const [, section, id] = location.hash.replace(/^#/, "").split("/");
  try {
    if (section === "daily") await showDaily();
    else if (section === "rank" && id) await showRank(id);
    else if (section === "puzzle" && /^\d+$/.test(id ?? "")) await showPuzzle(Number(id));
    else if (section === "settings") showSettings();
    else await showHome();
  } catch (error) {
    toast(error.message);
  }
}

function wire() {
  $("filters").addEventListener("click", (event) => {
    const status = event.target.closest("button")?.dataset.status;
    if (status) showRank(state.list.rank, status).catch((error) => toast(error.message));
  });
  $("next-unsolved").addEventListener("click", async () => {
    const { id } = await api(`api/puzzles/next?rank=${state.list.rank}&after=0`);
    if (id === null) toast("Every puzzle of this rank is solved.");
    else location.hash = `#/puzzle/${id}`;
  });
  $("notes-toggle").addEventListener("click", () => { game.notesMode = !game.notesMode; render(); });
  $("erase").addEventListener("click", erase);
  $("undo").addEventListener("click", undo);
  $("hint").addEventListener("click", hint);
  $("restart").addEventListener("click", () => restartPuzzle().catch((error) => toast(error.message)));
  $("next").addEventListener("click", () => nextPuzzle().catch((error) => toast(error.message)));
  $("show-mistakes").addEventListener("change", (event) => updateSettings({ showMistakes: event.target.checked }));
  document.addEventListener("keydown", onKey);
  document.addEventListener("visibilitychange", () => { if (document.hidden) save(false, true); });
  window.addEventListener("pagehide", () => save(false, true));
  window.addEventListener("hashchange", route);
}

async function start() {
  wire();
  try {
    const { user } = await api("api/me");
    signedIn(user);
  } catch {
    signedOut();
  }
  route();
}

start();
