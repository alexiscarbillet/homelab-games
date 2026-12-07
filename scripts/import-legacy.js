// Imports accounts and progress from the old homelab-chess and homelab-sudoku databases into
// this one (chess puzzle progress excepted, see below). Accounts are matched by username: someone in both keeps the chess account's id and
// password; someone only in sudoku comes over with their sudoku password. Sessions are not
// copied (everyone signs in again). Safe to run twice: rows already here are left alone.
//
//   node scripts/import-legacy.js [--chess /data/import/chess.sqlite] [--sudoku /data/import/sudoku.sqlite]
//
// Make the copies with SQLite's own backup (VACUUM INTO) so a live WAL is included; see README.
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { createDatabase, defaultDatabasePath } from "../src/database.js";
import { withTransaction } from "../src/http.js";

const { values } = parseArgs({
  options: {
    chess: { type: "string", default: "/data/import/chess.sqlite" },
    sudoku: { type: "string", default: "/data/import/sudoku.sqlite" }
  }
});

const target = createDatabase(defaultDatabasePath());
const counts = {};
const count = (name, n) => { counts[name] = (counts[name] ?? 0) + n; };

function open(path) {
  if (!existsSync(path)) {
    console.log(`skip: ${path} not found`);
    return null;
  }
  return new DatabaseSync(path, { readOnly: true });
}

// Old user id -> id in this database, adding the account if the username is new.
function mergeUsers(source, extra) {
  const map = new Map();
  for (const user of source.prepare("SELECT * FROM users").all()) {
    const existing = target.prepare("SELECT id FROM users WHERE username = ?").get(user.username);
    if (existing) {
      map.set(user.id, existing.id);
      continue;
    }
    target.prepare(`
      INSERT INTO users(id, username, password_hash, theme, show_mistakes, board_theme, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(user.id, user.username, user.password_hash, extra(user).theme ?? "light",
      extra(user).showMistakes ?? 1, extra(user).boardTheme ?? "brown", user.created_at);
    map.set(user.id, user.id);
    count("users", 1);
  }
  return map;
}

function copy(source, from, to, columns, map, userColumns) {
  const rows = source.prepare(`SELECT ${columns.join(", ")} FROM ${from}`).all();
  const insert = target.prepare(`
    INSERT OR IGNORE INTO ${to}(${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})
  `);
  for (const row of rows) {
    for (const column of userColumns) row[column] = map.get(row[column]) ?? row[column];
    count(to, Number(insert.run(...columns.map((c) => row[c])).changes));
  }
}

try {
  withTransaction(target, () => {
    const chess = open(values.chess);
    if (chess) {
      const map = mergeUsers(chess, (u) => ({ boardTheme: u.board_theme }));
      for (const user of chess.prepare("SELECT id, board_theme FROM users").all()) {
        target.prepare("UPDATE users SET board_theme = ? WHERE id = ?").run(user.board_theme, map.get(user.id));
      }
      // Puzzle progress is not copied: the old app's puzzle ids belong to a catalogue this app no
      // longer ships, so they would point at different puzzles.
      copy(chess, "games", "chess_games",
        ["id", "mode", "owner_id", "white_id", "black_id", "white_name", "black_name", "initial_fen", "moves", "fen",
          "status", "result", "termination", "draw_offer", "created_at", "updated_at"], map, ["owner_id", "white_id", "black_id"]);
      chess.close();
    }
    const sudoku = open(values.sudoku);
    if (sudoku) {
      const map = mergeUsers(sudoku, (u) => ({ theme: u.theme, showMistakes: u.show_mistakes }));
      for (const user of sudoku.prepare("SELECT id, theme, show_mistakes FROM users").all()) {
        target.prepare("UPDATE users SET theme = ?, show_mistakes = ? WHERE id = ?").run(user.theme, user.show_mistakes, map.get(user.id));
      }
      copy(sudoku, "progress", "sudoku_progress",
        ["user_id", "puzzle_id", "grid", "notes", "elapsed_seconds", "mistakes", "hints", "status", "solves",
          "best_seconds", "started_at", "updated_at", "solved_at"], map, ["user_id"]);
      sudoku.close();
    }
  });
  console.log(`Imported: ${JSON.stringify(counts)}`);
} catch (error) {
  console.error(`Import failed, nothing was changed: ${error.message}`);
  process.exitCode = 1;
} finally {
  target.close();
}
