// The puzzle set (data/puzzles.json, read once) and each user's saved boards in SQLite.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { HttpError } from "../http.js";
import { respects } from "./sudoku.js";

const DATA = resolve(dirname(fileURLToPath(import.meta.url)), "../../data/sudoku/puzzles.json");
const STATUSES = new Set(["all", "unsolved", "unseen", "playing", "solved"]);
const MAX_PAGE = 300;
const MAX_COUNTER = 1_000_000;

export function loadPuzzles(path = DATA) {
  const { ranks, puzzles } = JSON.parse(readFileSync(path, "utf8"));
  const byId = new Map(puzzles.map((p) => [p.id, p]));
  const byRank = new Map(ranks.map((r) => [r.id, []]));
  for (const p of puzzles) byRank.get(p.rank).push(p);
  return { ranks, puzzles, byId, byRank };
}

function statuses(database, userId) {
  const rows = database.prepare("SELECT puzzle_id, status, solves FROM sudoku_progress WHERE user_id = ?").all(userId);
  // A restarted puzzle that was solved before still counts as solved in lists and counts.
  return new Map(rows.map((r) => [r.puzzle_id, r.solves > 0 ? "solved" : r.status]));
}

function matches(status, wanted) {
  return wanted === "all" || status === wanted || (wanted === "unsolved" && status !== "solved");
}

function rankList(set, value) {
  if (!set.byRank.has(value)) throw new HttpError(400, "Unknown rank.");
  return set.byRank.get(value);
}

export function rankSummary(database, set, userId) {
  const status = statuses(database, userId);
  return set.ranks.map((rank) => {
    const counts = { total: 0, solved: 0, playing: 0 };
    for (const p of set.byRank.get(rank.id)) {
      counts.total += 1;
      const s = status.get(p.id);
      if (s) counts[s] += 1;
    }
    return { ...rank, ...counts };
  });
}

export function listPuzzles(database, set, userId, params) {
  const list = rankList(set, params.get("rank"));
  const wanted = params.get("status") ?? "all";
  if (!STATUSES.has(wanted)) throw new HttpError(400, "Unknown status filter.");
  const offset = Math.max(0, Number.parseInt(params.get("offset") ?? "0", 10) || 0);
  const limit = Math.min(MAX_PAGE, Math.max(1, Number.parseInt(params.get("limit") ?? "100", 10) || 100));
  const status = statuses(database, userId);
  const items = [];
  for (const p of list) {
    const s = status.get(p.id) ?? "unseen";
    if (matches(s, wanted)) items.push({ id: p.id, givens: p.givens, status: s });
  }
  return { total: items.length, offset, items: items.slice(offset, offset + limit) };
}

// The next puzzle of the rank after `after` (wrapping round) that was never solved.
export function nextPuzzle(database, set, userId, params) {
  const list = rankList(set, params.get("rank"));
  const after = Number.parseInt(params.get("after") ?? "0", 10) || 0;
  const status = statuses(database, userId);
  const start = list.findIndex((p) => p.id > after);
  const ordered = start < 0 ? list : [...list.slice(start), ...list.slice(0, start)];
  return { id: ordered.find((p) => status.get(p.id) !== "solved")?.id ?? null };
}

// The puzzles left half done, most recent first (the home page's "Continue").
export function inProgress(database, set, userId) {
  return database.prepare(`
    SELECT puzzle_id, elapsed_seconds, updated_at, grid FROM sudoku_progress
    WHERE user_id = ? AND status = 'playing' ORDER BY updated_at DESC LIMIT 5
  `).all(userId).map((row) => {
    const puzzle = set.byId.get(row.puzzle_id);
    const filled = [...row.grid].filter((d) => d !== "0").length;
    return {
      id: row.puzzle_id,
      rank: puzzle.rank,
      elapsedSeconds: row.elapsed_seconds,
      filled,
      updatedAt: row.updated_at
    };
  });
}

function progressView(row) {
  if (!row) return null;
  return {
    grid: row.grid,
    notes: JSON.parse(row.notes),
    elapsedSeconds: row.elapsed_seconds,
    mistakes: row.mistakes,
    hints: row.hints,
    status: row.status,
    solves: row.solves,
    bestSeconds: row.best_seconds,
    solvedAt: row.solved_at
  };
}

function readRow(database, userId, id) {
  return database.prepare("SELECT * FROM sudoku_progress WHERE user_id = ? AND puzzle_id = ?").get(userId, id);
}

function find(set, id) {
  const puzzle = set.byId.get(id);
  if (!puzzle) throw new HttpError(404, "Puzzle not found.");
  return puzzle;
}

export function getPuzzle(database, set, userId, id) {
  return { puzzle: find(set, id), progress: progressView(readRow(database, userId, id)) };
}

function counter(value, name) {
  if (!Number.isInteger(value) || value < 0 || value > MAX_COUNTER) {
    throw new HttpError(400, `${name} must be a whole number from 0.`);
  }
  return value;
}

function validNotes(value) {
  if (!Array.isArray(value) || value.length !== 81 ||
      !value.every((n) => Number.isInteger(n) && n >= 0 && n <= 0x3fe && (n & 1) === 0)) {
    throw new HttpError(400, "notes must be 81 pencil-mark bitmasks.");
  }
  return JSON.stringify(value);
}

// Saves the board. The server decides "solved": the grid equals the solution.
export function saveProgress(database, set, userId, id, payload, clock) {
  const puzzle = find(set, id);
  if (!respects(puzzle.puzzle, payload.grid)) {
    throw new HttpError(400, "grid must be 81 digits that keep the puzzle's given numbers.");
  }
  const notes = validNotes(payload.notes);
  const elapsed = counter(payload.elapsedSeconds, "elapsedSeconds");
  const mistakes = counter(payload.mistakes, "mistakes");
  const hints = counter(payload.hints, "hints");
  const now = clock().toISOString();
  const row = readRow(database, userId, id);
  const solvedNow = payload.grid === puzzle.solution && row?.status !== "solved";
  const best = solvedNow ? Math.min(row?.best_seconds ?? Infinity, elapsed) : row?.best_seconds ?? null;
  database.prepare(`
    INSERT INTO sudoku_progress(user_id, puzzle_id, grid, notes, elapsed_seconds, mistakes, hints, status,
                         solves, best_seconds, started_at, updated_at, solved_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, puzzle_id) DO UPDATE SET
      grid = excluded.grid, notes = excluded.notes, elapsed_seconds = excluded.elapsed_seconds,
      mistakes = excluded.mistakes, hints = excluded.hints, status = excluded.status,
      solves = excluded.solves, best_seconds = excluded.best_seconds,
      updated_at = excluded.updated_at, solved_at = excluded.solved_at
  `).run(userId, id, payload.grid, notes, elapsed, mistakes, hints,
    solvedNow || row?.status === "solved" ? "solved" : "playing",
    (row?.solves ?? 0) + (solvedNow ? 1 : 0), Number.isFinite(best) ? best : null,
    row?.started_at ?? now, now, solvedNow ? now : row?.solved_at ?? null);
  return { progress: progressView(readRow(database, userId, id)), solvedNow };
}

// Start the puzzle again from its givens; solves and best time stay.
export function restart(database, set, userId, id, clock) {
  const puzzle = find(set, id);
  const now = clock().toISOString();
  database.prepare(`
    INSERT INTO sudoku_progress(user_id, puzzle_id, grid, notes, started_at, updated_at)
    VALUES (?, ?, ?, '[]', ?, ?)
    ON CONFLICT(user_id, puzzle_id) DO UPDATE SET
      grid = excluded.grid, notes = '[]', elapsed_seconds = 0, mistakes = 0, hints = 0,
      status = 'playing', started_at = excluded.started_at, updated_at = excluded.updated_at
  `).run(userId, id, puzzle.puzzle, now, now);
  return progressView(readRow(database, userId, id));
}
