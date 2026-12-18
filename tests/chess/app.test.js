import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createApp } from "../../src/app.js";
import { PIECE_SETS, createDatabase, ensureUser } from "../../src/database.js";

// Traefik's passTLSClientCert header for a personal certificate (src/identity.js).
const CERT_HEADER = "X-Forwarded-Tls-Client-Cert-Info";
const certificate = (name, role = "member") => encodeURIComponent(`Subject="OU=${role},CN=${name}"`);

async function startApp(t, users = ["alex", "sam"]) {
  const directory = await mkdtemp(join(tmpdir(), "homelab-chess-test-"));
  const dbPath = join(directory, "chess.sqlite");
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
    const response = await fetch(`${baseUrl}${path}`, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body)
    });
    const type = response.headers.get("content-type") ?? "";
    return { status: response.status, headers: response.headers, body: type.includes("json") ? await response.json() : await response.text() };
  };
  // The first request with a certificate starts the account.
  call.login = (username) => {
    who = username;
    return call("/chess/api/me");
  };
  call.headers = () => ({ [CERT_HEADER]: certificate(who) });
  return call;
}

async function readEvent(reader, decoder, buffer = { text: "" }) {
  for (;;) {
    const end = buffer.text.indexOf("\n\n");
    if (end >= 0) {
      const block = buffer.text.slice(0, end);
      buffer.text = buffer.text.slice(end + 2);
      const data = block.split("\n").find((line) => line.startsWith("data: "));
      if (data) return JSON.parse(data.slice(6));
      continue;
    }
    const { value, done } = await reader.read();
    if (done) throw new Error("stream ended");
    buffer.text += decoder.decode(value, { stream: true });
  }
}

test("sign in, settings and the static app", async (t) => {
  const base = await startApp(t);
  const alex = client(base);
  assert.equal((await alex("/chess/api/me")).status, 401);
  assert.equal((await alex("/chess/api/categories")).status, 401);
  assert.equal((await alex.login("alex")).status, 200);
  const me = await alex("/chess/api/me");
  assert.equal(me.body.user.boardTheme, "brown");
  assert.equal((await alex("/chess/api/me/settings", { method: "PUT", body: { boardTheme: "nope" } })).status, 400);
  const changed = await alex("/chess/api/me/settings", { method: "PUT", body: { boardTheme: "blue" } });
  assert.equal(changed.body.user.boardTheme, "blue");
  // Piece sets: cburnett by default, one of PIECE_SETS, the board theme kept; each set's CSS served.
  assert.equal(me.body.user.pieceSet, "cburnett");
  assert.equal((await alex("/chess/api/me/settings", { method: "PUT", body: { pieceSet: "nope" } })).status, 400);
  const pieces = await alex("/chess/api/me/settings", { method: "PUT", body: { pieceSet: "merida" } });
  assert.equal(pieces.body.user.pieceSet, "merida");
  assert.equal(pieces.body.user.boardTheme, "blue");
  assert.equal((await alex("/chess/api/me")).body.user.pieceSet, "merida");
  for (const set of PIECE_SETS.slice(1)) {
    const css = await fetch(`${base}/chess/pieces/${set}.css`);
    assert.equal(css.status, 200, set);
    assert.equal((await css.text()).match(/\.cg-wrap piece\.\w+\.(white|black) \{/g).length, 12, set);
  }
  const previews = await (await fetch(`${base}/chess/pieces/previews.css`)).text();
  for (const set of PIECE_SETS) assert.match(previews, new RegExp(`data-pieces="${set}"`));
  assert.deepEqual((await alex("/chess/api/players")).body.players, ["sam"]);

  const page = await alex("/chess/");
  assert.match(page.headers.get("content-security-policy"), /script-src 'self'/);
  for (const path of ["/chess/app.js", "/chess/trainer.js", "/chess/vendor/chess.js", "/chess/vendor/chessground.js", "/chess/vendor/chessground.cburnett.css"]) {
    assert.equal((await alex(path)).status, 200, path);
  }
  const bad = client(base);
  assert.equal((await bad("/chess/api/me")).status, 401);
});

test("puzzle progress is remembered per user", async (t) => {
  const base = await startApp(t);
  const alex = client(base);
  const sam = client(base);
  await alex.login("alex");
  await sam.login("sam");

  const categories = (await alex("/chess/api/categories")).body.categories;
  assert.deepEqual(categories.find((c) => c.id === "mate-in-1"), { id: "mate-in-1", label: "Mate in one", total: 600, solved: 0, failed: 0 });

  const first = (await alex("/chess/api/puzzles?category=mate-in-1&limit=3")).body;
  assert.equal(first.total, 600);
  assert.equal(first.items.length, 3);
  const [a, b] = first.items.map((p) => p.id);
  const puzzle = (await alex(`/chess/api/puzzles/${a}`)).body;
  assert.equal(puzzle.puzzle.category, "mate-in-1");
  assert.equal(puzzle.progress.status, "unseen");

  assert.equal((await alex(`/chess/api/puzzles/${a}`, { method: "POST", body: { solved: true } })).body.progress.status, "solved");
  assert.equal((await alex(`/chess/api/puzzles/${b}`, { method: "POST", body: { solved: false } })).body.progress.status, "failed");
  // A later failure keeps a solved puzzle solved.
  const again = (await alex(`/chess/api/puzzles/${a}`, { method: "POST", body: { solved: false } })).body.progress;
  assert.deepEqual([again.status, again.attempts, again.solves], ["solved", 2, 1]);

  const counts = (await alex("/chess/api/categories")).body.categories.find((c) => c.id === "mate-in-1");
  assert.deepEqual([counts.solved, counts.failed], [1, 1]);
  assert.equal((await alex("/chess/api/puzzles?category=mate-in-1&status=solved")).body.total, 1);
  assert.equal((await alex("/chess/api/puzzles?category=mate-in-1&status=unsolved")).body.total, 599);
  assert.equal((await alex(`/chess/api/puzzles/next?category=mate-in-1&after=0`)).body.id, b);
  assert.equal((await sam("/chess/api/puzzles?category=mate-in-1&status=solved")).body.total, 0);

  assert.equal((await alex("/chess/api/puzzles/99999")).status, 404);
  assert.equal((await alex("/chess/api/puzzles?category=nope")).status, 400);
  assert.equal((await alex("/chess/api/progress/reset", { method: "POST", body: { category: "mate-in-1" } })).body.reset, 2);
});

test("an online game: turns, live updates, checkmate", async (t) => {
  const base = await startApp(t);
  const alex = client(base);
  const sam = client(base);
  await alex.login("alex");
  await sam.login("sam");

  const controller = new AbortController();
  t.after(() => controller.abort());
  const stream = await fetch(`${base}/chess/api/events`, { headers: sam.headers(), signal: controller.signal });
  assert.equal(stream.headers.get("content-type"), "text/event-stream; charset=utf-8");
  const reader = stream.body.getReader();
  const decoder = new TextDecoder();
  const buffer = { text: "" };

  const created = await alex("/chess/api/games", { method: "POST", body: { mode: "online", opponent: "sam", color: "white" } });
  assert.equal(created.status, 201);
  const id = created.body.game.id;
  assert.equal(created.body.game.you, "w");
  assert.equal((await readEvent(reader, decoder, buffer)).id, id);

  assert.equal((await sam(`/chess/api/games/${id}/move`, { method: "POST", body: { move: "e7e5" } })).status, 409);
  assert.equal((await alex(`/chess/api/games/${id}/move`, { method: "POST", body: { move: "e2e5" } })).status, 400);
  // Fool's mate, white losing.
  for (const [player, move, ply] of [[alex, "f2f3", 0], [sam, "e7e5", 1], [alex, "g2g4", 2], [sam, "d8h4", 3]]) {
    const result = await player(`/chess/api/games/${id}/move`, { method: "POST", body: { move, ply } });
    assert.equal(result.status, 200, move);
    assert.deepEqual((await readEvent(reader, decoder, buffer)).moves.at(-1), move);
  }
  const game = (await alex(`/chess/api/games/${id}`)).body.game;
  assert.deepEqual([game.status, game.result, game.termination], ["finished", "0-1", "checkmate"]);
  assert.deepEqual(game.san, ["f3", "e5", "g4", "Qh4#"]);
  assert.equal((await alex(`/chess/api/games/${id}/move`, { method: "POST", body: { move: "a2a3" } })).status, 409);
  assert.equal((await alex(`/chess/api/games/${id}`, { method: "DELETE" })).status, 409);

  const outsider = client(base);
  assert.equal((await outsider(`/chess/api/games/${id}`)).status, 401);
});

test("draw offers, resignation and same-device games", async (t) => {
  const base = await startApp(t);
  const alex = client(base);
  const sam = client(base);
  await alex.login("alex");
  await sam.login("sam");

  const online = (await alex("/chess/api/games", { method: "POST", body: { mode: "online", opponent: "sam", color: "black" } })).body.game;
  assert.equal(online.black.name, "alex");
  assert.equal((await alex(`/chess/api/games/${online.id}/draw`, { method: "POST", body: { action: "offer" } })).body.game.drawOffer, "b");
  assert.equal((await alex(`/chess/api/games/${online.id}/draw`, { method: "POST", body: { action: "accept" } })).status, 409);
  const drawn = (await sam(`/chess/api/games/${online.id}/draw`, { method: "POST", body: { action: "accept" } })).body.game;
  assert.deepEqual([drawn.result, drawn.termination], ["1/2-1/2", "draw agreed"]);

  const local = (await alex("/chess/api/games", { method: "POST", body: { mode: "local" } })).body.game;
  assert.equal(local.you, "both");
  await alex(`/chess/api/games/${local.id}/move`, { method: "POST", body: { move: "e2e4" } });
  const second = (await alex(`/chess/api/games/${local.id}/move`, { method: "POST", body: { move: "e7e5" } })).body.game;
  assert.deepEqual(second.san, ["e4", "e5"]);
  assert.deepEqual((await alex(`/chess/api/games/${local.id}/undo`, { method: "POST", body: {} })).body.game.san, ["e4"]);
  assert.equal((await sam(`/chess/api/games/${local.id}`)).status, 404);
  const resigned = (await alex(`/chess/api/games/${local.id}/resign`, { method: "POST", body: { color: "b" } })).body.game;
  assert.deepEqual([resigned.result, resigned.termination], ["1-0", "black resigned"]);

  const list = (await alex("/chess/api/games")).body.games;
  assert.equal(list.length, 2);
  assert.equal((await alex(`/chess/api/games/${local.id}`, { method: "DELETE" })).status, 200);
  assert.equal((await alex("/chess/api/games", { method: "POST", body: { mode: "online", opponent: "alex" } })).status, 400);
});

test("metrics", async (t) => {
  const base = await startApp(t);
  const alex = client(base);
  await alex.login("alex");
  await alex("/chess/api/games", { method: "POST", body: { mode: "local" } });
  const text = (await alex("/metrics")).body;
  assert.match(text, /^homelab_games_db_up 1$/m);
  assert.match(text, /^homelab_chess_users 2$/m);
  assert.match(text, /^homelab_chess_puzzles 5000$/m);
  assert.match(text, /^homelab_chess_games\{mode="local",status="active"\} 1$/m);
  assert.match(text, /^# TYPE homelab_chess_moves_total counter$/m);
});

test("an older database gets the default piece set", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "games-pieces-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "games.sqlite");
  const old = createDatabase(path);
  ensureUser(old, "alice");
  old.exec("ALTER TABLE users DROP COLUMN piece_set");
  old.close();
  for (let start = 0; start < 2; start += 1) {
    const database = createDatabase(path);
    assert.equal(ensureUser(database, "alice").piece_set, "cburnett");
    database.close();
  }
});
