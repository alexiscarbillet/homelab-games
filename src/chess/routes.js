// Chess under /chess/: puzzles from the catalogue, a puzzle of the day (dailypuzzle.js), games
// between accounts (live over Server-Sent Events) or on one device. `url.pathname` arrives
// without the /chess prefix.
//   GET  /api/daily   today's puzzle, how you and the others did, your stats
//   POST /api/daily   {date, event, seconds}: event time (the clock only), wrong (a wrong move),
//                     hint, solution (shown: failed) or solved. The page checks the moves.
import { resolve } from "node:path";
import { HttpError, gauges, readJson, routeId, sendJson } from "../http.js";
import { count, dailyPicker, dailyStore, weekday } from "../dailypuzzle.js";
import {
  categorySummary, getPuzzle, listPuzzles, loadCatalogue, nextPuzzle, recordAttempt, resetProgress
} from "./puzzles.js";
import {
  createGame, deleteGame, draw, gameView, listGames, playMove, resign, undo, viewFor
} from "./games.js";
import { createHub } from "../hub.js";
import { PIECE_SETS } from "../database.js";

const JS = "text/javascript; charset=utf-8";
const CSS = "text/css; charset=utf-8";
const PUZZLE_ID = /^\/api\/puzzles\/(\d{1,5})$/;
const GAME = /^\/api\/games\/([0-9a-f-]{36})(?:\/(move|resign|draw|undo))?$/;
// The Lichess rating band of each weekday's puzzle, Sunday first (Date.getDay()): Monday's is
// the easiest, each day harder, Sunday's the hardest. 546 to 583 puzzles in each.
export const DAILY_RATINGS = [[1900, 2100], [0, 900], [900, 1100], [1100, 1300], [1300, 1500], [1500, 1700], [1700, 1900]];
const DAILY_EVENTS = new Set(["time", "wrong", "hint", "solution", "solved"]);

export function chess(context) {
  const { database, clock, root } = context;
  const catalogue = loadCatalogue();
  const hub = createHub();
  const counters = { moves: 0, attempts: { solved: 0, failed: 0 } };
  const file = (path) => resolve(root, path);
  const publish = (row) => {
    for (const id of new Set([row.white_id, row.black_id])) hub.send(id, "game", viewFor(row, id));
    return row;
  };
  const bands = new Map(DAILY_RATINGS.map(([min, max]) => [`${min}-${max}`,
    catalogue.puzzles.filter((p) => p.rating >= min && p.rating < max)]));
  const pick = dailyPicker(bands, DAILY_RATINGS.map(([min, max]) => `${min}-${max}`), 20261217);
  const store = dailyStore(context, "chess");
  const ratingOf = (date) => {
    const [min, max] = pick(date).key.split("-").map(Number);
    return { min, max, label: min === 0 ? `Rated under ${max}` : `Rated ${min}–${max}` };
  };

  function dailyView(user, date) {
    const row = store.find(user.id, date);
    const done = Boolean(row) && row.status !== "playing";
    return {
      date,
      weekday: weekday(date),
      rating: ratingOf(date),
      puzzle: catalogue.byId.get(row?.puzzle_id ?? pick(date).puzzle.id),
      progress: row ? { status: row.status, elapsedSeconds: row.elapsed_seconds, mistakes: row.mistakes, hints: row.hints } : null,
      others: store.others(user.id, date, done),
      stats: store.stats(user.id)
    };
  }

  // The page plays the puzzle and says what happened; the server keeps the count.
  function dailyEvent(user, { date, event, seconds }) {
    if (!DAILY_EVENTS.has(event)) throw new HttpError(400, "event must be time, wrong, hint, solution or solved.");
    const row = store.writable(user.id, date);
    if (row && row.status !== "playing") return dailyView(user, date);   // finished: nothing changes
    const status = event === "solved" ? "solved" : event === "solution" ? "failed" : "playing";
    store.save(user.id, date, row?.puzzle_id ?? pick(date).puzzle.id, {
      status,
      elapsed: Math.max(count(seconds, "seconds"), row?.elapsed_seconds ?? 0),
      mistakes: (row?.mistakes ?? 0) + (event === "wrong" ? 1 : 0),
      hints: (row?.hints ?? 0) + (event === "hint" ? 1 : 0)
    });
    return dailyView(user, date);
  }

  return {
    id: "chess",
    static: new Map([
      ["/", [file("public/chess/index.html"), "text/html; charset=utf-8"]],
      ["/app.js", [file("public/chess/app.js"), JS]],
      ["/trainer.js", [file("public/chess/trainer.js"), JS]],
      ["/styles.css", [file("public/chess/styles.css"), CSS]],
      // chess.js (rules, BSD-2-Clause) and chessground (board, GPL-3.0; lichess.org's board).
      ["/vendor/chess.js", [file("node_modules/chess.js/dist/esm/chess.js"), JS]],
      ["/vendor/chessground.js", [file("node_modules/chessground/dist/chessground.min.js"), JS]],
      ["/vendor/chessground.base.css", [file("node_modules/chessground/assets/chessground.base.css"), CSS]],
      ["/vendor/chessground.cburnett.css", [file("node_modules/chessground/assets/chessground.cburnett.css"), CSS]],
      // The other piece sets (tools/build-pieces.mjs; licences in the README).
      ["/pieces/previews.css", [file("public/chess/pieces/previews.css"), CSS]],
      ...PIECE_SETS.slice(1).map((set) => [`/pieces/${set}.css`, [file(`public/chess/pieces/${set}.css`), CSS]])
    ]),

    metrics() {
      const one = (sql) => database.prepare(sql).get().n;
      const games = database.prepare("SELECT mode, status, COUNT(*) AS n FROM chess_games GROUP BY mode, status").all();
      return [
        ...gauges("chess", [
          ["puzzles", "Puzzles in the catalogue.", catalogue.puzzles.length],
          ["puzzles_solved", "Puzzles solved at least once, summed over users.",
            one("SELECT COUNT(*) AS n FROM chess_puzzle_progress WHERE solves > 0")],
          ["games", "Games by mode and status.", games.map((g) => [{ mode: g.mode, status: g.status }, g.n])],
          ["event_streams", "Open live-update connections (Server-Sent Events).", hub.count()]
        ]),
        ...gauges("chess", [
          ["moves_total", "Game moves played since the process started.", counters.moves],
          ["puzzle_attempts_total", "Puzzle attempts recorded since the process started.",
            Object.entries(counters.attempts).map(([result, n]) => [{ result }, n])]
        ], "counter")
      ];
    },

    summary(userId) {
      const solved = database.prepare("SELECT COUNT(*) AS n FROM chess_puzzle_progress WHERE user_id = ? AND solves > 0").get(userId).n;
      const active = database.prepare(`
        SELECT COUNT(*) AS n FROM chess_games WHERE (white_id = ? OR black_id = ?) AND status = 'active'
      `).get(userId, userId).n;
      const today = store.today();
      return {
        puzzlesSolved: solved,
        activeGames: active,
        daily: { ...store.summary(userId), level: ratingOf(today).label, weekday: weekday(today) }
      };
    },

    async api(request, response, url, user) {
      const { pathname, searchParams } = url;
      const method = request.method;

      if (method === "GET" && pathname === "/api/players") {
        const players = database.prepare("SELECT username FROM users WHERE id != ? ORDER BY username").all(user.id);
        return sendJson(response, 200, { players: players.map((p) => p.username) });
      }
      if (method === "GET" && pathname === "/api/events") {
        return hub.subscribe(request, response, user.id);
      }

      // Puzzles
      if (method === "GET" && pathname === "/api/daily") {
        return sendJson(response, 200, dailyView(user, store.today()));
      }
      if (method === "POST" && pathname === "/api/daily") {
        return sendJson(response, 200, dailyEvent(user, await readJson(request)));
      }
      if (method === "GET" && pathname === "/api/categories") {
        return sendJson(response, 200, { source: catalogue.source, categories: categorySummary(database, catalogue, user.id) });
      }
      if (method === "GET" && pathname === "/api/puzzles") {
        return sendJson(response, 200, listPuzzles(database, catalogue, user.id, searchParams));
      }
      if (method === "GET" && pathname === "/api/puzzles/next") {
        return sendJson(response, 200, nextPuzzle(database, catalogue, user.id, searchParams));
      }
      if (method === "POST" && pathname === "/api/progress/reset") {
        const payload = await readJson(request);
        return sendJson(response, 200, { reset: resetProgress(database, catalogue, user.id, payload.category) });
      }
      const puzzleId = routeId(pathname, PUZZLE_ID);
      if (puzzleId && method === "GET") {
        return sendJson(response, 200, getPuzzle(database, catalogue, user.id, Number(puzzleId)));
      }
      if (puzzleId && method === "POST") {
        const payload = await readJson(request);
        const progress = recordAttempt(database, catalogue, user.id, Number(puzzleId), payload, clock);
        counters.attempts[payload.solved ? "solved" : "failed"] += 1;
        return sendJson(response, 200, { progress });
      }

      // Games
      if (method === "GET" && pathname === "/api/games") {
        return sendJson(response, 200, { games: listGames(database, user.id) });
      }
      if (method === "POST" && pathname === "/api/games") {
        const row = publish(createGame(database, user, await readJson(request), clock));
        return sendJson(response, 201, { game: viewFor(row, user.id) });
      }
      const match = pathname.match(GAME);
      if (match) {
        const [, id, action] = match;
        if (!action && method === "GET") return sendJson(response, 200, { game: gameView(database, user.id, id) });
        if (!action && method === "DELETE") {
          deleteGame(database, user, id);
          return sendJson(response, 200, { deleted: true });
        }
        if (action && method === "POST") {
          const payload = await readJson(request);
          let row;
          if (action === "move") {
            row = playMove(database, user, id, payload, clock);
            counters.moves += 1;
          } else if (action === "resign") row = resign(database, user, id, payload, clock);
          else if (action === "draw") row = draw(database, user, id, payload, clock);
          else row = undo(database, user, id, clock);
          publish(row);
          return sendJson(response, 200, { game: viewFor(row, user.id) });
        }
      }
      return null;
    },

    // Event streams never end on their own: end them so server.close() can finish.
    close() {
      hub.close();
    }
  };
}
