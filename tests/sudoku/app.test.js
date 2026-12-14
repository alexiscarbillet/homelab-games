import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createApp } from "../../src/app.js";
import { createDatabase, ensureUser } from "../../src/database.js";
import { RANKS, generate, random, rankOf, respects, solve } from "../../src/sudoku/sudoku.js";

// Traefik's passTLSClientCert header for a personal certificate (src/identity.js).
const CERT_HEADER = "X-Forwarded-Tls-Client-Cert-Info";
const certificate = (name, role = "member") => encodeURIComponent(`Subject="OU=${role},CN=${name}"`);
const { puzzles } = JSON.parse(readFileSync(new URL("../../data/sudoku/puzzles.json", import.meta.url), "utf8"));

async function startApp(t, users = ["alex", "sam"]) {
  const directory = await mkdtemp(join(tmpdir(), "homelab-sudoku-test-"));
  const dbPath = join(directory, "sudoku.sqlite");
  const database = createDatabase(dbPath);
  for (const username of users) ensureUser(database, username);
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

function client(baseUrl) {
  let who = null;
  const call = async (path, { method = "GET", body } = {}) => {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (who) headers[CERT_HEADER] = certificate(who);
    const response = await fetch(`${baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const type = response.headers.get("content-type") ?? "";
    return { status: response.status, headers: response.headers, body: type.includes("json") ? await response.json() : await response.text() };
  };
  // The first request with a certificate starts the account.
  call.login = (username) => {
    who = username;
    return call("/sudoku/api/me");
  };
  return call;
}

const board = (grid, extra = {}) => ({
  grid, notes: new Array(81).fill(0), elapsedSeconds: 0, mistakes: 0, hints: 0, ...extra
});

test("every puzzle has exactly one solution and the givens of its rank", () => {
  assert.equal(puzzles.length, 1800);
  for (const p of puzzles) {
    const givens = [...p.puzzle].filter((d) => d !== "0").length;
    assert.equal(givens, p.givens, `puzzle ${p.id}`);
    assert.equal(rankOf(givens), p.rank, `puzzle ${p.id}`);
    assert.ok(respects(p.puzzle, p.solution));
  }
  // Uniqueness of a sample (all 1800 take a few seconds; the generator checks every one).
  for (const p of puzzles.filter((_, i) => i % 25 === 0)) {
    const { count, solution } = solve(p.puzzle);
    assert.equal(count, 1, `puzzle ${p.id}`);
    assert.equal(solution, p.solution);
  }
});

test("the generator is deterministic and reaches every rank", () => {
  const a = generate(random(7), 30);
  const b = generate(random(7), 30);
  assert.deepEqual(a, b);
  assert.equal(solve(a.puzzle).count, 1);
  assert.deepEqual(RANKS.map((r) => puzzles.filter((p) => p.rank === r.id).length), [300, 300, 300, 300, 300, 300]);
  assert.equal(solve("11" + "0".repeat(79)).count, 0);
});

test("boards are saved per user and solving is decided by the server", async (t) => {
  const base = await startApp(t);
  const alex = client(base);
  const sam = client(base);
  assert.equal((await alex("/sudoku/api/ranks")).status, 401);
  await alex.login("alex");
  await sam.login("sam");

  const { ranks, inProgress } = (await alex("/sudoku/api/ranks")).body;
  assert.deepEqual(ranks.map((r) => [r.id, r.total, r.solved]), RANKS.map((r) => [r.id, 300, 0]));
  assert.deepEqual(inProgress, []);

  const id = (await alex("/sudoku/api/puzzles/next?rank=hard&after=0")).body.id;
  const { puzzle, progress } = (await alex(`/sudoku/api/puzzles/${id}`)).body;
  assert.equal(progress, null);
  assert.equal(puzzle.rank, "hard");

  // A half-filled board with notes.
  const half = [...puzzle.puzzle].map((d, i) => (d === "0" && i < 40 ? puzzle.solution[i] : d)).join("");
  const notes = new Array(81).fill(0);
  notes[80] = (1 << 3) | (1 << 7);
  const saved = (await alex(`/sudoku/api/puzzles/${id}/progress`, { method: "PUT", body: board(half, { notes, elapsedSeconds: 95, mistakes: 1 }) })).body.progress;
  assert.deepEqual([saved.status, saved.elapsedSeconds, saved.notes[80]], ["playing", 95, 136]);
  assert.equal((await alex(`/sudoku/api/puzzles/${id}`)).body.progress.grid, half);
  assert.equal((await alex("/sudoku/api/ranks")).body.inProgress[0].id, id);
  assert.equal((await sam(`/sudoku/api/puzzles/${id}`)).body.progress, null);

  // Givens cannot change; bad notes are refused.
  const given = puzzle.puzzle.search(/[1-9]/);
  const tampered = half.slice(0, given) + (half[given] === "1" ? "2" : "1") + half.slice(given + 1);
  assert.equal((await alex(`/sudoku/api/puzzles/${id}/progress`, { method: "PUT", body: board(tampered) })).status, 400);
  assert.equal((await alex(`/sudoku/api/puzzles/${id}/progress`, { method: "PUT", body: board(half, { notes: [1] }) })).status, 400);

  const done = (await alex(`/sudoku/api/puzzles/${id}/progress`, { method: "PUT", body: board(puzzle.solution, { elapsedSeconds: 300 }) })).body.progress;
  assert.deepEqual([done.status, done.solves, done.bestSeconds], ["solved", 1, 300]);
  assert.equal((await alex("/sudoku/api/puzzles?rank=hard&status=solved")).body.total, 1);
  assert.notEqual((await alex(`/sudoku/api/puzzles/next?rank=hard&after=0`)).body.id, id);

  // Restart keeps the record; a faster solve improves it.
  const again = (await alex(`/sudoku/api/puzzles/${id}/restart`, { method: "POST", body: {} })).body.progress;
  assert.deepEqual([again.status, again.grid, again.solves, again.bestSeconds], ["playing", puzzle.puzzle, 1, 300]);
  assert.equal((await alex("/sudoku/api/puzzles?rank=hard&status=solved")).body.total, 1, "still counted as solved");
  const faster = (await alex(`/sudoku/api/puzzles/${id}/progress`, { method: "PUT", body: board(puzzle.solution, { elapsedSeconds: 200 }) })).body.progress;
  assert.deepEqual([faster.solves, faster.bestSeconds], [2, 200]);

  assert.equal((await alex("/sudoku/api/puzzles/99999")).status, 404);
  assert.equal((await alex("/sudoku/api/puzzles?rank=nope")).status, 400);
});

test("settings, static files and metrics", async (t) => {
  const base = await startApp(t);
  const alex = client(base);
  await alex.login("alex");
  assert.deepEqual((await alex("/sudoku/api/me")).body.user.theme, "auto");
  const changed = (await alex("/sudoku/api/me/settings", { method: "PUT", body: { theme: "dark", showMistakes: false } })).body.user;
  assert.deepEqual([changed.theme, changed.showMistakes], ["dark", false]);
  const put = async (body) => (await alex("/sudoku/api/me/settings", { method: "PUT", body })).body.user.theme;
  assert.equal(await put({ showMistakes: true }), "dark");
  assert.equal(await put({ theme: "auto" }), "auto");
  assert.equal(await put({ showMistakes: false }), "auto");
  assert.equal((await alex("/sudoku/api/me/settings", { method: "PUT", body: { theme: "neon" } })).status, 400);
  const page = await alex("/sudoku/");
  assert.match(page.headers.get("content-security-policy"), /default-src 'self'/);
  assert.equal((await alex("/sudoku/app.js")).status, 200);
  const metrics = (await alex("/metrics")).body;
  assert.match(metrics, /^homelab_games_db_up 1$/m);
  assert.match(metrics, /^homelab_sudoku_puzzles 1800$/m);
  assert.match(metrics, /^homelab_sudoku_users 2$/m);
});

test("the page can be installed: its icon, manifest and images resolve", async (t) => {
  const base = await startApp(t);
  const page = await (await fetch(`${base}/`)).text();
  const linked = [...page.matchAll(/<link rel="(?:icon|apple-touch-icon|manifest)" href="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(linked.length, 3);
  const manifest = await (await fetch(`${base}/manifest.webmanifest`)).json();
  for (const path of [...linked, ...manifest.icons.map((icon) => icon.src)]) {
    const response = await fetch(`${base}${path}`);
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("content-type"), /^(image\/|application\/manifest\+json)/, path);
    await response.arrayBuffer();
  }
});

test("an older database keeps a chosen theme; the old default follows the device", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "games-theme-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "games.sqlite");
  const old = createDatabase(path);
  ensureUser(old, "alice");
  ensureUser(old, "bob");
  old.exec("UPDATE users SET theme = 'mint' WHERE username = 'bob'; ALTER TABLE users DROP COLUMN theme_auto");
  old.close();
  for (let start = 0; start < 2; start += 1) {
    const database = createDatabase(path);
    assert.equal(ensureUser(database, "alice").theme_auto, 1);
    assert.equal(ensureUser(database, "bob").theme_auto, 0);
    assert.equal(ensureUser(database, "bob").theme, "mint");
    database.close();
  }
});
