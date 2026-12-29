// homelab-games: one server, one account database, every game under its own path.
//   /                      landing page: sign in, pick a game
//   /<game>/               the game's page; its API under /<game>/api/
//   /api/me                shared (also answered under every /<game>/api/, so each game's page
//                          works with relative URLs)
//   /healthz, /metrics     (/metrics moves to METRICS_PORT when that is set)
// The person is the name on their lab certificate (identity.js, homelab-docs app-identity.md):
// everyone has the same rights, the name only says whose progress and settings these are. An
// account starts on the person's first visit.
import { createServer } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BOARD_THEMES, PIECE_SETS, THEMES, createDatabase, defaultDatabasePath, ensureUser } from "./database.js";
import { authzMetrics, identityFromRequest, recordDenied } from "./identity.js";
import { HttpError, dbMetrics, gauges, logError, readJson, sendJson, sendMetrics, staticFiles } from "./http.js";
import { chess } from "./chess/routes.js";
import { sudoku } from "./sudoku/routes.js";
import { playGame, playMetrics } from "./plays.js";
import { wordsearch } from "./play/wordsearch.js";
import { crossword } from "./play/crossword.js";
import { hangman } from "./play/hangman.js";
import { flashcards, matching, vocabquiz } from "./play/vocab.js";
import { tictactoe } from "./play/tictactoe.js";
import { tiles } from "./tiles/game.js";
import { numbers } from "./play/numbers.js";
import { fourinarow } from "./play/fourinarow.js";
import { checkers } from "./play/checkers.js";
import { reversi } from "./play/reversi.js";
import { seabattle } from "./play/seabattle.js";
import { minesweeper } from "./play/minesweeper.js";
import { merge } from "./play/merge.js";
import { nonogram } from "./play/nonogram.js";
import { solitaire } from "./play/solitaire.js";
import { crazyeights } from "./play/crazyeights.js";
import { rami } from "./play/rami.js";
import { quickeye } from "./play/quickeye.js";
import { daily } from "./daily.js";
import { dailyMetrics } from "./dailypuzzle.js";
import { createHub } from "./hub.js";
import { loadedLanguages } from "./words/dictionary.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const JS = "text/javascript; charset=utf-8";
const LANDING = new Map([
  ["/", [resolve(ROOT, "public/index.html"), "text/html; charset=utf-8"]],
  ["/landing.js", [resolve(ROOT, "public/landing.js"), JS]],
  ["/common.js", [resolve(ROOT, "public/common.js"), JS]],
  ["/versus.js", [resolve(ROOT, "public/versus.js"), JS]],
  ["/rules.js", [resolve(ROOT, "public/rules.js"), JS]],
  ["/cards.js", [resolve(ROOT, "public/cards.js"), JS]],
  ["/symbols.js", [resolve(ROOT, "public/symbols.js"), JS]],
  ["/vocab.js", [resolve(ROOT, "public/vocab.js"), JS]],
  ["/common.css", [resolve(ROOT, "public/common.css"), "text/css; charset=utf-8"]],
  ["/favicon.svg", [resolve(ROOT, "public/favicon.svg"), "image/svg+xml"]],
  ["/icon-192.png", [resolve(ROOT, "public/icon-192.png"), "image/png"]],
  ["/icon-512.png", [resolve(ROOT, "public/icon-512.png"), "image/png"]],
  ["/icon-maskable.png", [resolve(ROOT, "public/icon-maskable.png"), "image/png"]],
  ["/apple-touch-icon.png", [resolve(ROOT, "public/apple-touch-icon.png"), "image/png"]],
  ["/manifest.webmanifest", [resolve(ROOT, "public/manifest.webmanifest"), "application/manifest+json; charset=utf-8"]]
]);
const GAME_PATH = /^\/([a-z]+)(\/.*)?$/;

export function createApp({
  dbPath = defaultDatabasePath(),
  clock = () => new Date(),
  env = process.env
} = {}) {
  const database = createDatabase(dbPath);
  const hub = createHub();   // live updates of every two-player game but chess
  const context = { database, clock, root: ROOT, hub };
  const plays = [
    wordsearch, crossword, hangman, tiles, tictactoe, numbers,
    fourinarow, checkers, reversi, seabattle, crazyeights, rami, quickeye, minesweeper, merge, nonogram, solitaire,
    matching, vocabquiz, flashcards
  ].map((engine) => playGame(engine, context));
  const games = new Map([chess(context), sudoku(context), daily(context), ...plays].map((g) => [g.id, g]));
  // With METRICS_PORT set, /metrics is served only there (createMetricsServer): the app port is
  // reachable through the ingress.
  const separateMetrics = Boolean(env.METRICS_PORT);
  const sendLanding = staticFiles(LANDING);
  const sendGameFile = new Map([...games].map(([id, game]) => [id, staticFiles(game.static)]));

  function requireUser(request, action) {
    const identity = identityFromRequest(request, env);
    if (!identity) {
      const path = new URL(request.url, "http://localhost").pathname;
      recordDenied({ reason: "unauthenticated", action, path });
      throw new HttpError(401, "Open this page with your personal lab certificate.");
    }
    return { ...ensureUser(database, identity.user, clock()), role: identity.role };
  }

  // One shape for every page: chess reads boardTheme and pieceSet, sudoku theme and showMistakes.
  // A set taken out of PIECE_SETS falls back to the default.
  const me = (user) => ({
    id: user.id, username: user.username, role: user.role, theme: user.theme_auto ? "auto" : user.theme,
    showMistakes: user.show_mistakes === 1, boardTheme: user.board_theme,
    pieceSet: PIECE_SETS.includes(user.piece_set) ? user.piece_set : PIECE_SETS[0]
  });

  function metrics() {
    const one = (sql) => database.prepare(sql).get().n;
    const users = one("SELECT COUNT(*) AS n FROM users");
    return [
      ...dbMetrics("games", database, dbPath),
      ...gauges("games", [
        ["users", "Accounts.", users],
        ["dictionaries_loaded", "Word-tile dictionaries in memory.", loadedLanguages().length],
        ["event_streams", "Open live-update connections of the two-player games but chess.", hub.count()]
      ]),
      // Kept from the chess and sudoku apps, so their dashboard panels keep working.
      ...gauges("chess", [["users", "Accounts.", users]]),
      ...gauges("sudoku", [["users", "Accounts.", users]]),
      ...[...games.values()].flatMap((g) => g.metrics()),
      ...playMetrics(database, plays),
      ...dailyMetrics(database),
      authzMetrics().trimEnd()
    ];
  }

  async function settings(request, response, user) {
    const payload = await readJson(request);
    // "auto" follows the device; the last chosen theme stays in the table.
    const auto = payload.theme === undefined ? user.theme_auto === 1 : payload.theme === "auto";
    const theme = payload.theme === undefined || auto ? user.theme : payload.theme;
    const show = payload.showMistakes ?? user.show_mistakes === 1;
    const board = payload.boardTheme ?? user.board_theme;
    const pieces = payload.pieceSet ?? user.piece_set;
    if (!THEMES.includes(theme)) throw new HttpError(400, "Unknown theme.");
    if (typeof show !== "boolean") throw new HttpError(400, "showMistakes must be true or false.");
    if (!BOARD_THEMES.includes(board)) throw new HttpError(400, "Unknown board theme.");
    if (payload.pieceSet !== undefined && !PIECE_SETS.includes(pieces)) throw new HttpError(400, "Unknown piece set.");
    database.prepare("UPDATE users SET theme = ?, theme_auto = ?, show_mistakes = ?, board_theme = ?, piece_set = ? WHERE id = ?")
      .run(theme, auto ? 1 : 0, show ? 1 : 0, board, pieces, user.id);
    return sendJson(response, 200, {
      user: me({ ...user, theme, theme_auto: auto ? 1 : 0, show_mistakes: show ? 1 : 0, board_theme: board, piece_set: pieces })
    });
  }

  // The API calls every page shares; `path` is the part after /api. Returns false if not one.
  async function shared(request, response, path) {
    const method = request.method;
    if (method === "GET" && path === "/me") {
      sendJson(response, 200, { user: me(requireUser(request, "me.read")) });
      return true;
    }
    if (method === "PUT" && path === "/me/settings") {
      await settings(request, response, requireUser(request, "settings.write"));
      return true;
    }
    return false;
  }

  function overview(response, user) {
    const summary = Object.fromEntries([...games].map(([id, game]) => [id, game.summary(user.id)]));
    sendJson(response, 200, { user: me(user), games: summary });
  }

  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://localhost");
      const { pathname } = url;
      if (request.method === "GET" && pathname === "/healthz") {
        database.prepare("SELECT 1").get();
        return sendJson(response, 200, { status: "ok" });
      }
      if (request.method === "GET" && pathname === "/metrics") {
        if (separateMetrics) return sendJson(response, 404, { error: "Not found." });
        return sendMetrics(response, metrics());
      }
      if (request.method === "GET" && sendLanding(response, pathname, request)) return;
      if (pathname.startsWith("/api/")) {
        if (await shared(request, response, pathname.slice(4))) return;
        if (request.method === "GET" && pathname === "/api/overview") return overview(response, requireUser(request, "overview.read"));
        return sendJson(response, 404, { error: "Not found." });
      }

      const match = pathname.match(GAME_PATH);
      const game = match && games.get(match[1]);
      if (!game) return sendJson(response, 404, { error: "Not found." });
      const rest = match[2] ?? "";
      if (rest === "") {
        response.writeHead(308, { Location: `/${game.id}/${url.search}` });
        return response.end();
      }
      if (request.method === "GET" && sendGameFile.get(game.id)(response, rest, request)) return;
      if (!rest.startsWith("/api/")) return sendJson(response, 404, { error: "Not found." });
      if (await shared(request, response, rest.slice(4))) return;
      const user = requireUser(request, `${game.id}.api`);
      const local = new URL(`${rest}${url.search}`, "http://localhost");
      const handled = await game.api(request, response, local, user);
      if (handled === null) sendJson(response, 404, { error: "Not found." });
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      if (status >= 500) logError("request_failed", error, request);
      if (response.headersSent) return response.end();
      sendJson(response, status, { error: status === 500 ? "Internal server error." : error.message });
    }
  });

  // Event streams never end on their own: end them first so server.close() can finish.
  const close = server.close.bind(server);
  server.close = (callback) => {
    for (const game of games.values()) game.close?.();
    hub.close();
    return close(callback);
  };
  server.on("close", () => database.close());
  server.metrics = metrics;
  return server;
}

// /metrics alone, on METRICS_PORT: only vmagent and the host may reach it (homelab-app chart).
export function createMetricsServer(app) {
  return createServer((request, response) => {
    try {
      const { pathname } = new URL(request.url, "http://localhost");
      if (request.method === "GET" && pathname === "/metrics") return sendMetrics(response, app.metrics());
      sendJson(response, 404, { error: "Not found." });
    } catch (error) {
      logError("metrics_failed", error, request);
      if (!response.headersSent) sendJson(response, 500, { error: "Internal server error." });
    }
  });
}
