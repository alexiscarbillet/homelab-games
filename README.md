# homelab-games

The household's games in one app, with one account for all of them: a landing page to pick a
game (and read its rules), then

| Game | Path | What |
| --- | --- | --- |
| Chess | `/chess/` | 5,000 puzzles from the Lichess puzzle database; games between two accounts (live) or on one device |
| Sudoku | `/sudoku/` | 1,800 puzzles in six ranks, every board saved as you play |
| Word tiles | `/tiles/` | A crossword tile game against the computer (EN, FR, ES) |
| Crossword | `/crossword/` | A new criss-cross grid with clues each time, by theme (EN, FR, ES) |
| Word search | `/wordsearch/` | Themed words hidden in a grid, three difficulties (EN, FR, ES) |
| Hangman | `/hangman/` | Guess the word; the clue as a hint (EN, FR, ES) |
| Tic-tac-toe | `/tictactoe/` | Against the computer (easy, medium, unbeatable) or two players |
| Number target | `/numbers/` | Six numbers, a three-digit target, + − × ÷; the solver shows the best answer |
| Darts 501 | `/darts/` | 501 double out against the computer, or as the scorer for a real board |

This repository replaced `homelab-chess` and `homelab-sudoku`.

The chess puzzles come from the [Lichess puzzle database](https://database.lichess.org/#puzzles),
which Lichess releases under CC0 (public domain).

## Run locally

```sh
npm ci --ignore-scripts
DEV_IDENTITY=member:alice npm start   # http://localhost:8080, signed in as alice
npm test
```

`DB_PATH` (default `./data/games.sqlite`), `PORT`, `HOST` as in the other homelab apps.

## Sign-in

There are no passwords: the person is the name on their lab client certificate
(`src/identity.js`, homelab-docs `docs/app-identity.md`). Traefik checks the certificate and
passes its name and role in `X-Forwarded-Tls-Client-Cert-Info`; the app trusts that header only
when `IDENTITY_REQUIRED=true`, which the homelab-app chart sets together with a network policy
that lets only Traefik reach the app port. Locally, `DEV_IDENTITY=<admin|member>:<name>` stands
in for the certificate.

Everyone has the same rights (the `admin` and `member` roles play alike): the name only says
whose progress and settings these are. An account starts on the person's first visit, so a chess
opponent appears in `players` once they have opened the site. A request without a personal
certificate gets 401 and counts in `homelab_authz_denied_total`.

With `METRICS_PORT` set (the chart uses 9464), `/metrics` is served only on that port, which only
vmagent and the host can reach; the app port answers it with 404.

## How it fits together

No framework: Node 24 with its built-in SQLite, plain JavaScript pages under a strict
Content-Security-Policy (`script-src 'self'`, no inline styles or scripts).

- `src/app.js` routes `/<game>/...` to each game; `/api/me` and `/api/me/settings` are shared
  and also answered under every `/<game>/api/`, so each page uses relative URLs.
- Chess (`src/chess/`) and sudoku (`src/sudoku/`) keep their own tables and pages, as before.
- The other games are "play" engines (`src/play/*.js`, `src/tiles/`) behind one set of routes
  (`src/plays.js`): a game is a row of the `plays` table; its state (hidden word, tile bag,
  computer's rack, solution) stays on the server and the engine decides what the page sees.
  Each engine has `create`, `act` and `view`; `POST /<game>/api/plays/:id {action: "give-up"}`
  works for all. Starting a new game counts an unfinished one as lost.
- Rules for every game: `public/rules.js` (Rules on each landing card and in each game header).

### Words (EN, FR, ES)

- `data/bank/<lang>.json`: 12 themes of 16 everyday words, each with a clue, written for
  this app; used by word search, crossword and hangman.
- `data/words/<lang>.txt.gz`: the word-tile dictionaries (271k English, 312k French, 635k
  Spanish words of 2-15 letters), built by `npm run words` from the MIT-licensed
  `an-array-of-{english,french,spanish}-words` lists (derived from the Letterpress list; dev
  dependencies only). CI rebuilds them and fails if they differ.
- Letters are written without accents on boards (É → E, Ç → C, Œ → OE), as in French and
  Spanish crosswords; Spanish keeps Ñ. Displayed words keep their accents.

### Word tiles

An original crossword-tile game: its own symmetric board layout (`src/tiles/board.js`), and
per-language tile counts and letter points computed from how often each letter appears in that
language's words (`tools/build-words.mjs`), so there are 100 tiles (2 blanks) in every
language. The computer finds every legal play with the Appel-Jacobson algorithm over a trie of
the dictionary (`src/tiles/movegen.js`; ~10 MB per language, loaded on first use, typically
5-20 ms per move, up to ~150 ms with blanks); easy picks a modest short word, medium a good
play, hard the best score. Your plays are checked by the same scoring code. Hint lays the best
play on the board for you.

### Darts and number target

Darts replays the stored darts to get every score, so undo is "drop the last dart". The
computer aims (T20, or a checkout route when it can finish) and its dart lands with a Gaussian
scatter by level (`src/play/darts.js`; about 80, 43 and 25 darts for 501 at easy, medium, pro).
Number target's solver tries every combination with pruning (well under half a second).

## Moving from homelab-chess and homelab-sudoku

`scripts/import-legacy.js` copies accounts and progress from the old databases: accounts are
matched by username (the certificate name must match it to keep the progress), and chess
puzzle progress, chess games and sudoku boards come over. It runs in one
transaction and skips rows already present, so running it twice is harmless.

```sh
# Consistent copies of the live databases (WAL included), taken in the old pods:
kubectl -n apps exec deploy/chess -- node -e 'new (require("node:sqlite").DatabaseSync)("/data/chess.sqlite").exec("VACUUM INTO \"/tmp/chess.sqlite\"")'
kubectl -n apps exec deploy/sudoku -- node -e 'new (require("node:sqlite").DatabaseSync)("/data/sudoku.sqlite").exec("VACUUM INTO \"/tmp/sudoku.sqlite\"")'
kubectl -n apps cp chess-<pod>:/tmp/chess.sqlite ./chess.sqlite
kubectl -n apps cp sudoku-<pod>:/tmp/sudoku.sqlite ./sudoku.sqlite
# Into the games pod, then import:
kubectl -n apps exec deploy/games -- mkdir -p /data/import
kubectl -n apps cp ./chess.sqlite games-<pod>:/data/import/chess.sqlite
kubectl -n apps cp ./sudoku.sqlite games-<pod>:/data/import/sudoku.sqlite
kubectl -n apps exec deploy/games -- node scripts/import-legacy.js
kubectl -n apps exec deploy/games -- rm -r /data/import
```

## Data and tools

| | |
| --- | --- |
| `data/chess/puzzles.json` | `{id, category, fen, moves (UCI), rating, prompt, line}`, plus `lichess` (the puzzle's Lichess id), built by `node tools/chess/import-lichess.js lichess_db_puzzle.csv.zst` from the [Lichess puzzle database](https://database.lichess.org/#puzzles) (CC0; the 300 MB download is not committed). It keeps well-tried puzzles (popularity 90+, 1,000+ plays, settled rating), spreads each category evenly over 100-point rating bands, and picks by a hash of the Lichess id, so the same download gives the same file. Categories: mate in one, two and three (600, 1,500, 800), opening traps (600), endgames (800) and middlegame sacrifices (700), the last three without mates. Lichess gives the position before the opponent's move; the import plays that move. Every puzzle was solved end to end with `public/chess/trainer.js` (the tests run a sample). Running the import again with a newer download changes the puzzles behind existing ids, which resets progress. |
| `data/sudoku/puzzles.json` | `npm run sudoku:generate` (seeded: the same file every time). Fills a random grid, removes numbers while the solution stays unique, down to the rank's count. Changing `PER_RANK` or the seed changes the puzzles behind existing ids. |
| `data/bank/`, `data/words/` | see Words above |

Built on [chess.js](https://github.com/jhlywa/chess.js) (BSD-2-Clause) and
[chessground](https://github.com/lichess-org/chessground) (GPL-3.0), served from `node_modules`. The container image includes chessground, so publishing the
image means meeting GPL-3.0; keep the image private otherwise.

## API

Shared: `GET /api/me` (name, role, settings),
`PUT /api/me/settings {theme, showMistakes, boardTheme}` (theme `auto` follows the device), `GET /api/overview` (your progress in
every game), `GET /healthz`, `GET /metrics` (on `METRICS_PORT` when set).

| Prefix | |
| --- | --- |
| `/chess/api/` | `categories`, `puzzles?category=&status=`, `puzzles/next`, `puzzles/:id` (GET, POST `{solved}`), `progress/reset`, `games` (GET, POST), `games/:id` (GET, DELETE), `games/:id/move\|resign\|draw\|undo`, `players`, `events` (Server-Sent Events) |
| `/sudoku/api/` | `ranks`, `puzzles?rank=&status=`, `puzzles/next`, `puzzles/:id`, `puzzles/:id/progress` (PUT), `puzzles/:id/restart` |
| `/<play game>/api/` | `options`, `current`, `new` (POST), `plays/:id` (GET; POST `{action, ...}`) |

Play actions: word search `find {from, to}`; crossword `save|check|reveal {fill, r, c \| clue}`;
hangman `guess {letter}`, `hint`; word tiles `play {tiles}`, `check {tiles}`, `hint`,
`exchange {letters}`, `pass`, `resign`; tic-tac-toe `move {cell}`; number target
`answer {steps, value}`; darts `throw {dart: {s, m}}`, `undo`.

Metrics: `homelab_games_*` (database, users, dictionaries loaded, `plays{game,status}`,
`plays_started_total{game}`), plus the chess and sudoku apps' `homelab_chess_*` and
`homelab_sudoku_*` series, unchanged, so their dashboard panels keep working, and
`homelab_authz_denied_total` (requests without a personal certificate).
