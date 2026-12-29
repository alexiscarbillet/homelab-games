import { $, ApiError, api, applyTheme, el, formatTime, toast } from "/common.js";
import { showRules } from "/rules.js";

const daily = (s) => {
  const done = Object.entries(s.today).filter(([, status]) => status !== "playing").map(([lang]) => lang.toUpperCase());
  return done.length ? `Today done: ${done.join(", ")}` : "Today's word is waiting";
};
// The sudoku and chess puzzle of the day: their summary's `daily`.
const dailyPuzzle = ({ daily: d }) => {
  if (d.status === "solved") return `${d.level} · solved in ${formatTime(d.elapsedSeconds)}`;
  if (d.status === "failed") return `${d.level} · solution shown`;
  return `${d.level} · ${d.status === "playing" ? "in progress" : "waiting"}`;
};
// Every game once, with the categories it belongs to: a game shows in each of them.
const vocabStat = (s) => (s.bestScore === null ? "Not played yet" : `${s.played} played · best ${s.bestScore}`);
const GAMES = [
  { id: "dailyword", cats: ["today", "words"], title: "Word of the day", icon: "5", langs: true, stat: daily,
    text: "Five letters, six tries, the same word for everyone. A new one each day." },
  { id: "sudoku", href: "/sudoku/#/daily", cats: ["today", "logic"], title: "Sudoku of the day", icon: "9", stat: dailyPuzzle,
    text: "One grid a day, the same for everyone: easy on Monday, expert on Sunday." },
  { id: "chess", href: "/chess/#/daily", cats: ["today", "logic"], title: "Chess puzzle of the day", icon: "♞", stat: dailyPuzzle,
    text: "One position a day, the same for everyone, harder as the week goes on." },
  { id: "matching", cats: ["languages", "words"], title: "Matching words", icon: "⇄", vocab: true, stat: vocabStat,
    text: "Pair each word with its translation, in rounds, read aloud as you tap." },
  { id: "vocabquiz", cats: ["languages", "words"], title: "Vocabulary quiz", icon: "Aa", vocab: true, stat: vocabStat,
    text: "A word and four meanings to choose from. Ten questions." },
  { id: "flashcards", cats: ["languages", "words"], title: "Flashcards", icon: "▭", vocab: true, stat: vocabStat,
    text: "Think of the word, turn the card, keep the ones you knew." },
  { id: "chess", cats: ["together", "board", "logic"], title: "Chess", icon: "♞",
    text: "5,000 Lichess puzzles, and games between accounts or on one device.",
    stat: (s) => `${s.puzzlesSolved} puzzles solved${s.activeGames ? ` · ${s.activeGames} game${s.activeGames > 1 ? "s" : ""} going` : ""}` },
  { id: "checkers", cats: ["together", "board"], title: "Checkers", icon: "⛃",
    text: "Jump over the other side's pieces. Against someone, or the computer." },
  { id: "fourinarow", cats: ["together", "board"], title: "Four in a row", icon: "●",
    text: "Drop discs and line up four. Against someone, or the computer." },
  { id: "reversi", cats: ["together", "board"], title: "Reversi", icon: "◐",
    text: "Trap the other side's discs to turn them over. Against someone, or the computer." },
  { id: "seabattle", cats: ["together", "board"], title: "Sea battle", icon: "⚓",
    text: "Hide your ships and find theirs. Against someone, or the computer." },
  { id: "tiles", cats: ["together", "words", "board"], title: "Word tiles", icon: "W", langs: true,
    text: "Build words on a 15×15 board, against someone or the computer." },
  { id: "tictactoe", cats: ["together", "board"], title: "Tic-tac-toe", icon: "✕",
    text: "Against the computer at three levels, or two players on one device." },
  { id: "crazyeights", cats: ["together", "cards"], title: "Crazy 8", icon: "8",
    text: "Match the suit or the rank; an 8 changes the suit. Against someone, or the computer." },
  { id: "rami", cats: ["together", "cards"], title: "Rami", icon: "♣",
    text: "French rummy: sets and runs, jokers, 51 points to open. Against someone, or the computer." },
  { id: "quickeye", cats: ["together", "cards"], title: "Quick eye", icon: "◉",
    text: "Any two cards share one symbol: spot it first. A race against someone, or the clock." },
  { id: "crossword", cats: ["words"], title: "Crossword", icon: "✚", langs: true,
    text: "A fresh criss-cross grid every time, with clues, by theme." },
  { id: "wordsearch", cats: ["words"], title: "Word search", icon: "⌕", langs: true,
    text: "Find the hidden words, across, down, diagonal and backwards." },
  { id: "hangman", cats: ["words"], title: "Hangman", icon: "?", langs: true,
    text: "Guess the word before the drawing is done. A clue if you need it." },
  { id: "sudoku", cats: ["logic"], title: "Sudoku", icon: "9",
    text: "1,800 puzzles in six ranks, every board saved as you play.",
    stat: (s) => `${s.solved} solved${s.inProgress ? ` · ${s.inProgress} in progress` : ""}` },
  { id: "nonogram", cats: ["logic"], title: "Nonogram", icon: "▦",
    text: "Fill squares from the number clues until the picture appears." },
  { id: "minesweeper", cats: ["logic"], title: "Minesweeper", icon: "⚑",
    text: "Open every square but the mines, in three sizes." },
  { id: "merge", cats: ["logic"], title: "2048", icon: "2",
    text: "Slide equal tiles together, up to 2048 and beyond.",
    stat: (s) => (s.bestScore === null ? "Not played yet" : `Best score ${s.bestScore}`) },
  { id: "numbers", cats: ["logic"], title: "Number target", icon: "#",
    text: "Six numbers, one three-digit target, + − × ÷. The solver shows the best answer." },
  { id: "solitaire", cats: ["cards"], title: "Solitaire", icon: "♠",
    text: "The classic card game, turning one or three cards." }
];
const CATEGORIES = [
  ["today", "Today"], ["together", "Play together"], ["words", "Words"], ["languages", "Languages"],
  ["board", "Board games"], ["logic", "Numbers and logic"], ["cards", "Cards"]
];
const FILTER_KEY = "games-filter";
const THEMES = [["auto", "Like the device"], ["light", "Light"], ["dark", "Night"], ["paper", "Paper"], ["mint", "Mint"]];

function playStat(s) {
  if (!s.played && !s.playing) return "Not played yet";
  return `${s.won} won of ${s.played}${s.playing ? " · one in progress" : ""}`;
}

// game.href: a page of the game (the puzzles of the day); the stats and rules are the game's.
function card(game, stats) {
  const waiting = stats.matches?.yourTurn ?? 0;
  const href = game.href ?? `/${game.id}/`;
  return el("div", { class: "card game-card" },
    el("span", { class: `icon icon-${game.id}`, "aria-hidden": "true", text: `${game.icon}\uFE0E` }),
    el("h3", {}, el("a", { href, text: game.title })),
    el("p", { class: "muted small", text: game.text }),
    el("p", { class: "small" },
      waiting ? el("span", { class: "your-turn", text: `Your turn${waiting > 1 ? ` in ${waiting} games` : ""} · ` }) : null,
      (game.stat ?? playStat)(stats),
      game.langs ? el("span", { class: "langs", text: " · EN FR ES" }) : null,
      game.vocab ? el("span", { class: "langs", text: " · EN FR ES IT RU" }) : null),
    el("div", { class: "actions" },
      el("a", { class: "button primary", href, text: "Play" }),
      el("button", { class: "button", type: "button", text: "Rules", onclick: () => showRules(game.id) })));
}

// Without capitals, accents or dashes: "tic tac" finds Tic-tac-toe.
const plain = (text) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

// Every word typed must be in the game's name or in one of its categories' names.
function searchGames(query) {
  const words = plain(query).split(" ");
  return GAMES.filter((game) => {
    const names = plain([game.title, ...CATEGORIES.filter(([id]) => game.cats.includes(id)).map(([, label]) => label)].join(" "));
    return words.every((word) => names.includes(word));
  });
}

// A search looks in every category. The chips pick one category; "All" shows every category, a game in each of its own.
function renderGames(summary) {
  const saved = localStorage.getItem(FILTER_KEY);
  const query = $("#search").value;
  const searching = plain(query) !== "";
  const current = searching ? null : CATEGORIES.some(([id]) => id === saved) ? saved : "all";
  $("#search").oninput = () => renderGames(summary);
  const pick = (id) => {
    $("#search").value = "";
    localStorage.setItem(FILTER_KEY, id);
    renderGames(summary);
  };
  const chip = (id, label) => {
    const count = id === "all" ? GAMES.length : GAMES.filter((g) => g.cats.includes(id)).length;
    return el("button", {
      type: "button", role: "tab", "aria-selected": String(current === id), text: `${label} ${count}`,
      onclick: () => pick(id)
    });
  };
  $("#filters").replaceChildren(chip("all", "All"), ...CATEGORIES.map(([id, label]) => chip(id, label)));
  if (searching) {
    const found = searchGames(query);
    $("#games").replaceChildren(found.length ? el("div", { class: "games" }, found.map((game) => card(game, summary[game.id])))
      : el("p", { class: "muted", role: "status", text: `No game or category called "${query.trim()}".` }));
    return;
  }
  const shown = current === "all" ? CATEGORIES : CATEGORIES.filter(([id]) => id === current);
  $("#games").replaceChildren(...shown.flatMap(([id, title]) => [
    current === "all" ? el("h2", { class: "games-group", text: title }) : null,
    el("div", { class: "games" }, GAMES.filter((g) => g.cats.includes(id)).map((game) => card(game, summary[game.id])))
  ]).filter(Boolean));
}

function render(user, summary) {
  applyTheme(user);
  $("#user-name").textContent = user.username;
  $("#user-tools").hidden = false;
  $("#view-login").hidden = true;
  $("#view-games").hidden = false;
  renderGames(summary);
  $("#themes").replaceChildren(...THEMES.map(([id, label]) => el("button", {
    class: "button", type: "button", role: "radio", "aria-pressed": String(user.theme === id), "aria-checked": String(user.theme === id),
    text: label,
    onclick: async () => {
      try {
        const { user: next } = await api("api/me/settings", { method: "PUT", body: { theme: id } });
        render(next, summary);
      } catch (error) {
        toast(error.message);
      }
    }
  })));
}

async function show() {
  try {
    const { user, games } = await api("api/overview");
    render(user, games);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
    $("#login-error").textContent = error.message;
    $("#view-login").hidden = false;
    $("#view-games").hidden = true;
    $("#user-tools").hidden = true;
  }
}

// /#rules-<game> opens that game's rules (linked from the chess and sudoku pages).
function rulesFromHash() {
  const id = location.hash.match(/^#rules-([a-z]+)$/)?.[1];
  if (id) showRules(id);
}
window.addEventListener("hashchange", rulesFromHash);

// Someone may have played while the page was in the background.
document.addEventListener("visibilitychange", () => { if (!document.hidden) show().catch(() => {}); });

show().then(rulesFromHash);
