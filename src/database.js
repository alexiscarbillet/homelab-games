import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { withTransaction } from "./http.js";

// theme: the site and word games (and sudoku); board_theme: the chess board squares;
// piece_set: the chess pieces (lichess.org's sets, public/chess/pieces; licences in the README).
export const THEMES = ["light", "dark", "paper", "mint"];
export const BOARD_THEMES = ["brown", "green", "blue", "gray", "purple", "ice"];
export const PIECE_SETS = ["cburnett", "merida", "chessnut", "fantasy", "celtic", "spatial", "mpchess", "papercut"];

// One row per game played. No CHECK on game: the list of games is the code's (app.js).
const PLAYS = `(
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      game TEXT NOT NULL,
      lang TEXT CHECK(lang IN ('en', 'fr', 'es')),
      status TEXT NOT NULL DEFAULT 'playing' CHECK(status IN ('playing', 'won', 'lost', 'finished')),
      state TEXT NOT NULL,
      score INTEGER,
      elapsed_seconds INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      finished_at TEXT
    ) STRICT`;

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
      -- Unused since certificate sign-in ('!certificate'); kept so existing databases need no
      -- table rebuild.
      password_hash TEXT NOT NULL,
      theme TEXT NOT NULL DEFAULT 'light' CHECK(theme IN (${list(THEMES)})),
      show_mistakes INTEGER NOT NULL DEFAULT 1 CHECK(show_mistakes IN (0, 1)),
      board_theme TEXT NOT NULL DEFAULT 'brown' CHECK(board_theme IN (${list(BOARD_THEMES)})),
      piece_set TEXT NOT NULL DEFAULT 'cburnett',
      created_at TEXT NOT NULL,
      -- 1: light or dark like the device; 0: the theme above.
      theme_auto INTEGER NOT NULL DEFAULT 1 CHECK(theme_auto IN (0, 1))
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

    -- Every game played alone, against the computer or by two people on one device (plays.js).
    -- state: the whole game as JSON (the server's copy: hidden word, tile bag, computer rack...).
    -- lang: the word games' language (NULL for the others). status 'playing' until won, lost or
    -- finished (a draw, or a finished word-tiles game: score says by how much).
    CREATE TABLE IF NOT EXISTS plays ${PLAYS};

    -- Games between two accounts, other than chess (matches.js). p0 starts. winner: 0, 1, or NULL
    -- for a draw. version: one more at each move, so a page cannot play on an old position.
    CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY,
      game TEXT NOT NULL,
      lang TEXT CHECK(lang IN ('en', 'fr', 'es')),
      p0_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      p1_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      p0_name TEXT NOT NULL,
      p1_name TEXT NOT NULL,
      state TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'finished')),
      winner INTEGER CHECK(winner IN (0, 1)),
      termination TEXT,
      version INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    ) STRICT;

    -- Word of the day (daily.js). guesses: JSON array of the words tried.
    CREATE TABLE IF NOT EXISTS daily_words (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      lang TEXT NOT NULL CHECK(lang IN ('en', 'fr', 'es')),
      guesses TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL CHECK(status IN ('playing', 'won', 'lost')),
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, date, lang)
    ) STRICT, WITHOUT ROWID;

    -- Puzzle of the day of sudoku and chess (dailypuzzle.js): one row per person, game and day.
    -- state: the sudoku board as left, {grid, notes}; '{}' for chess. status: 'playing' until
    -- solved, or 'failed' (chess: the solution was shown). No CHECK on game, as for plays.
    CREATE TABLE IF NOT EXISTS daily_puzzles (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      game TEXT NOT NULL,
      date TEXT NOT NULL,
      puzzle_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'playing' CHECK(status IN ('playing', 'solved', 'failed')),
      state TEXT NOT NULL DEFAULT '{}',
      elapsed_seconds INTEGER NOT NULL DEFAULT 0,
      mistakes INTEGER NOT NULL DEFAULT 0,
      hints INTEGER NOT NULL DEFAULT 0,
      started_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      finished_at TEXT,
      PRIMARY KEY (user_id, game, date)
    ) STRICT, WITHOUT ROWID;

    -- Password sessions, replaced by certificate sign-in.
    DROP TABLE IF EXISTS sessions;
    CREATE INDEX IF NOT EXISTS chess_games_white_idx ON chess_games(white_id, status, updated_at);
    CREATE INDEX IF NOT EXISTS chess_games_black_idx ON chess_games(black_id, status, updated_at);
    CREATE INDEX IF NOT EXISTS sudoku_progress_recent_idx ON sudoku_progress(user_id, status, updated_at);
    CREATE INDEX IF NOT EXISTS plays_user_idx ON plays(user_id, game, status, updated_at);
    CREATE INDEX IF NOT EXISTS matches_p0_idx ON matches(p0_id, game, status, updated_at);
    CREATE INDEX IF NOT EXISTS matches_p1_idx ON matches(p1_id, game, status, updated_at);
    CREATE INDEX IF NOT EXISTS daily_words_day_idx ON daily_words(date, lang);
    CREATE INDEX IF NOT EXISTS daily_puzzles_day_idx ON daily_puzzles(game, date);
  `);
  // Databases from before 2026-12-14. Light was the default, so only another theme was a choice.
  const columns = database.prepare("SELECT name FROM pragma_table_info('users')").all().map((c) => c.name);
  if (!columns.includes("theme_auto")) {
    database.exec(`
      BEGIN;
      ALTER TABLE users ADD COLUMN theme_auto INTEGER NOT NULL DEFAULT 1 CHECK(theme_auto IN (0, 1));
      UPDATE users SET theme_auto = 0 WHERE theme <> 'light';
      COMMIT;
    `);
  }
  // Databases from before 2026-12-18 have no piece set. No CHECK on it, as for plays.game: the
  // list is the code's, and a set taken out later must not make the table refuse old rows.
  if (!columns.includes("piece_set")) {
    database.exec("ALTER TABLE users ADD COLUMN piece_set TEXT NOT NULL DEFAULT 'cburnett'");
  }
  // Databases from before 2026-12-17 only accept the seven games of that time: SQLite cannot drop
  // a CHECK, so the table is copied into a new one. Every row is kept (darts included).
  const { sql } = database.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'plays'").get();
  if (/CHECK\s*\(\s*game IN/.test(sql)) {
    const columns = "id, user_id, game, lang, status, state, score, elapsed_seconds, created_at, updated_at, finished_at";
    withTransaction(database, () => database.exec(`
      CREATE TABLE plays_new ${PLAYS};
      INSERT INTO plays_new(${columns}) SELECT ${columns} FROM plays;
      DROP TABLE plays;
      ALTER TABLE plays_new RENAME TO plays;
      CREATE INDEX plays_user_idx ON plays(user_id, game, status, updated_at);
    `));
  }
  return database;
}

// The account for a certificate name, created on the person's first visit (homelab-docs
// app-identity.md). Returns the users row with the columns the pages need.
export function ensureUser(database, username, now = new Date()) {
  database.prepare(`
    INSERT INTO users(id, username, password_hash, created_at) VALUES (?, ?, '!certificate', ?)
    ON CONFLICT(username) DO NOTHING
  `).run(randomUUID(), username, now.toISOString());
  return database.prepare(
    "SELECT id, username, theme, theme_auto, show_mistakes, board_theme, piece_set FROM users WHERE username = ?"
  ).get(username);
}
