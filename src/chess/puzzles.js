// The puzzle catalogue (data/puzzles.json, read once) and each user's progress in SQLite.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { HttpError } from "../http.js";

const DATA = resolve(dirname(fileURLToPath(import.meta.url)), "../../data/chess/puzzles.json");
export const STATUSES = new Set(["all", "unsolved", "unseen", "failed", "solved"]);
const MAX_PAGE = 200;

export function loadCatalogue(path = DATA) {
  const { source, categories, puzzles } = JSON.parse(readFileSync(path, "utf8"));
  const byId = new Map(puzzles.map((p) => [p.id, p]));
  const byCategory = new Map(categories.map((c) => [c.id, []]));
  for (const p of puzzles) byCategory.get(p.category).push(p);
  return { source, categories, puzzles, byId, byCategory };
}

function progressMap(database, userId) {
  const rows = database.prepare(`
    SELECT puzzle_id, attempts, solves, last_result, solved_at
    FROM chess_puzzle_progress WHERE user_id = ?
  `).all(userId);
  return new Map(rows.map((r) => [r.puzzle_id, r]));
}

function statusOf(row) {
  if (!row) return "unseen";
  return row.solves > 0 ? "solved" : "failed";
}

function matches(status, wanted) {
  return wanted === "all" || status === wanted || (wanted === "unsolved" && status !== "solved");
}

export function categorySummary(database, catalogue, userId) {
  const progress = progressMap(database, userId);
  return catalogue.categories.map(({ id, label }) => {
    const counts = { total: 0, solved: 0, failed: 0 };
    for (const p of catalogue.byCategory.get(id)) {
      counts.total += 1;
      const status = statusOf(progress.get(p.id));
      if (status !== "unseen") counts[status] += 1;
    }
    return { id, label, ...counts };
  });
}

function category(catalogue, value) {
  if (!catalogue.byCategory.has(value)) throw new HttpError(400, "Unknown puzzle category.");
  return catalogue.byCategory.get(value);
}

export function listPuzzles(database, catalogue, userId, params) {
  const list = category(catalogue, params.get("category"));
  const status = params.get("status") ?? "all";
  if (!STATUSES.has(status)) throw new HttpError(400, "Unknown status filter.");
  const offset = Math.max(0, Number.parseInt(params.get("offset") ?? "0", 10) || 0);
  const limit = Math.min(MAX_PAGE, Math.max(1, Number.parseInt(params.get("limit") ?? "100", 10) || 100));
  const progress = progressMap(database, userId);
  const items = [];
  for (const p of list) {
    const s = statusOf(progress.get(p.id));
    if (matches(s, status)) items.push({ id: p.id, rating: p.rating, status: s });
  }
  return { total: items.length, offset, items: items.slice(offset, offset + limit) };
}

// First puzzle of the category after `after` (wrapping round) that is not solved.
export function nextPuzzle(database, catalogue, userId, params) {
  const list = category(catalogue, params.get("category"));
  const after = Number.parseInt(params.get("after") ?? "0", 10) || 0;
  const progress = progressMap(database, userId);
  const start = list.findIndex((p) => p.id > after);
  const ordered = start < 0 ? list : [...list.slice(start), ...list.slice(0, start)];
  const next = ordered.find((p) => statusOf(progress.get(p.id)) !== "solved");
  return { id: next?.id ?? null };
}

export function getPuzzle(database, catalogue, userId, id) {
  const puzzle = catalogue.byId.get(id);
  if (!puzzle) throw new HttpError(404, "Puzzle not found.");
  const row = database.prepare(`
    SELECT attempts, solves, last_result, solved_at FROM chess_puzzle_progress
    WHERE user_id = ? AND puzzle_id = ?
  `).get(userId, id);
  return {
    puzzle,
    progress: {
      status: statusOf(row),
      attempts: row?.attempts ?? 0,
      solves: row?.solves ?? 0,
      solvedAt: row?.solved_at ?? null
    }
  };
}

// solved: the player found the line without "show solution". Hints still count as solved.
export function recordAttempt(database, catalogue, userId, id, payload, clock) {
  if (!catalogue.byId.has(id)) throw new HttpError(404, "Puzzle not found.");
  if (typeof payload.solved !== "boolean") throw new HttpError(400, "solved must be true or false.");
  const now = clock().toISOString();
  const solved = payload.solved ? 1 : 0;
  database.prepare(`
    INSERT INTO chess_puzzle_progress(user_id, puzzle_id, attempts, solves, last_result, solved_at, updated_at)
    VALUES (?, ?, 1, ?, ?, ?, ?)
    ON CONFLICT(user_id, puzzle_id) DO UPDATE SET
      attempts = attempts + 1,
      solves = solves + excluded.solves,
      last_result = excluded.last_result,
      solved_at = COALESCE(solved_at, excluded.solved_at),
      updated_at = excluded.updated_at
  `).run(userId, id, solved, solved ? "solved" : "failed", solved ? now : null, now);
  return getPuzzle(database, catalogue, userId, id).progress;
}

export function resetProgress(database, catalogue, userId, categoryId) {
  const ids = category(catalogue, categoryId).map((p) => p.id);
  const result = database.prepare(`
    DELETE FROM chess_puzzle_progress
    WHERE user_id = ? AND puzzle_id IN (SELECT value FROM json_each(?))
  `).run(userId, JSON.stringify(ids));
  return result.changes;
}
