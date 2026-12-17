// Puzzle of the day for sudoku and chess (src/sudoku/routes.js, src/chess/routes.js): one puzzle a
// day per game, the same for everyone, chosen from the date alone. The week gets harder: each
// weekday has its list (a sudoku rank, a band of chess ratings). Every list is in a fixed shuffled
// order and each of its days takes the next puzzle, so none comes back before the list is used up.
// The day changes at midnight in the server's time zone (TZ), as for the word of the day.
//
// Table daily_puzzles: one row per person, game and day, written from the first save or move.
// A puzzle started before midnight can still be finished after it. How the others did (time,
// mistakes, hints) shows once you are done; until then only whether they started or finished.
import { HttpError, gauges } from "./http.js";
import { dayNumber, localDate, seeded } from "./daily.js";

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_COUNT = 1_000_000;

// 0 is Sunday, as Date.getDay(). Day 0 (1970-01-01) was a Thursday.
const weekdayOf = (day) => (day + 4) % 7;
export const weekday = (date) => WEEKDAYS[weekdayOf(dayNumber(date))];

function shuffled(list, seed) {
  const copy = [...list];
  const rand = seeded(seed);
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// lists: Map of key -> puzzles; schedule: the key of each weekday, Sunday first. Returns
// date -> { key, puzzle }. The n-th day that uses a list (counted from 1970) takes its n-th puzzle.
export function dailyPicker(lists, schedule, seed) {
  const order = new Map([...lists].map(([key, list]) => {
    const keySeed = [...key].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, seed);
    return [key, shuffled(list, keySeed)];
  }));
  for (const key of schedule) {
    if (!order.get(key)?.length) throw new Error(`No puzzles for the daily list ${key}.`);
  }
  return (date) => {
    const day = dayNumber(date);
    const key = schedule[weekdayOf(day)];
    let n = Math.floor(day / 7) * schedule.filter((k) => k === key).length;
    for (let d = day - (day % 7); d < day; d += 1) if (schedule[weekdayOf(d)] === key) n += 1;
    const list = order.get(key);
    return { key, puzzle: list[n % list.length] };
  };
}

export function count(value, name) {
  if (!Number.isInteger(value) || value < 0 || value > MAX_COUNT) {
    throw new HttpError(400, `${name} must be a whole number from 0.`);
  }
  return value;
}

// The rows of one game: what each person did on a day, the others, and the streak.
export function dailyStore({ database, clock }, game) {
  const select = database.prepare("SELECT * FROM daily_puzzles WHERE user_id = ? AND game = ? AND date = ?");
  const today = () => localDate(clock());
  const find = (userId, date) => select.get(userId, game, date);

  // The row a save writes to: today's (none yet on the first save), or one started before
  // midnight and not finished.
  function writable(userId, date) {
    if (typeof date !== "string" || !DATE.test(date)) throw new HttpError(400, "date must be YYYY-MM-DD.");
    const row = find(userId, date);
    if (date !== today() && row?.status !== "playing") throw new HttpError(409, "It is a new day, with a new puzzle.");
    return row;
  }

  function save(userId, date, puzzleId, { status, state = "{}", elapsed, mistakes, hints }) {
    const now = clock().toISOString();
    database.prepare(`
      INSERT INTO daily_puzzles(user_id, game, date, puzzle_id, status, state, elapsed_seconds, mistakes, hints,
                                started_at, updated_at, finished_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, game, date) DO UPDATE SET
        status = excluded.status, state = excluded.state, elapsed_seconds = excluded.elapsed_seconds,
        mistakes = excluded.mistakes, hints = excluded.hints, updated_at = excluded.updated_at,
        finished_at = excluded.finished_at
    `).run(userId, game, date, puzzleId, status, state, elapsed, mistakes, hints, now, now,
      status === "playing" ? null : now);
  }

  function others(userId, date, done) {
    return database.prepare(`
      SELECT u.username, d.status, d.elapsed_seconds, d.mistakes, d.hints
      FROM daily_puzzles d JOIN users u ON u.id = d.user_id
      WHERE d.game = ? AND d.date = ? AND d.user_id <> ? ORDER BY u.username
    `).all(game, date, userId).map((o) => (done && o.status !== "playing"
      ? { name: o.username, status: o.status, elapsedSeconds: o.elapsed_seconds, mistakes: o.mistakes, hints: o.hints }
      : { name: o.username, status: o.status }));
  }

  // The streak holds until the end of today: not played yet does not break it. A day left
  // unfinished counts as played, not solved.
  function stats(userId) {
    const now = today();
    const rows = database.prepare(`
      SELECT date, status FROM daily_puzzles
      WHERE user_id = ? AND game = ? AND (status <> 'playing' OR date < ?) ORDER BY date DESC
    `).all(userId, game, now);
    let streak = 0;
    let expected = dayNumber(now);
    for (const row of rows) {
      const day = dayNumber(row.date);
      if (streak === 0 && day === expected - 1) expected = day;
      if (row.status !== "solved" || day !== expected) break;
      streak += 1;
      expected -= 1;
    }
    return { played: rows.length, solved: rows.filter((r) => r.status === "solved").length, streak };
  }

  // The landing page's line: today's status and time.
  function summary(userId) {
    const row = find(userId, today());
    return { status: row?.status ?? "new", elapsedSeconds: row?.elapsed_seconds ?? 0 };
  }

  return { today, find, writable, save, others, stats, summary };
}

export function dailyMetrics(database) {
  const rows = database.prepare("SELECT game, status, COUNT(*) AS n FROM daily_puzzles GROUP BY game, status").all();
  return gauges("games", [["daily_puzzles", "Puzzles of the day (sudoku, chess) by status, summed over users and days.",
    rows.map((r) => [{ game: r.game, status: r.status }, r.n])]]);
}
