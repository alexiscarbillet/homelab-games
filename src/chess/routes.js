// Chess under /chess/: puzzles from the catalogue, games between accounts (live over
// Server-Sent Events) or on one device. `url.pathname` arrives without the /chess prefix.
import { resolve } from "node:path";
import { gauges, readJson, routeId, sendJson } from "../http.js";
import {
  categorySummary, getPuzzle, listPuzzles, loadCatalogue, nextPuzzle, recordAttempt, resetProgress
} from "./puzzles.js";
import {
  createGame, createHub, deleteGame, draw, gameView, listGames, playMove, resign, undo, viewFor
} from "./games.js";

const JS = "text/javascript; charset=utf-8";
const CSS = "text/css; charset=utf-8";
const PUZZLE_ID = /^\/api\/puzzles\/(\d{1,5})$/;
const GAME = /^\/api\/games\/([0-9a-f-]{36})(?:\/(move|resign|draw|undo))?$/;

export function chess({ database, clock, root }) {
  const catalogue = loadCatalogue();
  const hub = createHub();
  const counters = { moves: 0, attempts: { solved: 0, failed: 0 } };
  const file = (path) => resolve(root, path);
  const publish = (row) => {
    hub.send(row);
    return row;
  };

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
      ["/vendor/chessground.cburnett.css", [file("node_modules/chessground/assets/chessground.cburnett.css"), CSS]]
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
      return { puzzlesSolved: solved, activeGames: active };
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
