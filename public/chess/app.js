import { Chess } from "./vendor/chess.js";
import { Chessground } from "./vendor/chessground.js";
import { Trainer } from "./trainer.js";
import { rulesButton } from "/rules.js";

const THEMES = [
  ["brown", "Walnut"], ["green", "Tournament"], ["blue", "Ocean"],
  ["gray", "Slate"], ["purple", "Amethyst"], ["ice", "Ice"]
];
// lichess.org's piece sets (the ids of PIECE_SETS in src/database.js; licences in the README).
const PIECE_SETS = [
  ["cburnett", "Classic"], ["merida", "Merida"], ["chessnut", "Chessnut"], ["fantasy", "Fantasy"],
  ["celtic", "Celtic"], ["spatial", "Spatial"], ["mpchess", "MPChess"], ["papercut", "Papercut"]
];
const PAGE = 200;
const $ = (id) => document.getElementById(id);
const views = ["login", "categories", "category", "puzzle", "play", "game", "settings"];

const state = {
  user: null,
  categories: [],
  source: "",
  list: { category: null, status: "unsolved", offset: 0 },
  games: new Map(),
  events: null
};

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
  if (name !== "puzzle") leaveDaily();
  for (const view of views) $(`view-${view}`).hidden = view !== name;
  for (const link of document.querySelectorAll("[data-nav]")) {
    const active = (link.dataset.nav === "puzzles" && ["categories", "category", "puzzle"].includes(name)) ||
      (link.dataset.nav === "play" && ["play", "game"].includes(name)) || link.dataset.nav === name;
    link.classList.toggle("active", active);
  }
  window.scrollTo(0, 0);
}

let toastTimer;
function toast(message) {
  const node = $("toast");
  node.textContent = message;
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { node.hidden = true; }, 4000);
}

const clock = (seconds) => {
  const m = Math.floor(seconds / 60);
  const s = String(seconds % 60).padStart(2, "0");
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}:${s}` : `${m}:${s}`;
};
const counted = (n, word) => `${n || "no"} ${word}${n === 1 ? "" : "s"}`;
const colorName = (c) => (c === "w" ? "white" : "black");
const sideToMove = (fen) => (fen.split(" ")[1] === "w" ? "White" : "Black");

function dests(game) {
  const map = new Map();
  for (const move of game.moves({ verbose: true })) {
    if (!map.has(move.from)) map.set(move.from, []);
    map.get(move.from).push(move.to);
  }
  return map;
}

function needsPromotion(game, from, to) {
  const piece = game.get(from);
  return piece?.type === "p" && (to[1] === "8" || to[1] === "1");
}

function choosePromotion() {
  const dialog = $("promotion");
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue || "q"), { once: true });
    dialog.showModal();
  });
}

function applyTheme() {
  document.body.dataset.board = state.user?.boardTheme ?? "brown";
  const set = state.user?.pieceSet ?? "cburnett";
  const href = set === "cburnett" ? "vendor/chessground.cburnett.css" : `pieces/${set}.css`;
  if ($("piece-css").getAttribute("href") !== href) $("piece-css").setAttribute("href", href);
  document.body.dataset.theme = state.user?.theme ?? "auto";
}

// ---------------------------------------------------------------- boards

function makeBoard(element, after) {
  return Chessground(element, {
    coordinates: true,
    animation: { enabled: true, duration: 180 },
    highlight: { lastMove: true, check: true },
    premovable: { enabled: false },
    draggable: { showGhost: true },
    movable: { free: false, showDests: true, events: { after } }
  });
}

function setBoard(board, game, { orientation, movable, lastMove }) {
  board.set({
    fen: game.fen(),
    orientation,
    turnColor: colorName(game.turn()),
    check: game.inCheck() ? colorName(game.turn()) : false,
    lastMove,
    movable: movable
      ? { color: colorName(game.turn()), dests: dests(game) }
      : { color: undefined, dests: new Map() }
  });
  board.setAutoShapes([]);
}

// ---------------------------------------------------------------- puzzles

async function loadCategories() {
  const data = await api("api/categories");
  state.categories = data.categories;
  state.source = data.source;
  return data;
}

async function showCategories() {
  show("categories");
  const [, day] = await Promise.all([loadCategories(), api("api/daily")]);
  renderDailyCard(day);
  $("source").textContent = `From ${state.source}.`;
  const list = $("categories");
  list.replaceChildren(...state.categories.map((c) => {
    const bar = el("div", { className: "progress", attrs: { "aria-hidden": "true" } }, [
      el("span", { className: "solved" }),
      el("span", { className: "failed" })
    ]);
    bar.children[0].style.width = `${(100 * c.solved) / c.total}%`;
    bar.children[1].style.width = `${(100 * c.failed) / c.total}%`;
    return el("a", { className: "card category", attrs: { href: `#/puzzles/${c.id}` } }, [
      el("h2", { text: c.label }),
      el("p", { className: "muted", text: `${c.solved} solved · ${c.failed} failed · ${c.total - c.solved - c.failed} new of ${c.total}` }),
      bar
    ]);
  }));
}

async function showCategory(id, status) {
  show("category");
  if (!state.categories.length) await loadCategories();
  const category = state.categories.find((c) => c.id === id);
  if (!category) return showCategories();
  if (state.list.category !== id) Object.assign(state.list, { category: id, offset: 0 });
  if (status) Object.assign(state.list, { status, offset: 0 });
  $("category-title").textContent = category.label;
  for (const button of $("filters").children) {
    button.setAttribute("aria-selected", String(button.dataset.status === state.list.status));
  }
  const { status: wanted, offset } = state.list;
  const data = await api(`api/puzzles?category=${id}&status=${wanted}&offset=${offset}&limit=${PAGE}`);
  $("list-count").textContent = data.total === 0
    ? (wanted === "unsolved" ? "Every puzzle here is solved." : "No puzzles here yet.")
    : `${data.total} puzzles${data.total > PAGE ? ` · ${offset + 1}–${Math.min(offset + PAGE, data.total)}` : ""}`;
  $("tiles").replaceChildren(...data.items.map((p) => el("a", {
    className: `puzzle-tile ${p.status}`,
    text: String(p.id),
    attrs: { href: `#/puzzle/${p.id}`, title: `Puzzle ${p.id} · ${p.status}` }
  })));
  $("prev-page").hidden = offset === 0;
  $("next-page").hidden = offset + PAGE >= data.total;
}

const puzzle = {
  board: null,
  trainer: null,
  data: null,
  orientation: "white",
  recorded: false,   // this attempt was already saved
  failed: false,     // a wrong move or the solution was shown
  lastMove: undefined,
  daily: null,       // { date, done } for the puzzle of the day
  elapsed: 0,        // its clock, in seconds
  timer: null,
  hintAt: -1         // the move a hint was counted for
};

function puzzleBoard() {
  if (!puzzle.board) {
    puzzle.board = makeBoard($("puzzle-board"), (from, to) => {
      puzzlePlayed(from, to).catch((error) => toast(error.message));
    });
  }
  return puzzle.board;
}

function feedback(text, tone = "") {
  const node = $("puzzle-feedback");
  node.textContent = text;
  node.dataset.tone = tone;
}

function refreshPuzzleBoard(movable = !puzzle.trainer.done) {
  setBoard(puzzleBoard(), puzzle.trainer.game, { orientation: puzzle.orientation, movable, lastMove: puzzle.lastMove });
}

async function record(solved) {
  if (puzzle.recorded) return;
  puzzle.recorded = true;
  const { progress } = await api(`api/puzzles/${puzzle.data.id}`, { method: "POST", body: { solved } });
  $("puzzle-status").textContent = statusText(progress);
  state.categories = [];   // counts changed
}

function statusText(progress) {
  if (progress.status === "unseen") return "New puzzle";
  if (progress.status === "failed") return `Not solved yet · ${progress.attempts} ${progress.attempts === 1 ? "try" : "tries"}`;
  return `Solved · ${progress.solves} of ${progress.attempts} ${progress.attempts === 1 ? "try" : "tries"}`;
}

async function showPuzzle(id) {
  leaveDaily();
  show("puzzle");
  puzzle.board?.redrawAll();   // measured while its view was hidden
  const { puzzle: data, progress } = await api(`api/puzzles/${id}`);
  Object.assign(puzzle, {
    data,
    trainer: new Trainer(Chess, data),
    recorded: false,
    failed: false,
    lastMove: undefined,
    orientation: data.fen.split(" ")[1] === "w" ? "white" : "black"
  });
  for (const name of ["retry", "next"]) $(name).hidden = false;
  for (const name of ["puzzle-timer", "daily-results"]) $(name).hidden = true;
  const label = state.categories.find((c) => c.id === data.category)?.label ?? data.category;
  $("puzzle-title").textContent = `Puzzle ${data.id}`;
  $("puzzle-back").href = `#/puzzles/${data.category}`;
  $("puzzle-back").textContent = `← ${label}`;
  $("puzzle-prompt").textContent = data.prompt;
  $("puzzle-status").textContent = statusText(progress);
  $("puzzle-line").hidden = true;
  $("puzzle-line").textContent = `Solution: ${data.line}`;
  feedback(`${sideToMove(data.fen)} to move.`);
  refreshPuzzleBoard();
}

async function puzzlePlayed(from, to) {
  const trainer = puzzle.trainer;
  const promotion = needsPromotion(trainer.game, from, to) ? await choosePromotion() : "";
  const move = from + to + promotion;
  feedback("Checking…");
  await new Promise((resolve) => setTimeout(resolve, 0));   // let the board finish its animation
  const result = trainer.play(move);
  if (result.result === "wrong" || result.result === "illegal") {
    puzzle.failed = true;
    feedback("Not this one. Try again, or ask for a hint.", "bad");
    refreshPuzzleBoard();
    return puzzle.daily ? dailyEvent("wrong") : record(false);
  }
  puzzle.lastMove = [result.move.from, result.move.to];
  refreshPuzzleBoard(false);
  if (result.reply) {
    await new Promise((resolve) => setTimeout(resolve, 350));
    puzzle.lastMove = [result.reply.from, result.reply.to];
  }
  if (result.result === "solved") {
    $("puzzle-line").hidden = false;
    refreshPuzzleBoard(false);
    if (puzzle.daily) {
      feedback(`Solved in ${clock(puzzle.elapsed)}.`, "good");
      return dailyEvent("solved");
    }
    feedback(puzzle.failed ? "Solved, after a slip. It stays on your list." : "Solved!", "good");
    return record(!puzzle.failed);
  }
  const left = trainer.mateIn ? trainer.mateIn - trainer.played : 0;
  feedback(left ? `Good. Mate in ${left} now.` : "Good. Keep going.", "good");
  refreshPuzzleBoard();
}

function puzzleHint() {
  const trainer = puzzle.trainer;
  if (trainer.done) return;
  const hint = trainer.hint();
  if (!hint) return feedback("No hint found for this position.");
  puzzleBoard().setAutoShapes([{ orig: hint.slice(0, 2), brush: "green" }]);
  feedback("The highlighted piece moves.");
  // The puzzle of the day counts one hint per move, however often it is asked.
  if (puzzle.daily && puzzle.hintAt !== trainer.played) {
    puzzle.hintAt = trainer.played;
    dailyEvent("hint");
  }
}

async function puzzleSolution() {
  const trainer = puzzle.trainer;
  if (trainer.done) return;
  if (puzzle.daily && !confirm("Show the solution? Today's puzzle then counts as not solved.")) return;
  puzzle.failed = true;
  if (puzzle.daily) await dailyEvent("solution");
  else await record(false);
  $("puzzle-line").hidden = false;
  for (let i = 0; i < 20 && !trainer.done; i += 1) {
    const hint = trainer.hint();
    if (!hint) break;
    const result = trainer.play(hint);
    puzzle.lastMove = [result.move.from, result.move.to];
    refreshPuzzleBoard(false);
    await new Promise((resolve) => setTimeout(resolve, 600));
    if (result.reply) {
      puzzle.lastMove = [result.reply.from, result.reply.to];
      refreshPuzzleBoard(false);
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
  }
  feedback(puzzle.daily ? "That was the solution. A new puzzle comes at midnight." : "That was the solution. Retry it later.");
}

// ---------------------------------------------------------------- puzzle of the day

const dailyResult = (p) => `${clock(p.elapsedSeconds)} · ${counted(p.mistakes, "wrong move")} · ${counted(p.hints, "hint")}`;

// What the others did today: whether they started or finished, and how, once you are done.
function otherText(other) {
  if (other.status === "playing") return `${other.name}: started`;
  const what = other.status === "solved" ? "solved" : "saw the solution";
  if (other.elapsedSeconds === undefined) return `${other.name}: ${what}`;
  return `${other.name}: ${what} ${other.status === "solved" ? "in" : "after"} ${dailyResult(other)}`;
}

function renderDailyCard(day) {
  const p = day.progress;
  $("daily-card").hidden = false;
  $("daily-title").textContent = `${day.weekday} · ${day.rating.label}`;
  $("daily-status").textContent = !p ? "Not started"
    : p.status === "playing" ? `In progress · ${clock(p.elapsedSeconds)}`
      : p.status === "solved" ? `Solved in ${dailyResult(p)}` : `Solution shown after ${dailyResult(p)}`;
  $("daily-others-line").textContent = day.others.map(otherText).join(" · ");
}

function renderDailyResults(day) {
  const done = Boolean(day.progress) && day.progress.status !== "playing";
  $("daily-results").hidden = false;
  $("daily-others").replaceChildren(...(day.others.length
    ? day.others.map((o) => el("li", { text: otherText(o) }))
    : [el("li", { className: "muted", text: "Nobody else has played yet." })]));
  const { played, solved, streak } = day.stats;
  $("daily-stats").textContent = [
    done || !day.others.some((o) => o.status !== "playing") ? null : "Their times show once you are done.",
    `You: ${solved} solved of ${played} played${streak ? ` · streak ${streak}` : ""}.`
  ].filter(Boolean).join(" ");
}

// Tells the server what happened (time, wrong, hint, solution, solved); it keeps the count.
async function dailyEvent(event, { keepalive = false } = {}) {
  const daily = puzzle.daily;
  if (!daily || daily.done) return;
  if (event === "solved" || event === "solution") {
    daily.done = true;
    stopDailyTimer();
  }
  try {
    const day = await api("api/daily", { method: "POST", body: { date: daily.date, event, seconds: puzzle.elapsed }, keepalive });
    if (puzzle.daily === daily) renderDailyResults(day);
  } catch (error) {
    toast(error.message);
    // After midnight, a puzzle of the day never started is over: today's comes instead.
    if (error.status === 409 && puzzle.daily === daily && location.hash === "#/daily") await showDaily();
  }
}

function startDailyTimer() {
  stopDailyTimer();
  puzzle.timer = setInterval(() => {
    if (document.hidden) return;
    puzzle.elapsed += 1;
    $("puzzle-timer").textContent = clock(puzzle.elapsed);
    if (puzzle.elapsed % 15 === 0) dailyEvent("time");   // keep the saved time close
  }, 1000);
}

function stopDailyTimer() {
  clearInterval(puzzle.timer);
  puzzle.timer = null;
}

function leaveDaily() {
  if (!puzzle.daily) return;
  stopDailyTimer();
  if (puzzle.elapsed > 0) dailyEvent("time", { keepalive: true });
  puzzle.daily = null;
}

async function showDaily() {
  leaveDaily();
  show("puzzle");
  puzzle.board?.redrawAll();   // measured while its view was hidden
  const [day] = await Promise.all([api("api/daily"), state.categories.length ? null : loadCategories()]);
  const data = day.puzzle;
  const done = Boolean(day.progress) && day.progress.status !== "playing";
  Object.assign(puzzle, {
    data,
    trainer: new Trainer(Chess, data),
    recorded: true,   // not one of the catalogue's tries
    failed: false,
    lastMove: undefined,
    orientation: data.fen.split(" ")[1] === "w" ? "white" : "black",
    daily: { date: day.date, done },
    elapsed: day.progress?.elapsedSeconds ?? 0,
    hintAt: -1
  });
  const label = state.categories.find((c) => c.id === data.category)?.label ?? data.category;
  $("puzzle-title").textContent = `Puzzle of the day · ${day.weekday}`;
  $("puzzle-back").href = "#/puzzles";
  $("puzzle-back").textContent = "← Puzzles";
  $("puzzle-prompt").textContent = data.prompt;
  $("puzzle-status").textContent = `${day.rating.label} · ${label}`;
  $("puzzle-line").textContent = `Solution: ${data.line}`;
  $("puzzle-line").hidden = !done;
  $("puzzle-timer").textContent = clock(puzzle.elapsed);
  $("puzzle-timer").hidden = false;
  for (const name of ["retry", "next"]) $(name).hidden = true;
  renderDailyResults(day);
  if (done) {
    const solved = day.progress.status === "solved";
    feedback(solved ? `Solved in ${clock(puzzle.elapsed)}. A new puzzle comes at midnight.` : "Solution shown. A new puzzle comes at midnight.", solved ? "good" : "");
    return refreshPuzzleBoard(false);
  }
  feedback(`${sideToMove(data.fen)} to move.`);
  refreshPuzzleBoard();
  startDailyTimer();
}

async function nextPuzzle() {
  const { id } = await api(`api/puzzles/next?category=${puzzle.data.category}&after=${puzzle.data.id}`);
  if (id === null) {
    toast("Every puzzle in this category is solved.");
    location.hash = `#/puzzles/${puzzle.data.category}`;
  } else {
    location.hash = `#/puzzle/${id}`;
  }
}

// ---------------------------------------------------------------- games

const play = { board: null, game: null, chess: null, orientation: "white" };

function gameBoard() {
  if (!play.board) {
    play.board = makeBoard($("game-board"), (from, to) => {
      gamePlayed(from, to).catch((error) => {
        toast(error.message);
        renderGame();
      });
    });
  }
  return play.board;
}

function opponentOf(game) {
  return game.you === "w" ? game.black.name : game.white.name;
}

function gameSummary(game) {
  if (game.status === "finished") {
    const winner = game.result === "1-0" ? "w" : game.result === "0-1" ? "b" : null;
    const outcome = !winner ? "Draw"
      : game.you === "both" ? `${winner === "w" ? "White" : "Black"} won`
        : winner === game.you ? "You won" : "You lost";
    return `${outcome} · ${game.termination}`;
  }
  if (game.mode === "local") return `${game.turn === "w" ? "White" : "Black"} to move`;
  return game.turn === game.you ? "Your move" : `Waiting for ${opponentOf(game)}`;
}

function updateTurnBadge() {
  const waiting = [...state.games.values()].filter((g) => g.status === "active" && g.mode === "online" && g.turn === g.you).length;
  $("your-turn").hidden = waiting === 0;
  $("your-turn").textContent = String(waiting);
}

async function showPlay() {
  show("play");
  const [{ games }, { players }] = await Promise.all([api("api/games"), api("api/players")]);
  state.games = new Map(games.map((g) => [g.id, g]));
  updateTurnBadge();
  $("opponent").replaceChildren(...players.map((p) => el("option", { text: p, attrs: { value: p } })));
  const online = $("new-game").querySelector('input[value="online"]');
  online.disabled = players.length === 0;
  online.parentElement.title = players.length ? "" : "Create a second account to play online.";
  renderGameList();
}

function renderGameList() {
  const games = [...state.games.values()].sort((a, b) =>
    (a.status === b.status ? b.updatedAt.localeCompare(a.updatedAt) : a.status === "active" ? -1 : 1));
  $("games").replaceChildren(...(games.length ? games.map((g) => el("li", {}, [
    el("a", { className: `card game-row ${g.status === "active" && g.turn === g.you ? "attention" : ""}`, attrs: { href: `#/game/${g.id}` } }, [
      el("strong", { text: g.mode === "local" ? "Same device" : `vs ${opponentOf(g)}` }),
      el("span", { className: "muted", text: ` · ${g.san.length ? `${Math.ceil(g.san.length / 2)} moves` : "not started"} · ` }),
      el("span", { text: gameSummary(g) })
    ])
  ])) : [el("li", { className: "muted", text: "No games yet." })]));
}

async function showGame(id) {
  show("game");
  play.board?.redrawAll();
  const { game } = await api(`api/games/${id}`);
  play.game = game;
  play.orientation = game.you === "b" ? "black" : "white";
  if (game.mode === "local" && $("auto-flip").checked) play.orientation = colorName(game.turn);
  renderGame();
}

function renderGame() {
  const game = play.game;
  if (!game) return;
  const chess = new Chess(game.initialFen);
  for (const move of game.moves) chess.move({ from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] });
  play.chess = chess;
  const yours = game.status === "active" && (game.you === "both" || game.you === game.turn);
  setBoard(gameBoard(), chess, {
    orientation: play.orientation,
    movable: yours,
    lastMove: game.lastMove ? [game.lastMove.slice(0, 2), game.lastMove.slice(2, 4)] : undefined
  });
  const names = { white: `♔ ${game.white.name}`, black: `♚ ${game.black.name}` };
  const local = game.mode === "local";
  $("top-player").textContent = local ? (play.orientation === "white" ? "Black" : "White") : names[play.orientation === "white" ? "black" : "white"];
  $("bottom-player").textContent = local ? (play.orientation === "white" ? "White" : "Black") : names[play.orientation];

  let status = gameSummary(game);
  if (game.status === "active" && game.check) status += " · check";
  if (game.drawOffer && game.status === "active" && !local) {
    status += game.drawOffer === game.you ? " · draw offered" : ` · ${opponentOf(game)} offers a draw`;
  }
  $("game-status").textContent = status;
  const moves = [];
  for (let i = 0; i < game.san.length; i += 2) {
    moves.push(el("li", {}, [el("span", { text: game.san[i] }), el("span", { text: game.san[i + 1] ?? "" })]));
  }
  $("moves").replaceChildren(...moves);
  $("moves").scrollTop = $("moves").scrollHeight;

  const active = game.status === "active";
  const offered = game.drawOffer && game.drawOffer !== game.you;
  $("draw").hidden = !active;
  $("draw").textContent = local ? "Agree a draw" : offered ? "Accept draw" : "Offer draw";
  $("draw").disabled = !local && game.drawOffer === game.you;
  $("decline").hidden = !(active && !local && offered);
  $("resign").hidden = !active;
  $("resign").textContent = local ? `${game.turn === "w" ? "White" : "Black"} resigns` : "Resign";
  $("undo").hidden = !(local && game.moves.length > 0);
  $("delete-game").hidden = !local;
  $("auto-flip-label").hidden = !local;
}

async function gamePlayed(from, to) {
  const promotion = needsPromotion(play.chess, from, to) ? await choosePromotion() : "";
  const { game } = await api(`api/games/${play.game.id}/move`, {
    method: "POST", body: { move: from + to + promotion, ply: play.game.moves.length }
  });
  gameUpdated(game);
}

function gameUpdated(game) {
  const known = state.games.get(game.id);
  state.games.set(game.id, game);
  updateTurnBadge();
  if (!known && game.mode === "online" && game.white.id !== state.user.id && game.you === "b") {
    toast(`${game.white.name} started a game with you.`);
  } else if (!known && game.mode === "online" && game.black.id !== state.user.id && game.you === "w") {
    toast(`${game.black.name} started a game with you. Your move.`);
  }
  if (!$("view-game").hidden && play.game?.id === game.id) {
    const moved = game.moves.length !== play.game.moves.length;
    play.game = game;
    if (moved && game.mode === "local" && $("auto-flip").checked) play.orientation = colorName(game.turn);
    renderGame();
  }
  if (!$("view-play").hidden) renderGameList();
}

async function gameAction(action, body = {}) {
  const { game } = await api(`api/games/${play.game.id}/${action}`, { method: "POST", body });
  gameUpdated(game);
}

function connectEvents() {
  state.events?.close();
  const events = new EventSource("api/events");
  events.addEventListener("game", (event) => gameUpdated(JSON.parse(event.data)));
  state.events = events;
}

// ---------------------------------------------------------------- settings

function showSettings() {
  show("settings");
  // One radio button per choice; picture: the swatch's look (styles.css), set by its data attribute.
  const choices = (list, current, key, picture, attribute) => list.map(([id, label]) => {
    const button = el("button", {
      className: "theme",
      attrs: { type: "button", role: "radio", "aria-checked": String(current === id), [attribute]: id }
    }, [el("span", { className: picture, attrs: { "aria-hidden": "true", [attribute]: id } }), el("span", { text: label })]);
    button.addEventListener("click", async () => {
      const { user } = await api("api/me/settings", { method: "PUT", body: { [key]: id } });
      state.user = user;
      applyTheme();
      showSettings();
    });
    return button;
  });
  $("themes").replaceChildren(...choices(THEMES, state.user.boardTheme, "boardTheme", "swatch", "data-board"));
  $("piece-sets").replaceChildren(
    ...choices(PIECE_SETS, state.user.pieceSet ?? "cburnett", "pieceSet", "swatch piece-preview", "data-pieces"));
}

// ---------------------------------------------------------------- shell

function signedOut() {
  state.user = null;
  state.events?.close();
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
  if (!document.querySelector("#user-tools .button")) rulesButton("chess");
  connectEvents();
  api("api/games").then(({ games }) => {
    state.games = new Map(games.map((g) => [g.id, g]));
    updateTurnBadge();
  }).catch(() => {});
}

async function route() {
  if (!state.user) return show("login");
  const [, section, id] = location.hash.replace(/^#/, "").split("/");
  try {
    if (section === "daily") await showDaily();
    else if (section === "puzzles" && id) await showCategory(id);
    else if (section === "puzzle" && /^\d+$/.test(id ?? "")) await showPuzzle(Number(id));
    else if (section === "play") await showPlay();
    else if (section === "game" && id) await showGame(id);
    else if (section === "settings") showSettings();
    else await showCategories();
  } catch (error) {
    toast(error.message);
  }
}

function wire() {
  $("filters").addEventListener("click", (event) => {
    const status = event.target.closest("button")?.dataset.status;
    if (status) showCategory(state.list.category, status).catch((error) => toast(error.message));
  });
  $("prev-page").addEventListener("click", () => {
    state.list.offset = Math.max(0, state.list.offset - PAGE);
    showCategory(state.list.category).catch((error) => toast(error.message));
  });
  $("next-page").addEventListener("click", () => {
    state.list.offset += PAGE;
    showCategory(state.list.category).catch((error) => toast(error.message));
  });
  $("continue").addEventListener("click", async () => {
    const { id } = await api(`api/puzzles/next?category=${state.list.category}&after=0`);
    if (id === null) toast("Every puzzle in this category is solved.");
    else location.hash = `#/puzzle/${id}`;
  });
  $("reset-progress").addEventListener("click", async () => {
    const label = state.categories.find((c) => c.id === state.list.category)?.label;
    if (!confirm(`Forget your solved and failed puzzles in "${label}"?`)) return;
    await api("api/progress/reset", { method: "POST", body: { category: state.list.category } });
    state.categories = [];
    showCategory(state.list.category).catch((error) => toast(error.message));
  });

  $("hint").addEventListener("click", puzzleHint);
  $("solution").addEventListener("click", () => puzzleSolution().catch((error) => toast(error.message)));
  $("retry").addEventListener("click", () => showPuzzle(puzzle.data.id).catch((error) => toast(error.message)));
  $("next").addEventListener("click", () => nextPuzzle().catch((error) => toast(error.message)));
  $("puzzle-flip").addEventListener("click", () => {
    puzzle.orientation = puzzle.orientation === "white" ? "black" : "white";
    puzzleBoard().set({ orientation: puzzle.orientation });
  });

  $("new-game").addEventListener("submit", async (event) => {
    event.preventDefault();
    $("new-game-error").hidden = true;
    const form = new FormData(event.target);
    try {
      const body = form.get("mode") === "online"
        ? { mode: "online", opponent: form.get("opponent"), color: form.get("color") }
        : { mode: "local" };
      const { game } = await api("api/games", { method: "POST", body });
      state.games.set(game.id, game);
      location.hash = `#/game/${game.id}`;
    } catch (error) {
      $("new-game-error").textContent = error.message;
      $("new-game-error").hidden = false;
    }
  });
  const guard = (fn) => () => fn().catch((error) => toast(error.message));
  $("draw").addEventListener("click", guard(async () => {
    const offered = play.game.drawOffer && play.game.drawOffer !== play.game.you;
    await gameAction("draw", { action: offered ? "accept" : "offer" });
  }));
  $("decline").addEventListener("click", guard(() => gameAction("draw", { action: "decline" })));
  $("undo").addEventListener("click", guard(() => gameAction("undo")));
  $("resign").addEventListener("click", guard(async () => {
    if (confirm("Resign this game?")) await gameAction("resign", { color: play.game.turn });
  }));
  $("delete-game").addEventListener("click", guard(async () => {
    if (!confirm("Delete this game?")) return;
    await api(`api/games/${play.game.id}`, { method: "DELETE" });
    state.games.delete(play.game.id);
    location.hash = "#/play";
  }));
  $("game-flip").addEventListener("click", () => {
    play.orientation = play.orientation === "white" ? "black" : "white";
    renderGame();
  });
  window.addEventListener("hashchange", route);
  // Keep the daily clock saved when the page goes to the background or closes.
  const saveTime = () => { if (puzzle.daily && puzzle.elapsed > 0) dailyEvent("time", { keepalive: true }); };
  document.addEventListener("visibilitychange", () => { if (document.hidden) saveTime(); });
  window.addEventListener("pagehide", saveTime);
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
