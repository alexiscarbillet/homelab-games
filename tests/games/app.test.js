import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createApp } from "../../src/app.js";
import { createDatabase, ensureUser } from "../../src/database.js";

// Traefik's passTLSClientCert header for a personal certificate (src/identity.js).
const CERT_HEADER = "X-Forwarded-Tls-Client-Cert-Info";
const certificate = (name, role = "member") => encodeURIComponent(`Subject="OU=${role},CN=${name}"`);
const PLAY_GAMES = ["wordsearch", "crossword", "hangman", "tiles", "tictactoe", "numbers", "fourinarow", "checkers", "reversi",
  "seabattle", "crazyeights", "rami", "quickeye", "minesweeper", "merge", "nonogram", "solitaire", "matching", "vocabquiz", "flashcards"];

async function startApp(t) {
  const directory = await mkdtemp(join(tmpdir(), "homelab-games-test-"));
  const dbPath = join(directory, "games.sqlite");
  const database = createDatabase(dbPath);
  for (const username of ["alex", "sam"]) ensureUser(database, username);
  database.close();
  const server = createApp({ dbPath, env: { IDENTITY_REQUIRED: "true" } });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await rm(directory, { recursive: true, force: true });
  });
  return `http://127.0.0.1:${server.address().port}`;
}

function client(base) {
  let who = null;
  const call = async (path, { method = "GET", body } = {}) => {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (who) headers[CERT_HEADER] = certificate(who);
    const response = await fetch(`${base}${path}`, { method, headers, redirect: "manual", body: body === undefined ? undefined : JSON.stringify(body) });
    const type = response.headers.get("content-type") ?? "";
    return { status: response.status, headers: response.headers, body: type.includes("json") ? await response.json() : await response.text() };
  };
  // The first request with a certificate starts the account.
  call.login = (username) => {
    who = username;
    return call("/api/me");
  };
  return call;
}

test("one sign-in for every game, landing page and static files", async (t) => {
  const base = await startApp(t);
  const alex = client(base);
  const landing = await alex("/");
  assert.equal(landing.status, 200);
  assert.match(landing.body, /homelab <strong>games<\/strong>/);
  assert.match(landing.headers.get("content-security-policy"), /script-src 'self'/);
  for (const path of ["/landing.js", "/common.js", "/common.css", "/rules.js", "/versus.js", "/favicon.svg"]) {
    assert.equal((await alex(path)).status, 200, path);
  }
  assert.equal((await alex("/api/overview")).status, 401);
  assert.equal((await alex("/hangman/api/current")).status, 401);
  assert.equal((await alex("/nope/")).status, 404);

  // The certificate works on every game's page.
  assert.equal((await alex.login("alex")).status, 200);
  assert.equal((await alex("/sudoku/api/me")).body.user.username, "alex");
  const overview = await alex("/api/overview");
  assert.equal(overview.status, 200);
  assert.deepEqual(Object.keys(overview.body.games).sort(), ["chess", "sudoku", "dailyword", ...PLAY_GAMES].sort());
  assert.equal((await alex("/chess/api/me")).body.user.username, "alex");

  assert.equal((await alex("/darts/")).status, 404, "darts was removed");
  for (const game of [...PLAY_GAMES, "dailyword"]) {
    const redirect = await alex(`/${game}`);
    assert.equal(redirect.status, 308, game);
    assert.equal(redirect.headers.get("location"), `/${game}/`);
    assert.equal((await alex(`/${game}/`)).status, 200, game);
    assert.equal((await alex(`/${game}/app.js`)).status, 200, game);
    assert.equal((await alex(`/${game}/api/options`)).status, 200, game);
  }

  // Settings: theme for the site and sudoku, board theme for chess, through any prefix.
  const settings = await alex("/tiles/api/me/settings", { method: "PUT", body: { theme: "dark", boardTheme: "ice" } });
  assert.equal(settings.body.user.theme, "dark");
  assert.equal(settings.body.user.boardTheme, "ice");
  assert.equal((await alex("/api/me/settings", { method: "PUT", body: { theme: "neon" } })).status, 400);
});

test("play games: create, move, give up, stats and privacy", async (t) => {
  const base = await startApp(t);
  const alex = client(base);
  const sam = client(base);
  await alex.login("alex");
  await sam.login("sam");

  const starts = {
    wordsearch: { lang: "es", theme: "food", difficulty: "easy" },
    crossword: { lang: "fr", theme: "mixed", difficulty: "easy" },
    hangman: { lang: "en", theme: "sports" },
    tiles: { lang: "en", difficulty: "easy" },
    tictactoe: { mode: "computer", difficulty: "easy" },
    numbers: { large: 2, seconds: 0 },
    fourinarow: { difficulty: "easy", first: "computer" },
    checkers: { mode: "local" },
    reversi: { difficulty: "hard" },
    seabattle: { difficulty: "medium" },
    crazyeights: { difficulty: "hard", first: "computer" },
    rami: { difficulty: "easy" },
    quickeye: { level: "short" },
    minesweeper: { level: "medium" },
    merge: {},
    nonogram: { kind: "picture" },
    solitaire: { draw: 3 },
    matching: { from: "en", to: "ru", theme: "animals", difficulty: "easy" },
    vocabquiz: { from: "fr", to: "it", theme: "mixed" },
    flashcards: { from: "it", to: "es", theme: "food", difficulty: "easy" }
  };
  const ids = {};
  for (const [game, body] of Object.entries(starts)) {
    const created = await alex(`/${game}/api/new`, { method: "POST", body });
    assert.equal(created.status, 201, `${game}: ${JSON.stringify(created.body)}`);
    assert.equal(created.body.play.status, "playing");
    ids[game] = created.body.play.id;
    const current = await alex(`/${game}/api/current`);
    assert.equal(current.body.play.id, ids[game], game);
    // Another account cannot see or play it.
    assert.equal((await sam(`/${game}/api/plays/${ids[game]}`)).status, 404, game);
    assert.equal((await sam(`/${game}/api/plays/${ids[game]}`, { method: "POST", body: { action: "give-up" } })).status, 404, game);
  }

  // The hidden word and the tile bag never reach the browser.
  const hang = (await alex(`/hangman/api/plays/${ids.hangman}`)).body.play;
  assert.equal(hang.word, null);
  assert.equal(hang.clue, null);
  const tilePlay = (await alex(`/tiles/api/plays/${ids.tiles}`)).body.play;
  assert.equal(tilePlay.rack.length, 7);
  assert.equal(tilePlay.computerRack, null);
  assert.equal(typeof tilePlay.bag, "number");
  const crosswordPlay = (await alex(`/crossword/api/plays/${ids.crossword}`)).body.play;
  assert.ok(crosswordPlay.clues.every((c) => c.word === undefined), "crossword answers hidden");

  // Moves.
  const guess = await alex(`/hangman/api/plays/${ids.hangman}`, { method: "POST", body: { action: "guess", letter: "e" } });
  assert.equal(guess.status, 200);
  assert.deepEqual(guess.body.play.guessed, ["E"]);
  assert.equal((await alex(`/hangman/api/plays/${ids.hangman}`, { method: "POST", body: { action: "guess", letter: "ab" } })).status, 400);
  const hint = await alex(`/tiles/api/plays/${ids.tiles}`, { method: "POST", body: { action: "hint" } });
  assert.ok(hint.body.reply.tiles.length >= 2);
  const played = await alex(`/tiles/api/plays/${ids.tiles}`, { method: "POST", body: { action: "play", tiles: hint.body.reply.tiles } });
  assert.equal(played.status, 200);
  assert.equal(played.body.play.scores.you, hint.body.reply.score);
  const badPlay = await alex(`/tiles/api/plays/${ids.tiles}`, { method: "POST", body: { action: "play", tiles: [{ r: 0, c: 0, letter: "Q" }] } });
  assert.equal(badPlay.status, 400);
  const ttt = await alex(`/tictactoe/api/plays/${ids.tictactoe}`, { method: "POST", body: { action: "move", cell: 4 } });
  assert.equal(ttt.body.play.board.split("").filter((c) => c !== ".").length, 2, "the computer replied");
  const num = (await alex(`/numbers/api/plays/${ids.numbers}`)).body.play;
  const answer = await alex(`/numbers/api/plays/${ids.numbers}`, { method: "POST", body: { action: "answer", steps: [], value: num.numbers[0] } });
  assert.notEqual(answer.body.play.status, "playing");
  assert.ok(answer.body.play.solution, "the solver's answer is shown afterwards");
  assert.equal((await alex(`/numbers/api/plays/${ids.numbers}`, { method: "POST", body: { action: "answer", steps: [] } })).status, 409);

  // Giving up shows the answers; starting a new game counts the old one as lost.
  const given = await alex(`/wordsearch/api/plays/${ids.wordsearch}`, { method: "POST", body: { action: "give-up", elapsedSeconds: 12 } });
  assert.equal(given.body.play.status, "lost");
  assert.equal(given.body.play.elapsedSeconds, 12);
  assert.ok(given.body.play.solution.length > 0);
  await alex("/crossword/api/new", { method: "POST", body: { lang: "en" } });
  assert.equal((await alex(`/crossword/api/plays/${ids.crossword}`)).body.play.status, "lost");
  const stats = (await alex("/crossword/api/current")).body.stats;
  assert.equal(stats.lost, 1);
  assert.equal(stats.playing, 1);

  const metrics = await alex("/metrics");
  assert.match(metrics.body, /^homelab_games_db_up 1$/m);
  assert.match(metrics.body, /^homelab_games_plays\{game="wordsearch",status="lost"\} 1$/m);
  assert.match(metrics.body, /^homelab_games_dictionaries_loaded 1$/m);
  assert.match(metrics.body, /^homelab_chess_puzzles 5000$/m);
  assert.match(metrics.body, /^homelab_sudoku_puzzles 1800$/m);
});
