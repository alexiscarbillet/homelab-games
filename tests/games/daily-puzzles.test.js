import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createApp } from "../../src/app.js";
import { dailyPicker, weekday } from "../../src/dailypuzzle.js";
import { DAILY_RANKS } from "../../src/sudoku/routes.js";
import { DAILY_RATINGS } from "../../src/chess/routes.js";
import { loadPuzzles } from "../../src/sudoku/puzzles.js";
import { loadCatalogue } from "../../src/chess/puzzles.js";

const CERT_HEADER = "X-Forwarded-Tls-Client-Cert-Info";
const certificate = (name) => encodeURIComponent(`Subject="OU=member,CN=${name}"`);

async function startApp(t, clock) {
  const directory = await mkdtemp(join(tmpdir(), "homelab-games-test-"));
  const server = createApp({ dbPath: join(directory, "games.sqlite"), env: { IDENTITY_REQUIRED: "true" }, clock });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  // One hook: Windows cannot delete an open database, so close the server first.
  t.after(async () => {
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });
    await rm(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const as = (name) => async (path, method = "GET", body = undefined) => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { [CERT_HEADER]: certificate(name), ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: response.status, body: await response.json() };
  };
  return { as, metrics: () => server.metrics().join("\n") };
}

const dayAfter = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

test("puzzle of the day: harder through the week, and none twice before its list is used up", () => {
  const sudoku = loadPuzzles();
  const pickSudoku = dailyPicker(sudoku.byRank, DAILY_RANKS, 20261217);
  const catalogue = loadCatalogue();
  const keys = DAILY_RATINGS.map(([min, max]) => `${min}-${max}`);
  const bands = new Map(DAILY_RATINGS.map(([min, max], i) => [keys[i], catalogue.puzzles.filter((p) => p.rating >= min && p.rating < max)]));
  const pickChess = dailyPicker(bands, keys, 20261217);

  // 2026-12-21 is a Monday.
  const week = Array.from({ length: 7 }, (_, i) => dayAfter("2026-12-21", i));
  assert.deepEqual(week.map(weekday), ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]);
  assert.deepEqual(week.map((d) => pickSudoku(d).puzzle.rank), ["easy", "easy", "medium", "medium", "hard", "hard", "expert"]);
  const ratings = week.map((d) => pickChess(d).puzzle.rating);
  assert.ok(ratings[0] < 900 && ratings[6] >= 1900 && ratings[6] < 2100, ratings.join(" "));
  assert.equal(pickSudoku("2026-12-21").puzzle.id, pickSudoku("2026-12-21").puzzle.id, "the date alone decides");

  // Easy comes twice a week: its 300 grids last 150 weeks. Each chess band lasts over 500 weeks.
  const seen = new Map();
  for (let i = 0; i < 7 * 150; i += 1) {
    const date = dayAfter("2026-12-21", i);
    for (const [game, pick] of [["sudoku", pickSudoku], ["chess", pickChess]]) {
      const { key, puzzle } = pick(date);
      const ids = seen.get(`${game}:${key}`) ?? new Set();
      assert.ok(!ids.has(puzzle.id), `${game} ${key} ${puzzle.id} again on ${date}`);
      seen.set(`${game}:${key}`, ids.add(puzzle.id));
    }
  }
  assert.equal(seen.get("sudoku:easy").size, 300);
});

test("sudoku of the day: one grid for everyone, saved as you play, the others' times once you are done", async (t) => {
  let now = new Date(2026, 11, 20, 12);   // a Sunday
  const { as, metrics } = await startApp(t, () => now);
  const [alice, bob] = [as("alice"), as("bob")];
  const day = (await alice("/sudoku/api/daily")).body;
  assert.deepEqual([day.date, day.weekday, day.rank.id, day.progress, day.others], ["2026-12-20", "Sunday", "expert", null, []]);
  assert.equal((await bob("/sudoku/api/daily")).body.puzzle.id, day.puzzle.id);

  const { puzzle, solution } = day.puzzle;
  const notes = new Array(81).fill(0);
  const save = (who, body) => who("/sudoku/api/daily", "PUT", { date: day.date, grid: puzzle, notes, elapsedSeconds: 0, mistakes: 0, hints: 0, ...body });
  const given = puzzle.indexOf("0") === 0 ? puzzle.search(/[1-9]/) : 0;
  const changed = puzzle.slice(0, given) + (puzzle[given] === "9" ? "1" : "9") + puzzle.slice(given + 1);
  assert.equal((await save(alice, { grid: changed })).status, 400, "a given number changed");
  assert.equal((await save(alice, { notes: [1] })).status, 400);
  assert.equal((await save(alice, { date: "2026-12-19" })).status, 409, "yesterday, never started");
  assert.equal((await save(alice, { date: "tomorrow" })).status, 400);

  const started = (await save(alice, { elapsedSeconds: 30 })).body;
  assert.deepEqual([started.progress.status, started.progress.elapsedSeconds], ["playing", 30]);
  assert.deepEqual((await bob("/sudoku/api/daily")).body.others, [{ name: "alice", status: "playing" }]);

  const bobDone = (await save(bob, { grid: solution, elapsedSeconds: 400, mistakes: 1 })).body;
  assert.equal(bobDone.progress.status, "solved");
  assert.deepEqual(bobDone.others, [{ name: "alice", status: "playing" }], "alice is not done: nothing to show");
  assert.deepEqual((await alice("/sudoku/api/daily")).body.others, [{ name: "bob", status: "solved" }], "no time before alice is done");

  const less = (await save(alice, { elapsedSeconds: 10 })).body;
  assert.equal(less.progress.elapsedSeconds, 30, "a page left open elsewhere cannot take time off");
  const aliceDone = (await save(alice, { grid: solution, elapsedSeconds: 500, mistakes: 0, hints: 2 })).body;
  assert.deepEqual(aliceDone.others, [{ name: "bob", status: "solved", elapsedSeconds: 400, mistakes: 1, hints: 0 }]);
  const after = (await save(alice, { grid: puzzle, elapsedSeconds: 900 })).body;
  assert.deepEqual([after.progress.status, after.progress.grid, after.progress.elapsedSeconds], ["solved", solution, 500], "solved stays solved");
  assert.deepEqual(after.stats, { played: 1, solved: 1, streak: 1 });

  // Monday: started before midnight, finished after it, and the streak holds until Tuesday ends.
  now = new Date(2026, 11, 21, 23, 58);
  const monday = (await alice("/sudoku/api/daily")).body;
  assert.equal(monday.rank.id, "easy");
  await save(alice, { date: monday.date, grid: monday.puzzle.puzzle, elapsedSeconds: 60 });
  now = new Date(2026, 11, 22, 0, 5);
  const late = (await save(alice, { date: monday.date, grid: monday.puzzle.solution, elapsedSeconds: 500 })).body;
  assert.deepEqual([late.date, late.progress.status], ["2026-12-21", "solved"]);
  assert.equal((await save(alice, { date: monday.date, grid: monday.puzzle.puzzle })).status, 409, "finished, and a new day");
  assert.equal((await save(bob, { date: monday.date, grid: monday.puzzle.puzzle })).status, 409, "bob never started Monday's");
  const tuesday = (await alice("/sudoku/api/daily")).body;
  assert.deepEqual([tuesday.date, tuesday.rank.id, tuesday.progress, tuesday.stats.streak], ["2026-12-22", "easy", null, 2]);
  assert.notEqual(tuesday.puzzle.id, monday.puzzle.id);
  assert.deepEqual((await alice("/api/overview")).body.games.sudoku.daily,
    { status: "new", elapsedSeconds: 0, level: "Easy", weekday: "Tuesday" });
  assert.equal((await bob("/sudoku/api/daily")).body.stats.streak, 0, "bob missed Monday");

  assert.match(metrics(), /homelab_games_daily_puzzles\{game="sudoku",status="solved"\} 3/);
  assert.doesNotMatch(metrics(), /homelab_games_daily_puzzles\{game="sudoku",status="playing"/);
});

test("chess puzzle of the day: wrong moves and hints counted, the solution ends it", async (t) => {
  const now = new Date(2026, 11, 21, 9);   // a Monday
  const { as, metrics } = await startApp(t, () => now);
  const [alice, bob] = [as("alice"), as("bob")];
  const day = (await alice("/chess/api/daily")).body;
  assert.deepEqual([day.date, day.weekday, day.rating.label, day.progress], ["2026-12-21", "Monday", "Rated under 900", null]);
  assert.ok(day.puzzle.rating < 900 && day.puzzle.fen && day.puzzle.moves.length > 0);

  const send = (who, event, seconds) => who("/chess/api/daily", "POST", { date: day.date, event, seconds });
  assert.equal((await send(bob, "cheat", 1)).status, 400);
  assert.equal((await send(bob, "wrong")).status, 400, "seconds are required");
  await send(bob, "wrong", 5);
  await send(bob, "hint", 10);
  await send(bob, "hint", 12);
  await send(bob, "time", 8);
  const solved = (await send(bob, "solved", 40)).body;
  assert.deepEqual(solved.progress, { status: "solved", elapsedSeconds: 40, mistakes: 1, hints: 2 });

  assert.deepEqual((await alice("/chess/api/daily")).body.others, [{ name: "bob", status: "solved" }]);
  const gaveUp = (await send(alice, "solution", 70)).body;
  assert.equal(gaveUp.progress.status, "failed");
  assert.deepEqual(gaveUp.others, [{ name: "bob", status: "solved", elapsedSeconds: 40, mistakes: 1, hints: 2 }]);
  assert.equal((await send(alice, "solved", 80)).body.progress.status, "failed", "too late");
  assert.deepEqual(gaveUp.stats, { played: 1, solved: 0, streak: 0 });
  assert.equal(solved.stats.streak, 1);
  assert.deepEqual((await bob("/api/overview")).body.games.chess.daily,
    { status: "solved", elapsedSeconds: 40, level: "Rated under 900", weekday: "Monday" });

  assert.match(metrics(), /homelab_games_daily_puzzles\{game="chess",status="failed"\} 1/);
  assert.match(metrics(), /homelab_games_daily_puzzles\{game="chess",status="solved"\} 1/);
});
