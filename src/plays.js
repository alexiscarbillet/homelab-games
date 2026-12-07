// The routes every "play" game shares (word search, crossword, hangman, word tiles,
// tic-tac-toe, number target, darts): a game is one row of the `plays` table, its state JSON is the server's copy, and
// the engine decides what the browser may see (engine.view) and what a move does (engine.act).
//
// Under /<game>/api/:
//   GET  /options        languages, themes, difficulties (engine.options)
//   GET  /current        your game in progress (or null) and your stats
//   POST /new            start a game (engine.create); a game left in progress counts as lost
//   GET  /plays/:id      one of your games
//   POST /plays/:id      a move: {action, ...} (engine.act), optional elapsedSeconds;
//                        {action: "give-up"} ends any game as lost
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { HttpError, gauges, readJson, routeId, sendJson, withTransaction } from "./http.js";

const PLAY = /^\/api\/plays\/([0-9a-f-]{36})$/;
const MAX_SECONDS = 7 * 24 * 3600;

export function playGame(engine, { database, clock, root }) {
  const started = { count: 0 };
  const file = (path) => resolve(root, path);

  function load(id, userId) {
    const row = database.prepare("SELECT * FROM plays WHERE id = ? AND user_id = ? AND game = ?").get(id, userId, engine.id);
    if (!row) throw new HttpError(404, "Game not found.");
    return row;
  }

  function view(row) {
    return {
      id: row.id,
      lang: row.lang,
      status: row.status,
      score: row.score,
      elapsedSeconds: row.elapsed_seconds,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      ...engine.view(JSON.parse(row.state), row.status, row.lang)
    };
  }

  function stats(userId) {
    const rows = database.prepare(`
      SELECT status, COUNT(*) AS n, MAX(score) AS best_score, MIN(elapsed_seconds) AS best_seconds
      FROM plays WHERE user_id = ? AND game = ? GROUP BY status
    `).all(userId, engine.id);
    const by = Object.fromEntries(rows.map((r) => [r.status, r]));
    return {
      played: rows.reduce((n, r) => n + (r.status === "playing" ? 0 : r.n), 0),
      won: by.won?.n ?? 0,
      lost: by.lost?.n ?? 0,
      finished: by.finished?.n ?? 0,
      playing: by.playing?.n ?? 0,
      bestScore: Math.max(by.won?.best_score ?? -Infinity, by.finished?.best_score ?? -Infinity, -Infinity),
      fastestSeconds: by.won?.best_seconds ?? null
    };
  }

  function elapsed(row, payload) {
    const value = payload.elapsedSeconds;
    if (value === undefined) return row.elapsed_seconds;
    if (!Number.isInteger(value) || value < 0) throw new HttpError(400, "elapsedSeconds must be a whole number.");
    return Math.min(MAX_SECONDS, Math.max(row.elapsed_seconds, value));
  }

  function create(user, payload) {
    const { lang = null, state } = engine.create(payload);
    const now = clock().toISOString();
    const id = randomUUID();
    withTransaction(database, () => {
      database.prepare(`
        UPDATE plays SET status = 'lost', updated_at = ?, finished_at = ?
        WHERE user_id = ? AND game = ? AND status = 'playing'
      `).run(now, now, user.id, engine.id);
      database.prepare(`
        INSERT INTO plays(id, user_id, game, lang, state, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(id, user.id, engine.id, lang, JSON.stringify(state), now, now);
    });
    started.count += 1;
    return load(id, user.id);
  }

  function act(user, id, payload) {
    return withTransaction(database, () => {
      const row = load(id, user.id);
      if (row.status !== "playing") throw new HttpError(409, "This game is over.");
      const state = JSON.parse(row.state);
      // "give-up" works for every game: it ends as lost and the view shows the answer.
      const result = payload.action === "give-up"
        ? { status: "lost" }
        : engine.act(state, payload, { lang: row.lang }) ?? {};
      const status = result.status ?? "playing";
      const now = clock().toISOString();
      database.prepare(`
        UPDATE plays SET state = ?, status = ?, score = ?, elapsed_seconds = ?, updated_at = ?, finished_at = ?
        WHERE id = ?
      `).run(JSON.stringify(state), status, result.score ?? row.score, elapsed(row, payload), now,
        status === "playing" ? null : now, id);
      return { row: load(id, user.id), reply: result.reply ?? null };
    });
  }

  return {
    id: engine.id,
    static: new Map([
      ["/", [file(`public/${engine.id}/index.html`), "text/html; charset=utf-8"]],
      ["/app.js", [file(`public/${engine.id}/app.js`), "text/javascript; charset=utf-8"]]
    ]),

    metrics: () => [],

    summary: stats,

    async api(request, response, url, user) {
      const { pathname } = url;
      const method = request.method;
      if (method === "GET" && pathname === "/api/options") return sendJson(response, 200, engine.options());
      if (method === "GET" && pathname === "/api/current") {
        const row = database.prepare(`
          SELECT * FROM plays WHERE user_id = ? AND game = ? AND status = 'playing' ORDER BY updated_at DESC LIMIT 1
        `).get(user.id, engine.id);
        return sendJson(response, 200, { play: row ? view(row) : null, stats: stats(user.id) });
      }
      if (method === "POST" && pathname === "/api/new") {
        return sendJson(response, 201, { play: view(create(user, await readJson(request))) });
      }
      const id = routeId(pathname, PLAY);
      if (id && method === "GET") return sendJson(response, 200, { play: view(load(id, user.id)) });
      if (id && method === "POST") {
        const { row, reply } = act(user, id, await readJson(request));
        return sendJson(response, 200, { play: view(row), reply });
      }
      return null;
    },

    startedSinceBoot: () => started.count
  };
}

// homelab_games_plays{game,status} and homelab_games_plays_started_total{game} for all play games.
export function playMetrics(database, games) {
  const rows = database.prepare("SELECT game, status, COUNT(*) AS n FROM plays GROUP BY game, status").all();
  return [
    ...gauges("games", [["plays", "Word and table games by game and status.",
      rows.map((r) => [{ game: r.game, status: r.status }, r.n])]]),
    ...gauges("games", [["plays_started_total", "Games started since the process started.",
      games.map((g) => [{ game: g.id }, g.startedSinceBoot()])]], "counter")
  ];
}

// Shared input checks for engines.
export function choice(value, allowed, name, fallback) {
  if (value === undefined && fallback !== undefined) return fallback;
  if (!allowed.includes(value)) throw new HttpError(400, `${name} must be one of: ${allowed.join(", ")}.`);
  return value;
}

export function shuffle(list, rand = Math.random) {
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}
