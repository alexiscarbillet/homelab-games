import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { hashPassword, normalizeUsername, validatePassword } from "./passwords.js";

// theme: the site and word games (and sudoku); board_theme: the chess board squares.
export const THEMES = ["light", "dark", "paper", "mint"];
export const BOARD_THEMES = ["brown", "green", "blue", "gray", "purple", "ice"];
// Games kept in the generic `plays` table (one row per game played).
export const PLAY_GAMES = ["wordsearch", "crossword", "hangman", "tiles", "tictactoe", "numbers", "darts"];

export function defaultDatabasePath() {
  return process.env.DB_PATH || join(process.cwd(), "data", "games.sqlite");
}

export function createDatabase(dbPath = defaultDatabasePath()) {
  if (dbPath !== ":memory:") {
    mkdirSync(dirname(resolve(dbPath)), { recursive: true });
  }

  const database = new DatabaseSync(dbPath);
  const list = (values) => values.map((v) => `'${v}'`).join(", ");
  database.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL COLLATE NOCASE UNIQUE,
      password_hash TEXT NOT NULL,
      theme TEXT NOT NULL DEFAULT 'light' CHECK(theme IN (${list(THEMES)})),
      show_mistakes INTEGER NOT NULL DEFAULT 1 CHECK(show_mistakes IN (0, 1)),
      board_theme TEXT NOT NULL DEFAULT 'brown' CHECK(board_theme IN (${list(BOARD_THEMES)})),
      created_at TEXT NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    ) STRICT;

    -- Chess: one row per user and puzzle tried. solved_at: first solve (kept when a later try fails).
    CREATE TABLE IF NOT EXISTS chess_puzzle_progress (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      puzzle_id INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      solves INTEGER NOT NULL DEFAULT 0,
      last_result TEXT NOT NULL CHECK(last_result IN ('solved', 'failed')),
      solved_at TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, puzzle_id)
    ) STRICT, WITHOUT ROWID;

    -- Chess games. mode 'online': two accounts, each moves its own colour. mode 'local': one
    -- account plays both sides on one device (white_id = black_id = owner). moves: JSON array of
    -- UCI strings.
    CREATE TABLE IF NOT EXISTS chess_games (
      id TEXT PRIMARY KEY,
      mode TEXT NOT NULL CHECK(mode IN ('online', 'local')),
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      white_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      black_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      white_name TEXT NOT NULL,
      black_name TEXT NOT NULL,
      initial_fen TEXT NOT NULL,
      moves TEXT NOT NULL DEFAULT '[]',
      fen TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'finished')),
      result TEXT CHECK(result IN ('1-0', '0-1', '1/2-1/2')),
      termination TEXT,
      draw_offer TEXT CHECK(draw_offer IN ('w', 'b')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    ) STRICT;

    -- Sudoku: one row per user and puzzle opened. grid: the board as the player left it (81
    -- digits, 0 empty); notes: JSON array of 81 pencil-mark bitmasks (bit n = digit n). A solved
    -- puzzle that is restarted goes back to 'playing' and keeps solves and best_seconds.
    CREATE TABLE IF NOT EXISTS sudoku_progress (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      puzzle_id INTEGER NOT NULL,
      grid TEXT NOT NULL CHECK(length(grid) = 81),
      notes TEXT NOT NULL DEFAULT '[]',
      elapsed_seconds INTEGER NOT NULL DEFAULT 0,
      mistakes INTEGER NOT NULL DEFAULT 0,
      hints INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'playing' CHECK(status IN ('playing', 'solved')),
      solves INTEGER NOT NULL DEFAULT 0,
      best_seconds INTEGER,
      started_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      solved_at TEXT,
      PRIMARY KEY (user_id, puzzle_id)
    ) STRICT, WITHOUT ROWID;

    -- Word search, crossword, hangman, word tiles, tic-tac-toe, number target and darts: one row
    -- per game played.
    -- state: the whole game as JSON (the server's copy: hidden word, tile bag, computer rack...).
    -- lang: the word games' language (NULL for the others). status 'playing' until won, lost or
    -- finished (a draw, or a finished word-tiles game: score says by how much).
    CREATE TABLE IF NOT EXISTS plays (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      game TEXT NOT NULL CHECK(game IN (${list(PLAY_GAMES)})),
      lang TEXT CHECK(lang IN ('en', 'fr', 'es')),
      status TEXT NOT NULL DEFAULT 'playing' CHECK(status IN ('playing', 'won', 'lost', 'finished')),
      state TEXT NOT NULL,
      score INTEGER,
      elapsed_seconds INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      finished_at TEXT
    ) STRICT;

    CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions(expires_at);
    CREATE INDEX IF NOT EXISTS chess_games_white_idx ON chess_games(white_id, status, updated_at);
    CREATE INDEX IF NOT EXISTS chess_games_black_idx ON chess_games(black_id, status, updated_at);
    CREATE INDEX IF NOT EXISTS sudoku_progress_recent_idx ON sudoku_progress(user_id, status, updated_at);
    CREATE INDEX IF NOT EXISTS plays_user_idx ON plays(user_id, game, status, updated_at);
  `);
  return database;
}

export async function createLocalUser(database, usernameValue, password) {
  const username = normalizeUsername(usernameValue);
  if (!username) {
    throw new Error("Usernames must be 3-32 letters, numbers, dots, underscores, or hyphens.");
  }
  validatePassword(password);
  if (database.prepare("SELECT 1 FROM users WHERE username = ?").get(username)) {
    throw new Error("That username already exists.");
  }

  const id = randomUUID();
  const passwordHash = await hashPassword(password);
  database.prepare(`
    INSERT INTO users(id, username, password_hash, created_at)
    VALUES (?, ?, ?, ?)
  `).run(id, username, passwordHash, new Date().toISOString());
  return { id, username };
}

export async function resetLocalPassword(database, usernameValue, password) {
  const username = normalizeUsername(usernameValue);
  if (!username) {
    throw new Error("Provide a valid username.");
  }
  validatePassword(password);
  const user = database.prepare("SELECT id FROM users WHERE username = ?").get(username);
  if (!user) {
    throw new Error("User not found.");
  }

  const passwordHash = await hashPassword(password);
  database.prepare("UPDATE users SET password_hash = ? WHERE id = ?")
    .run(passwordHash, user.id);
  database.prepare("DELETE FROM sessions WHERE user_id = ?").run(user.id);
}
