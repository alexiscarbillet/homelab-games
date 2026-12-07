// Sudoku under /sudoku/: 1,800 puzzles in six ranks, every board saved as you play.
import { resolve } from "node:path";
import { gauges, readJson, routeId, sendJson } from "../http.js";
import {
  getPuzzle, inProgress, listPuzzles, loadPuzzles, nextPuzzle, rankSummary, restart, saveProgress
} from "./puzzles.js";

const PUZZLE = /^\/api\/puzzles\/(\d{1,5})(?:\/(progress|restart))?$/;

export function sudoku({ database, clock, root }) {
  const set = loadPuzzles();
  const counters = { solves: 0 };
  const file = (path) => resolve(root, path);

  return {
    id: "sudoku",
    static: new Map([
      ["/", [file("public/sudoku/index.html"), "text/html; charset=utf-8"]],
      ["/app.js", [file("public/sudoku/app.js"), "text/javascript; charset=utf-8"]],
      ["/styles.css", [file("public/sudoku/styles.css"), "text/css; charset=utf-8"]]
    ]),

    metrics() {
      const one = (sql) => database.prepare(sql).get().n;
      return [
        ...gauges("sudoku", [
          ["puzzles", "Puzzles in the set.", set.puzzles.length],
          ["puzzles_solved", "Puzzles solved at least once, summed over users.",
            one("SELECT COUNT(*) AS n FROM sudoku_progress WHERE solves > 0")],
          ["puzzles_in_progress", "Boards saved half done, summed over users.",
            one("SELECT COUNT(*) AS n FROM sudoku_progress WHERE status = 'playing'")]
        ]),
        ...gauges("sudoku", [
          ["solves_total", "Puzzles solved since the process started.", counters.solves]
        ], "counter")
      ];
    },

    summary(userId) {
      const row = database.prepare(`
        SELECT SUM(solves > 0) AS solved, SUM(status = 'playing') AS playing FROM sudoku_progress WHERE user_id = ?
      `).get(userId);
      return { solved: row.solved ?? 0, inProgress: row.playing ?? 0 };
    },

    async api(request, response, url, user) {
      const { pathname, searchParams } = url;
      const method = request.method;
      if (method === "GET" && pathname === "/api/ranks") {
        return sendJson(response, 200, {
          ranks: rankSummary(database, set, user.id),
          inProgress: inProgress(database, set, user.id)
        });
      }
      if (method === "GET" && pathname === "/api/puzzles") {
        return sendJson(response, 200, listPuzzles(database, set, user.id, searchParams));
      }
      if (method === "GET" && pathname === "/api/puzzles/next") {
        return sendJson(response, 200, nextPuzzle(database, set, user.id, searchParams));
      }
      const match = pathname.match(PUZZLE);
      if (match) {
        const id = Number(routeId(pathname, PUZZLE));
        const action = match[2];
        if (!action && method === "GET") return sendJson(response, 200, getPuzzle(database, set, user.id, id));
        if (action === "progress" && method === "PUT") {
          const { progress, solvedNow } = saveProgress(database, set, user.id, id, await readJson(request), clock);
          if (solvedNow) counters.solves += 1;
          return sendJson(response, 200, { progress });
        }
        if (action === "restart" && method === "POST") {
          return sendJson(response, 200, { progress: restart(database, set, user.id, id, clock) });
        }
      }
      return null;
    }
  };
}
