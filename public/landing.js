import { $, ApiError, api, applyTheme, el, toast } from "/common.js";
import { showRules } from "/rules.js";

const GAMES = [
  { id: "chess", title: "Chess", icon: "♞",
    text: "5,000 Lichess puzzles, and games between accounts or on one device.",
    stat: (s) => `${s.puzzlesSolved} puzzles solved${s.activeGames ? ` · ${s.activeGames} game${s.activeGames > 1 ? "s" : ""} going` : ""}` },
  { id: "sudoku", title: "Sudoku", icon: "9",
    text: "1,800 puzzles in six ranks, every board saved as you play.",
    stat: (s) => `${s.solved} solved${s.inProgress ? ` · ${s.inProgress} in progress` : ""}` },
  { id: "tiles", title: "Word tiles", icon: "W", langs: true,
    text: "Build words on a 15×15 board against the computer, from easy to merciless." },
  { id: "crossword", title: "Crossword", icon: "✚", langs: true,
    text: "A fresh criss-cross grid every time, with clues, by theme." },
  { id: "wordsearch", title: "Word search", icon: "⌕", langs: true,
    text: "Find the hidden words, across, down, diagonal and backwards." },
  { id: "hangman", title: "Hangman", icon: "?", langs: true,
    text: "Guess the word before the drawing is done. A clue if you need it." },
  { id: "tictactoe", title: "Tic-tac-toe", icon: "✕",
    text: "Against the computer at three levels, or two players on one device." },
  { id: "numbers", title: "Number target", icon: "#",
    text: "Six numbers, one three-digit target, + − × ÷. The solver shows the best answer." },
  { id: "darts", title: "Darts 501", icon: "◎",
    text: "501 double out against the computer, or as the scorer for your real board." }
];
const THEMES = [["light", "Light"], ["dark", "Night"], ["paper", "Paper"], ["mint", "Mint"]];

function playStat(s) {
  if (!s.played && !s.playing) return "Not played yet";
  return `${s.won} won of ${s.played}${s.playing ? " · one in progress" : ""}`;
}

function render(user, summary) {
  applyTheme(user);
  $("#user-name").textContent = user.username;
  $("#user-tools").hidden = false;
  $("#view-login").hidden = true;
  $("#view-games").hidden = false;
  $("#games").replaceChildren(...GAMES.map((game) => el("div", { class: "card game-card" },
    el("span", { class: `icon icon-${game.id}`, "aria-hidden": "true", text: game.icon }),
    el("h2", {}, el("a", { href: `/${game.id}/`, text: game.title })),
    el("p", { class: "muted small", text: game.text }),
    el("p", { class: "small" },
      (game.stat ?? playStat)(summary[game.id]),
      game.langs ? el("span", { class: "langs", text: " · EN FR ES" }) : null),
    el("div", { class: "actions" },
      el("a", { class: "button primary", href: `/${game.id}/`, text: "Play" }),
      el("button", { class: "button", type: "button", text: "Rules", onclick: () => showRules(game.id) })))));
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
    $("#view-login").hidden = false;
    $("#view-games").hidden = true;
    $("#user-tools").hidden = true;
    $("#username").focus();
  }
}

$("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const error = $("#login-error");
  error.hidden = true;
  try {
    await api("api/login", { method: "POST", body: { username: $("#username").value, password: $("#password").value } });
    $("#password").value = "";
    // Back to the game that sent us here (only a game path of this site).
    const next = new URLSearchParams(location.search).get("next");
    if (next && /^\/[a-z]+\/$/.test(next)) location.href = next;
    else {
      await show();
      rulesFromHash();
    }
  } catch (failure) {
    error.textContent = failure.message;
    error.hidden = false;
  }
});

$("#logout").addEventListener("click", async () => {
  await api("api/logout", { method: "POST", body: {} }).catch(() => {});
  await show();
});

// /#rules-<game> opens that game's rules (linked from the chess and sudoku pages).
function rulesFromHash() {
  const id = location.hash.match(/^#rules-([a-z]+)$/)?.[1];
  if (id) showRules(id);
}
window.addEventListener("hashchange", rulesFromHash);

show().then(rulesFromHash);
