// Games between two accounts, each on their own device, live or hours apart. Any play engine
// with a `match` gets these routes under /<game>/api/ (chess has its own, older ones):
//   GET  /players          the other accounts
//   GET  /events           live updates (Server-Sent Events, event "match")
//   GET  /matches          your matches: all active ones, the last finished ones, your record
//   POST /matches          {opponent, first: me|them|random, ...the game's options}
//   GET  /matches/:id      one of your matches
//   POST /matches/:id      a move {action, version?, ...}; {action: "resign"} works for all
//
// engine.match, with side 0 the one that starts:
//   create(payload)           -> {lang?, state}
//   turn(state)               -> 0, 1, or null when both may act (placing ships)
//   act(state, side, payload) -> {over?: {winner: 0|1|null, reason?}, reply?}; changes state
//   view(state, side, over)   -> what that side may see
//   anytime(payload)          -> true for actions that change nothing and need no turn
import { randomUUID } from "node:crypto";
import { HttpError, readJson, routeId, sendJson, withTransaction } from "./http.js";

const MATCH = /^\/api\/matches\/([0-9a-f-]{36})$/;
const FINISHED_SHOWN = 10;

export function matchRoutes(engine, { database, clock, hub }) {
  const { match } = engine;

  function view(row, userId) {
    const side = row.p0_id === userId ? 0 : 1;
    const state = JSON.parse(row.state);
    const over = row.status === "finished";
    const turn = over ? null : match.turn(state);
    return {
      id: row.id, game: engine.id, kind: "match", lang: row.lang, you: side,
      opponent: side === 0 ? row.p1_name : row.p0_name,
      yourTurn: !over && (turn === null || turn === side),
      // The same words as a game against the computer: playing, won, lost, finished (a draw).
      status: !over ? "playing" : row.winner === null ? "finished" : row.winner === side ? "won" : "lost",
      winner: row.winner, termination: row.termination, version: row.version,
      createdAt: row.created_at, updatedAt: row.updated_at,
      ...match.view(state, side, over)
    };
  }

  function load(id, userId) {
    const row = database.prepare("SELECT * FROM matches WHERE id = ? AND game = ?").get(id, engine.id);
    if (!row || (row.p0_id !== userId && row.p1_id !== userId)) throw new HttpError(404, "Game not found.");
    return row;
  }

  function publish(row) {
    for (const id of [row.p0_id, row.p1_id]) hub.send(id, "match", view(row, id));
    return row;
  }

  function create(user, payload) {
    const opponent = typeof payload.opponent === "string"
      ? database.prepare("SELECT id, username FROM users WHERE username = ?").get(payload.opponent.trim()) : null;
    if (!opponent) throw new HttpError(400, "Choose an opponent from the list of players.");
    if (opponent.id === user.id) throw new HttpError(400, "Choose someone else as your opponent.");
    const first = payload.first ?? "random";
    if (!["me", "them", "random"].includes(first)) throw new HttpError(400, "first must be me, them or random.");
    const start = first === "me" || (first === "random" && Math.random() < 0.5);
    const [p0, p1] = start ? [user, opponent] : [opponent, user];
    const { lang = null, state } = match.create(payload);
    const id = randomUUID();
    const now = clock().toISOString();
    database.prepare(`
      INSERT INTO matches(id, game, lang, p0_id, p1_id, p0_name, p1_name, state, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, engine.id, lang, p0.id, p1.id, p0.username, p1.username, JSON.stringify(state), now, now);
    return publish(load(id, user.id));
  }

  function act(user, id, payload) {
    const result = withTransaction(database, () => {
      const row = load(id, user.id);
      const side = row.p0_id === user.id ? 0 : 1;
      if (row.status !== "active") throw new HttpError(409, "This game is over.");
      const state = JSON.parse(row.state);
      if (match.anytime?.(payload)) return { row, reply: match.act(state, side, payload).reply ?? null, changed: false };
      if (payload.version !== undefined && payload.version !== row.version) {
        throw new HttpError(409, "The game moved on; the page shows the latest position.");
      }
      let over;
      let reply = null;
      if (payload.action === "resign") over = { winner: 1 - side, reason: "resigned" };
      else {
        const turn = match.turn(state);
        if (turn !== null && turn !== side) throw new HttpError(409, "It is not your turn.");
        ({ over, reply = null } = match.act(state, side, payload));
      }
      database.prepare(`
        UPDATE matches SET state = ?, status = ?, winner = ?, termination = ?, version = version + 1, updated_at = ?
        WHERE id = ?
      `).run(JSON.stringify(state), over ? "finished" : "active", over?.winner ?? null, over?.reason ?? null,
        clock().toISOString(), id);
      return { row: load(id, user.id), reply, changed: true };
    });
    if (result.changed) publish(result.row);
    return result;
  }

  function list(userId) {
    const mine = "game = ? AND (p0_id = ? OR p1_id = ?)";
    const active = database.prepare(`SELECT * FROM matches WHERE ${mine} AND status = 'active' ORDER BY updated_at DESC`)
      .all(engine.id, userId, userId);
    const finished = database.prepare(`
      SELECT * FROM matches WHERE ${mine} AND status = 'finished' ORDER BY updated_at DESC LIMIT ${FINISHED_SHOWN}
    `).all(engine.id, userId, userId);
    return [...active, ...finished].map((row) => view(row, userId));
  }

  function record(userId) {
    const row = database.prepare(`
      SELECT COUNT(*) AS played,
             COALESCE(SUM(winner IS NULL), 0) AS drawn,
             COALESCE(SUM((winner = 0 AND p0_id = ?) OR (winner = 1 AND p1_id = ?)), 0) AS won
      FROM matches WHERE game = ? AND (p0_id = ? OR p1_id = ?) AND status = 'finished'
    `).get(userId, userId, engine.id, userId, userId);
    return { won: row.won, drawn: row.drawn, lost: row.played - row.won - row.drawn };
  }

  return {
    summary(userId) {
      const rows = database.prepare(`
        SELECT * FROM matches WHERE game = ? AND (p0_id = ? OR p1_id = ?) AND status = 'active'
      `).all(engine.id, userId, userId);
      const yours = rows.filter((row) => {
        const turn = match.turn(JSON.parse(row.state));
        return turn === null || (turn === 0 ? row.p0_id : row.p1_id) === userId;
      });
      return { active: rows.length, yourTurn: yours.length };
    },

    async api(request, response, { pathname }, user) {
      const { method } = request;
      if (method === "GET" && pathname === "/api/players") {
        const players = database.prepare("SELECT username FROM users WHERE id != ? ORDER BY username").all(user.id);
        return sendJson(response, 200, { players: players.map((p) => p.username) });
      }
      if (method === "GET" && pathname === "/api/events") return hub.subscribe(request, response, user.id);
      if (method === "GET" && pathname === "/api/matches") {
        return sendJson(response, 200, { matches: list(user.id), record: record(user.id) });
      }
      if (method === "POST" && pathname === "/api/matches") {
        return sendJson(response, 201, { match: view(create(user, await readJson(request)), user.id) });
      }
      const id = routeId(pathname, MATCH);
      if (id && method === "GET") return sendJson(response, 200, { match: view(load(id, user.id), user.id) });
      if (id && method === "POST") {
        const { row, reply } = act(user, id, await readJson(request));
        return sendJson(response, 200, { match: view(row, user.id), reply });
      }
      return null;
    }
  };
}
