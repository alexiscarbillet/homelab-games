import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createApp } from "../../src/app.js";
import { createDatabase, ensureUser } from "../../src/database.js";
import { loadDailyWords, localDate } from "../../src/daily.js";

const CERT_HEADER = "X-Forwarded-Tls-Client-Cert-Info";
const certificate = (name) => encodeURIComponent(`Subject="OU=member,CN=${name}"`);

// close: what to end before the files can be deleted (hooks run in the order they are added).
async function temporary(t, close = () => {}) {
  const directory = await mkdtemp(join(tmpdir(), "homelab-games-test-"));
  t.after(async () => {
    await close();
    await rm(directory, { recursive: true, force: true });
  });
  return join(directory, "games.sqlite");
}

async function startApp(t, options = {}) {
  let server;
  const dbPath = await temporary(t, () => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  server = createApp({ dbPath, env: { IDENTITY_REQUIRED: "true" }, ...options });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;
  const as = async (name) => {
    const call = async (path, body) => {
      const response = await fetch(`${base}${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: { [CERT_HEADER]: certificate(name), ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      return { status: response.status, body: await response.json() };
    };
    await call("/api/me");
    return call;
  };
  return { base, as };
}

test("a match between two accounts: turns, privacy, stale pages, resigning, record", async (t) => {
  const { as } = await startApp(t);
  const [alice, bob, carol] = [await as("alice"), await as("bob"), await as("carol")];
  assert.deepEqual((await alice("/reversi/api/players")).body.players, ["bob", "carol"]);
  assert.equal((await alice("/reversi/api/matches", { opponent: "nobody" })).status, 400);
  assert.equal((await alice("/reversi/api/matches", { opponent: "alice" })).status, 400);
  assert.equal((await alice("/minesweeper/api/matches")).status, 404, "a solo game has no matches");

  const { status, body: { match } } = await alice("/reversi/api/matches", { opponent: "bob", first: "me" });
  assert.equal(status, 201);
  assert.deepEqual([match.you, match.opponent, match.yourTurn, match.version], [0, "bob", true, 0]);
  const path = `/reversi/api/matches/${match.id}`;
  assert.equal((await carol(path)).status, 404);
  assert.equal((await carol(path, { action: "resign" })).status, 404);
  assert.equal((await alice(`/checkers/api/matches/${match.id}`)).status, 404, "another game's path");
  assert.equal((await bob(path, { action: "move", move: 19 })).status, 409, "not bob's turn");
  assert.equal((await alice("/api/overview")).body.games.reversi.matches.yourTurn, 1);

  const moved = await alice(path, { action: "move", move: 19, version: 0 });
  assert.deepEqual([moved.body.match.version, moved.body.match.yourTurn], [1, false]);
  const seen = (await bob(path)).body.match;
  assert.deepEqual([seen.you, seen.opponent, seen.yourTurn, seen.last], [1, "alice", true, 19]);
  assert.equal((await bob(path, { action: "move", move: seen.moves[0], version: 0 })).status, 409, "an old page cannot play");
  assert.equal((await bob(path, { action: "move", move: 0, version: 1 })).status, 400);
  assert.deepEqual((await bob("/api/overview")).body.games.reversi.matches, { active: 1, yourTurn: 1 });

  const left = await alice(path, { action: "resign" });
  assert.deepEqual([left.body.match.status, left.body.match.termination], ["lost", "resigned"]);
  assert.equal((await bob(path, { action: "move", move: seen.moves[0] })).status, 409);
  const list = (await bob("/reversi/api/matches")).body;
  assert.deepEqual(list.record, { won: 1, drawn: 0, lost: 0 });
  assert.equal(list.matches[0].status, "won");
});

test("moves reach the other person live, each with their own view", async (t) => {
  const { base, as } = await startApp(t);
  const [alice, bob] = [await as("alice"), await as("bob")];
  const controller = new AbortController();
  t.after(() => controller.abort());
  const stream = await fetch(`${base}/seabattle/api/events`, { headers: { [CERT_HEADER]: certificate("bob") }, signal: controller.signal });
  const reader = stream.body.getReader();
  let text = "";
  const next = async () => {
    for (;;) {
      const found = /event: match\ndata: (.*)\n\n/.exec(text);
      if (found) {
        text = text.slice(found.index + found[0].length);
        return JSON.parse(found[1]);
      }
      const { value, done } = await reader.read();
      assert.ok(!done);
      text += new TextDecoder().decode(value);
    }
  };
  const { body: { match } } = await alice("/seabattle/api/matches", { opponent: "bob", first: "me" });
  assert.equal((await next()).id, match.id);
  const path = `/seabattle/api/matches/${match.id}`;
  const ships = [0, 1, 2, 3, 4].map((n) => ({ cell: n * 10, down: false }));
  assert.equal((await alice(path, { action: "suggest" })).body.reply.ships.length, 5);
  assert.equal((await alice(path)).body.match.version, 0, "a suggestion is not a move");
  // Both place at once: the second one must not be refused for the first one's move.
  await alice(path, { action: "place", ships });
  const placed = await next();
  assert.equal(placed.placed, false);
  assert.deepEqual([placed.fleet, placed.theirFleet], [[], null], "bob does not see alice's ships");
  assert.ok(!JSON.stringify(placed).includes("[0,1,2,3,4]"));
  assert.equal((await bob(path, { action: "place", ships, version: placed.version })).status, 200);
  await next();
  assert.deepEqual((await alice(path, { action: "fire", cell: 99 })).body.reply, { hit: false, sunk: null });
  const fired = await next();
  assert.deepEqual([fired.incoming, fired.yourTurn], [[99], true]);
});

test("word tiles between two people", async (t) => {
  const { as } = await startApp(t);
  const [alice, bob] = [await as("alice"), await as("bob")];
  assert.equal((await alice("/tiles/api/matches", { opponent: "bob", lang: "de" })).status, 400);
  const { body: { match } } = await alice("/tiles/api/matches", { opponent: "bob", lang: "fr", first: "them" });
  const path = `/tiles/api/matches/${match.id}`;
  assert.deepEqual([match.lang, match.yourTurn, match.rack.length, match.bag, match.computerRack], ["fr", false, 7, 86, null]);
  assert.equal((await alice(path, { action: "pass" })).status, 409);
  const mine = (await bob(path)).body.match;
  assert.equal((await bob(path, { action: "hint" })).status, 400);
  const swapped = (await bob(path, { action: "exchange", letters: [mine.rack[0]] })).body.match;
  assert.deepEqual([swapped.history.at(-1).who, swapped.yourTurn, swapped.rack.length, swapped.bag], ["you", false, 7, 86]);
  const after = (await alice(path)).body.match;
  assert.equal(after.history.at(-1).who, "computer", "the other side");
  assert.deepEqual(after.rack, match.rack);
  // A check works out of turn and changes nothing; its refusal names the reason.
  assert.equal((await bob(path, { action: "check", tiles: [{ r: 0, c: 0, letter: "!" }] })).status, 400);
  for (const who of [alice, bob, alice, bob, alice]) await who(path, { action: "pass" });
  const over = (await alice(path)).body.match;
  assert.notEqual(over.status, "playing", "six turns without a point");
  assert.equal(over.computerRack.length, 7);
  assert.ok(over.scores.you <= 0);
});

test("word of the day: one a day, shared, revealed at the end", async (t) => {
  let now = new Date(2026, 11, 20, 12);
  const { as } = await startApp(t, { clock: () => now });
  const [alice, bob] = [await as("alice"), await as("bob")];
  const path = "/dailyword/api/guess";
  const answerOn = (date) => {
    const words = loadDailyWords("en");
    return words[Math.round(Date.parse(`${date}T00:00:00Z`) / 86400000) % words.length].letters;
  };
  const date = localDate(now);
  assert.equal(date, "2026-12-20");
  const answer = answerOn(date);
  const others = loadDailyWords("en").map((w) => w.letters).filter((w) => w !== answer);
  const first = (await alice("/dailyword/api/day?lang=en")).body;
  assert.deepEqual([first.date, first.status, first.word, first.guesses], [date, "playing", null, []]);

  assert.equal((await alice(path, { lang: "en", date, guess: "abc" })).status, 400);
  assert.equal((await alice(path, { lang: "en", date, guess: "zzzzz" })).status, 400);
  assert.equal((await alice(path, { lang: "en", date: "2026-12-19", guess: answer })).status, 409);
  assert.equal((await alice(path, { lang: "en", date, guess: others[0].toLowerCase() })).status, 200);
  assert.equal((await alice(path, { lang: "en", date, guess: others[0] })).status, 400, "the same word twice");
  const waiting = (await bob("/dailyword/api/day?lang=en")).body;
  assert.deepEqual(waiting.others, [{ name: "alice", status: "playing", tries: 1, marks: null }], "no colours before bob is done");
  const won = (await alice(path, { lang: "en", date, guess: answer })).body;
  assert.equal(won.status, "won");
  assert.equal(won.guesses[1].marks, "ggggg");
  assert.ok(won.word);
  assert.equal((await alice(path, { lang: "en", date, guess: others[1] })).status, 409);

  let last;
  for (const guess of others.slice(0, 6)) last = (await bob(path, { lang: "en", date, guess })).body;
  assert.equal(last.status, "lost");
  assert.equal(last.others[0].marks[1], "ggggg");
  assert.ok(!JSON.stringify(last.others).includes(others[0]), "never the other's letters");
  assert.deepEqual((await alice("/api/overview")).body.games.dailyword, { today: { en: "won" } });

  // The next day: a new word; the streak waits for it, and ends after a missed day.
  now = new Date(2026, 11, 21, 8);
  const next = (await alice("/dailyword/api/day?lang=en")).body;
  assert.deepEqual([next.status, next.guesses.length, next.stats.streak], ["playing", 0, 1]);
  assert.deepEqual(next.stats.tries, [0, 1, 0, 0, 0, 0]);
  const again = (await alice(path, { lang: "en", date: "2026-12-21", guess: answerOn("2026-12-21") })).body;
  assert.equal(again.stats.streak, 2);
  now = new Date(2026, 11, 23, 8);
  assert.equal((await alice("/dailyword/api/day?lang=en")).body.stats.streak, 0);
});

test("stats: best score of any 2048 game, best time per minesweeper size", async (t) => {
  const { as } = await startApp(t);
  const alice = await as("alice");
  const { body: { play } } = await alice("/merge/api/new", {});
  let points = 0;
  for (let n = 0; n < 40; n += 1) {
    const moved = await alice(`/merge/api/plays/${play.id}`, { action: "move", direction: ["left", "up", "right", "down"][n % 4] });
    points = moved.body.play.points;
  }
  await alice("/merge/api/new", {});
  assert.ok(points > 0);
  assert.equal((await alice("/merge/api/current")).body.stats.bestScore, points, "the abandoned game counts");
  assert.deepEqual((await alice("/minesweeper/api/current")).body.stats.fastestByLevel, {});
});

test("a database from before the new games keeps every row and accepts them", async (t) => {
  const dbPath = await temporary(t);
  const first = createDatabase(dbPath);
  const { id } = ensureUser(first, "alice");
  first.close();
  // The table as it was, with its list of games.
  const old = new DatabaseSync(dbPath);
  old.exec(`
    DROP TABLE plays; DROP TABLE matches; DROP TABLE daily_words;
    CREATE TABLE plays (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      game TEXT NOT NULL CHECK(game IN ('wordsearch', 'crossword', 'hangman', 'tiles', 'tictactoe', 'numbers', 'darts')),
      lang TEXT CHECK(lang IN ('en', 'fr', 'es')),
      status TEXT NOT NULL DEFAULT 'playing' CHECK(status IN ('playing', 'won', 'lost', 'finished')),
      state TEXT NOT NULL,
      score INTEGER,
      elapsed_seconds INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      finished_at TEXT
    ) STRICT;
    CREATE INDEX plays_user_idx ON plays(user_id, game, status, updated_at);
  `);
  const add = (db, play, game) => db.prepare("INSERT INTO plays VALUES (?, ?, ?, 'en', 'won', '{}', 7, 42, 'a', 'b', 'c')").run(play, id, game);
  add(old, "one", "hangman");
  add(old, "two", "darts");
  assert.throws(() => add(old, "three", "merge"), /CHECK/);
  const before = old.prepare("SELECT * FROM plays ORDER BY id").all();
  old.close();

  for (let start = 0; start < 2; start += 1) {
    const database = createDatabase(dbPath);
    assert.deepEqual(database.prepare("SELECT * FROM plays WHERE id IN ('one', 'two') ORDER BY id").all(), before);
    add(database, `new${start}`, "merge");
    assert.throws(() => database.prepare("INSERT INTO plays VALUES ('x', 'nobody', 'merge', NULL, 'won', '{}', 0, 0, 'a', 'b', 'c')").run(), /FOREIGN KEY/);
    const indexes = database.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'plays'").all().map((r) => r.name);
    assert.ok(indexes.includes("plays_user_idx"));
    assert.equal(database.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    database.close();
  }
  const server = createApp({ dbPath });
  assert.ok(!server.metrics().some((line) => line.includes("darts")), "darts is no longer counted");
  server.emit("close");
});
