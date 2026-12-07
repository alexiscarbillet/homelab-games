// Games between two accounts (online) or on one device (local). The server owns the position:
// every move is checked with chess.js, replayed from the stored move list, and pushed to both
// players over Server-Sent Events (GET /api/events).
import { randomUUID } from "node:crypto";
import { Chess, DEFAULT_POSITION } from "chess.js";
import { HttpError, withTransaction } from "../http.js";

const UCI = /^[a-h][1-8][a-h][1-8][qrbn]?$/;
const FINISHED_SHOWN = 30;
const HEARTBEAT_MS = 25000;

function replay(row) {
  const game = new Chess(row.initial_fen);
  for (const move of JSON.parse(row.moves)) {
    game.move({ from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] });
  }
  return game;
}

function view(row, userId) {
  const game = replay(row);
  const moves = JSON.parse(row.moves);
  const you = row.mode === "local" ? "both"
    : row.white_id === userId ? "w" : row.black_id === userId ? "b" : null;
  return {
    id: row.id,
    mode: row.mode,
    white: { id: row.white_id, name: row.white_name },
    black: { id: row.black_id, name: row.black_name },
    you,
    initialFen: row.initial_fen,
    moves,
    san: game.history(),
    fen: row.fen,
    turn: game.turn(),
    check: game.inCheck(),
    lastMove: moves.at(-1) ?? null,
    status: row.status,
    result: row.result,
    termination: row.termination,
    drawOffer: row.draw_offer,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function ending(game) {
  if (game.isCheckmate()) return [game.turn() === "w" ? "0-1" : "1-0", "checkmate"];
  if (game.isStalemate()) return ["1/2-1/2", "stalemate"];
  if (game.isInsufficientMaterial()) return ["1/2-1/2", "insufficient material"];
  if (game.isThreefoldRepetition()) return ["1/2-1/2", "threefold repetition"];
  if (game.isDrawByFiftyMoves()) return ["1/2-1/2", "fifty-move rule"];
  return null;
}

export function createHub() {
  const clients = new Map();   // user id -> Set of responses
  const timer = setInterval(() => {
    for (const set of clients.values()) for (const response of set) response.write(": ping\n\n");
  }, HEARTBEAT_MS);
  timer.unref();
  return {
    subscribe(request, response, userId) {
      response.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Accel-Buffering": "no"
      });
      response.write("retry: 3000\n\n");
      if (!clients.has(userId)) clients.set(userId, new Set());
      clients.get(userId).add(response);
      request.on("close", () => {
        clients.get(userId)?.delete(response);
        if (clients.get(userId)?.size === 0) clients.delete(userId);
      });
    },
    send(row) {
      for (const userId of new Set([row.white_id, row.black_id])) {
        const data = `event: game\ndata: ${JSON.stringify(view(row, userId))}\n\n`;
        for (const response of clients.get(userId) ?? []) response.write(data);
      }
    },
    count() {
      let n = 0;
      for (const set of clients.values()) n += set.size;
      return n;
    },
    close() {
      clearInterval(timer);
      for (const set of clients.values()) for (const response of set) response.end();
      clients.clear();
    }
  };
}

function load(database, id, userId) {
  const row = database.prepare("SELECT * FROM chess_games WHERE id = ?").get(id);
  if (!row || (row.white_id !== userId && row.black_id !== userId)) {
    throw new HttpError(404, "Game not found.");
  }
  return row;
}

export function createGame(database, user, payload, clock) {
  const mode = payload.mode;
  if (mode !== "online" && mode !== "local") throw new HttpError(400, "mode must be online or local.");
  let white = user;
  let black = user;
  if (mode === "online") {
    const opponent = typeof payload.opponent === "string"
      ? database.prepare("SELECT id, username FROM users WHERE username = ?").get(payload.opponent.trim())
      : null;
    if (!opponent) throw new HttpError(400, "Choose an opponent from the list of players.");
    if (opponent.id === user.id) throw new HttpError(400, "Play yourself with a same-device game.");
    const color = payload.color === "random" || payload.color === undefined
      ? (Math.random() < 0.5 ? "white" : "black") : payload.color;
    if (color !== "white" && color !== "black") throw new HttpError(400, "color must be white, black or random.");
    [white, black] = color === "white" ? [user, opponent] : [opponent, user];
  }
  const id = randomUUID();
  const now = clock().toISOString();
  database.prepare(`
    INSERT INTO chess_games(id, mode, owner_id, white_id, black_id, white_name, black_name,
                      initial_fen, fen, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, mode, user.id, white.id, black.id, white.username, black.username,
    DEFAULT_POSITION, DEFAULT_POSITION, now, now);
  return database.prepare("SELECT * FROM chess_games WHERE id = ?").get(id);
}

export function listGames(database, userId) {
  const rows = database.prepare(`
    SELECT * FROM (
      SELECT * FROM chess_games WHERE (white_id = ? OR black_id = ?) AND status = 'active'
      UNION ALL
      SELECT * FROM (SELECT * FROM chess_games WHERE (white_id = ? OR black_id = ?) AND status = 'finished'
                     ORDER BY updated_at DESC LIMIT ${FINISHED_SHOWN})
    ) ORDER BY status, updated_at DESC
  `).all(userId, userId, userId, userId);
  return rows.map((row) => view(row, userId));
}

export function gameView(database, userId, id) {
  return view(load(database, id, userId), userId);
}

function save(database, row, changes, clock) {
  const next = { ...row, ...changes, updated_at: clock().toISOString() };
  database.prepare(`
    UPDATE chess_games SET moves = ?, fen = ?, status = ?, result = ?, termination = ?, draw_offer = ?,
                     updated_at = ?
    WHERE id = ?
  `).run(next.moves, next.fen, next.status, next.result, next.termination, next.draw_offer,
    next.updated_at, next.id);
  return next;
}

// The colour `user` acts for: their own online, the side to move (or `payload.color`) locally.
function actingColor(row, user, game, payload = {}) {
  if (row.mode === "local") return payload.color === "w" || payload.color === "b" ? payload.color : game.turn();
  return row.white_id === user.id ? "w" : "b";
}

export function playMove(database, user, id, payload, clock) {
  if (typeof payload.move !== "string" || !UCI.test(payload.move)) {
    throw new HttpError(400, "move must be a UCI move such as e2e4 or e7e8q.");
  }
  return withTransaction(database, () => {
    const row = load(database, id, user.id);
    if (row.status !== "active") throw new HttpError(409, "This game is over.");
    const moves = JSON.parse(row.moves);
    if (Number.isInteger(payload.ply) && payload.ply !== moves.length) {
      throw new HttpError(409, "The position changed; reload the game.");
    }
    const game = replay(row);
    if (actingColor(row, user, game) !== game.turn()) throw new HttpError(409, "It is not your move.");
    try {
      game.move({ from: payload.move.slice(0, 2), to: payload.move.slice(2, 4), promotion: payload.move[4] });
    } catch {
      throw new HttpError(400, "That move is not legal here.");
    }
    moves.push(payload.move);
    const end = ending(game);
    return save(database, row, {
      moves: JSON.stringify(moves),
      fen: game.fen(),
      status: end ? "finished" : "active",
      result: end?.[0] ?? null,
      termination: end?.[1] ?? null,
      draw_offer: null
    }, clock);
  });
}

export function resign(database, user, id, payload, clock) {
  return withTransaction(database, () => {
    const row = load(database, id, user.id);
    if (row.status !== "active") throw new HttpError(409, "This game is over.");
    const color = actingColor(row, user, replay(row), payload);
    return save(database, row, {
      status: "finished",
      result: color === "w" ? "0-1" : "1-0",
      termination: `${color === "w" ? "white" : "black"} resigned`,
      draw_offer: null
    }, clock);
  });
}

// action: offer | accept | decline (online); local games agree to a draw at once.
export function draw(database, user, id, payload, clock) {
  return withTransaction(database, () => {
    const row = load(database, id, user.id);
    if (row.status !== "active") throw new HttpError(409, "This game is over.");
    const agreed = { status: "finished", result: "1/2-1/2", termination: "draw agreed", draw_offer: null };
    if (row.mode === "local") return save(database, row, agreed, clock);
    const color = row.white_id === user.id ? "w" : "b";
    switch (payload.action) {
      case "offer":
        if (row.draw_offer && row.draw_offer !== color) return save(database, row, agreed, clock);
        return save(database, row, { draw_offer: color }, clock);
      case "accept":
        if (!row.draw_offer || row.draw_offer === color) throw new HttpError(409, "There is no draw offer to accept.");
        return save(database, row, agreed, clock);
      case "decline":
        return save(database, row, { draw_offer: null }, clock);
      default:
        throw new HttpError(400, "action must be offer, accept or decline.");
    }
  });
}

// Same-device games only, on one device: take back the last move.
export function undo(database, user, id, clock) {
  return withTransaction(database, () => {
    const row = load(database, id, user.id);
    if (row.mode !== "local") throw new HttpError(409, "Take-backs are for same-device games.");
    const moves = JSON.parse(row.moves);
    if (moves.length === 0) throw new HttpError(409, "No move to take back.");
    moves.pop();
    const game = replay({ ...row, moves: JSON.stringify(moves) });
    return save(database, row, {
      moves: JSON.stringify(moves), fen: game.fen(), status: "active", result: null, termination: null
    }, clock);
  });
}

export function deleteGame(database, user, id) {
  const row = load(database, id, user.id);
  if (row.mode !== "local") {
    throw new HttpError(409, "Online games are kept: they are both players' history.");
  }
  database.prepare("DELETE FROM chess_games WHERE id = ?").run(id);
}

export function viewFor(row, userId) {
  return view(row, userId);
}
