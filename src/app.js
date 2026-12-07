// homelab-games: one server, one account database, every game under its own path.
//   /                      landing page: sign in, pick a game
//   /<game>/               the game's page; its API under /<game>/api/
//   /api/login|logout|me   shared (also answered under every /<game>/api/, so each game's page
//                          works with relative URLs); one session cookie for all games
//   /healthz, /metrics
import { createServer } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BOARD_THEMES, THEMES, createDatabase, defaultDatabasePath } from "./database.js";
import { DUMMY_PASSWORD_HASH, normalizeUsername, verifyPassword } from "./passwords.js";
import {
  HttpError, dbMetrics, gauges, logError, loginLimiter, readJson, sendJson, sendMetrics, sessions, staticFiles
} from "./http.js";
import { chess } from "./chess/routes.js";
import { sudoku } from "./sudoku/routes.js";
import { playGame, playMetrics } from "./plays.js";
import { wordsearch } from "./play/wordsearch.js";
import { crossword } from "./play/crossword.js";
import { hangman } from "./play/hangman.js";
import { tictactoe } from "./play/tictactoe.js";
import { tiles } from "./tiles/game.js";
import { numbers } from "./play/numbers.js";
import { darts } from "./play/darts.js";
import { loadedLanguages } from "./words/dictionary.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const JS = "text/javascript; charset=utf-8";
const LANDING = new Map([
  ["/", [resolve(ROOT, "public/index.html"), "text/html; charset=utf-8"]],
  ["/landing.js", [resolve(ROOT, "public/landing.js"), JS]],
  ["/common.js", [resolve(ROOT, "public/common.js"), JS]],
  ["/rules.js", [resolve(ROOT, "public/rules.js"), JS]],
  ["/common.css", [resolve(ROOT, "public/common.css"), "text/css; charset=utf-8"]],
  ["/favicon.svg", [resolve(ROOT, "public/favicon.svg"), "image/svg+xml"]]
]);
const GAME_PATH = /^\/([a-z]+)(\/.*)?$/;

export function createApp({
  dbPath = defaultDatabasePath(),
  clock = () => new Date(),
  secureCookie = process.env.COOKIE_SECURE === "true" ||
    (process.env.COOKIE_SECURE !== "false" && process.env.NODE_ENV === "production")
} = {}) {
  const database = createDatabase(dbPath);
  const context = { database, clock, root: ROOT };
  const plays = [wordsearch, crossword, hangman, tiles, tictactoe, numbers, darts].map((engine) => playGame(engine, context));
  const games = new Map([chess(context), sudoku(context), ...plays].map((g) => [g.id, g]));
  const auth = sessions({
    database, cookieName: "games_session", secureCookie, clock, columns: ["theme", "show_mistakes", "board_theme"]
  });
  const limiter = loginLimiter(clock);
  const sendLanding = staticFiles(LANDING);
  const sendGameFile = new Map([...games].map(([id, game]) => [id, staticFiles(game.static)]));
  auth.purge();

  // One shape for every page: chess reads boardTheme, sudoku theme and showMistakes.
  const me = (user) => ({
    id: user.id, username: user.username, theme: user.theme,
    showMistakes: user.show_mistakes === 1, boardTheme: user.board_theme
  });

  function metrics() {
    const one = (sql) => database.prepare(sql).get().n;
    const users = one("SELECT COUNT(*) AS n FROM users");
    return [
      ...dbMetrics("games", database, dbPath),
      ...gauges("games", [
        ["users", "Accounts.", users],
        ["dictionaries_loaded", "Word-tile dictionaries in memory.", loadedLanguages().length]
      ]),
      // Kept from the chess and sudoku apps, so their dashboard panels keep working.
      ...gauges("chess", [["users", "Accounts.", users]]),
      ...gauges("sudoku", [["users", "Accounts.", users]]),
      ...[...games.values()].flatMap((g) => g.metrics()),
      ...playMetrics(database, plays)
    ];
  }

  async function login(request, response) {
    const key = request.socket.remoteAddress ?? "unknown";
    limiter.check(key);
    const payload = await readJson(request);
    const username = normalizeUsername(payload.username);
    const password = typeof payload.password === "string" && payload.password.length <= 256 ? payload.password : "";
    const user = username
      ? database.prepare("SELECT id, username, password_hash, theme, show_mistakes, board_theme FROM users WHERE username = ?").get(username)
      : null;
    const valid = await verifyPassword(password, user?.password_hash ?? DUMMY_PASSWORD_HASH);
    limiter.record(key, Boolean(user && valid));
    if (!user || !valid) throw new HttpError(401, "Username or password is incorrect.");
    return sendJson(response, 200, { user: me(user) }, { "Set-Cookie": auth.create(user.id) });
  }

  async function settings(request, response, user) {
    const payload = await readJson(request);
    const theme = payload.theme ?? user.theme;
    const show = payload.showMistakes ?? user.show_mistakes === 1;
    const board = payload.boardTheme ?? user.board_theme;
    if (!THEMES.includes(theme)) throw new HttpError(400, "Unknown theme.");
    if (typeof show !== "boolean") throw new HttpError(400, "showMistakes must be true or false.");
    if (!BOARD_THEMES.includes(board)) throw new HttpError(400, "Unknown board theme.");
    database.prepare("UPDATE users SET theme = ?, show_mistakes = ?, board_theme = ? WHERE id = ?")
      .run(theme, show ? 1 : 0, board, user.id);
    return sendJson(response, 200, {
      user: me({ ...user, theme, show_mistakes: show ? 1 : 0, board_theme: board })
    });
  }

  // The API calls every page shares; `path` is the part after /api. Returns false if not one.
  async function shared(request, response, path) {
    const method = request.method;
    if (method === "POST" && path === "/login") return await login(request, response) ?? true;
    if (method === "POST" && path === "/logout") {
      sendJson(response, 200, { loggedOut: true }, { "Set-Cookie": auth.destroy(request) });
      return true;
    }
    if (method === "GET" && path === "/me") {
      sendJson(response, 200, { user: me(auth.require(request)) });
      return true;
    }
    if (method === "PUT" && path === "/me/settings") {
      await settings(request, response, auth.require(request));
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
      if (request.method === "GET" && pathname === "/metrics") return sendMetrics(response, metrics());
      if (request.method === "GET" && sendLanding(response, pathname, request)) return;
      if (pathname.startsWith("/api/")) {
        if (await shared(request, response, pathname.slice(4))) return;
        if (request.method === "GET" && pathname === "/api/overview") return overview(response, auth.require(request));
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
      const user = auth.require(request);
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

  const maintenance = setInterval(() => {
    try {
      auth.purge();
      limiter.prune();
    } catch (error) {
      logError("maintenance_failed", error, { method: "TIMER", url: "/" });
    }
  }, 24 * 60 * 60 * 1000);
  maintenance.unref();
  // Chess event streams never end on their own: end them first so server.close() can finish.
  const close = server.close.bind(server);
  server.close = (callback) => {
    for (const game of games.values()) game.close?.();
    return close(callback);
  };
  server.on("close", () => {
    clearInterval(maintenance);
    database.close();
  });
  return server;
}
