// Sudoku under /sudoku/: 1,800 puzzles in six ranks, every board saved as you play, and a puzzle
// of the day (dailypuzzle.js): easy on Monday and Tuesday, medium on Wednesday and Thursday, hard
// on Friday and Saturday, expert on Sunday.
//   GET /api/daily   today's puzzle, your board, how the others did, your stats
//   PUT /api/daily   {date, grid, notes, elapsedSeconds, mistakes, hints}: the server decides solved
import { resolve } from "node:path";
import { HttpError, gauges, readJson, routeId, sendJson } from "../http.js";
import { count, dailyPicker, dailyStore, weekday } from "../dailypuzzle.js";
import {
  getPuzzle, inProgress, listPuzzles, loadPuzzles, nextPuzzle, rankSummary, restart, saveProgress, validNotes
} from "./puzzles.js";
import { respects } from "./sudoku.js";

const PUZZLE = /^\/api\/puzzles\/(\d{1,5})(?:\/(progress|restart))?$/;
// Sunday first, as Date.getDay().
export const DAILY_RANKS = ["expert", "easy", "easy", "medium", "medium", "hard", "hard"];

export function sudoku(context) {
  const { database, clock, root } = context;
  const set = loadPuzzles();
  const counters = { solves: 0 };
  const file = (path) => resolve(root, path);
  const pick = dailyPicker(set.byRank, DAILY_RANKS, 20261217);
  const store = dailyStore(context, "sudoku");
  const rankLabel = (id) => set.ranks.find((r) => r.id === id).label;

  function dailyView(user, date) {
    const row = store.find(user.id, date);
    const puzzle = row ? set.byId.get(row.puzzle_id) : pick(date).puzzle;
    const board = row ? JSON.parse(row.state) : null;
    return {
      date,
      weekday: weekday(date),
      rank: { id: puzzle.rank, label: rankLabel(puzzle.rank) },
      puzzle,
      progress: row ? {
        status: row.status, grid: board.grid, notes: board.notes,
        elapsedSeconds: row.elapsed_seconds, mistakes: row.mistakes, hints: row.hints
      } : null,
      others: store.others(user.id, date, row && row.status !== "playing"),
      stats: store.stats(user.id)
    };
  }

  function saveDaily(user, payload) {
    const { date } = payload;
    const row = store.writable(user.id, date);
    if (row && row.status !== "playing") return dailyView(user, date);   // solved: the board stays
    const puzzle = row ? set.byId.get(row.puzzle_id) : pick(date).puzzle;
    if (!respects(puzzle.puzzle, payload.grid)) {
      throw new HttpError(400, "grid must be 81 digits that keep the puzzle's given numbers.");
    }
    const notes = JSON.parse(validNotes(payload.notes));
    // Never less than saved already: a page left open elsewhere cannot take time or mistakes off.
    const most = (value, name, column) => Math.max(count(value, name), row?.[column] ?? 0);
    const solvedNow = payload.grid === puzzle.solution;
    store.save(user.id, date, puzzle.id, {
      status: solvedNow ? "solved" : "playing",
      state: JSON.stringify({ grid: payload.grid, notes }),
      elapsed: most(payload.elapsedSeconds, "elapsedSeconds", "elapsed_seconds"),
      mistakes: most(payload.mistakes, "mistakes", "mistakes"),
      hints: most(payload.hints, "hints", "hints")
    });
    if (solvedNow) counters.solves += 1;
    return dailyView(user, date);
  }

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
      const today = store.today();
      return {
        solved: row.solved ?? 0,
        inProgress: row.playing ?? 0,
        daily: { ...store.summary(userId), level: rankLabel(pick(today).key), weekday: weekday(today) }
      };
    },

    async api(request, response, url, user) {
      const { pathname, searchParams } = url;
      const method = request.method;
      if (method === "GET" && pathname === "/api/daily") {
        return sendJson(response, 200, dailyView(user, store.today()));
      }
      if (method === "PUT" && pathname === "/api/daily") {
        return sendJson(response, 200, saveDaily(user, await readJson(request)));
      }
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
