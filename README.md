# homelab-games

The household's games in one app, with one account for all of them: a landing page to pick a
game (and read its rules), with a search by name or category, filtered by category (Today, Play together, Words, Languages, Board
games, Numbers and logic, Cards; a game can be in several, Word tiles is in Play together, Words
and Board games), then

| Game | Path | What |
| --- | --- | --- |
| Chess | `/chess/` | 5,000 puzzles from the Lichess puzzle database, and a puzzle of the day; games between two accounts (live) or on one device |
| Sudoku | `/sudoku/` | 1,800 puzzles in six ranks, every board saved as you play, and a grid of the day |
| Checkers | `/checkers/` | Against another account, the computer, or two players on one device |
| Four in a row | `/fourinarow/` | The same three ways to play |
| Reversi | `/reversi/` | The same three ways to play |
| Sea battle | `/seabattle/` | Hide five ships and find theirs, against another account or the computer |
| Crazy 8 | `/crazyeights/` | Family rules (8 names the suit, 2 makes the other draw, jack and ace play again), against another account or the computer |
| Rami | `/rami/` | French rummy: two packs and four jokers, 51 points to open, against another account or the computer |
| Quick eye | `/quickeye/` | Any two cards share one symbol: spot it first, in a live race against another account or on one device, or alone against the clock |
| Word tiles | `/tiles/` | A crossword tile game against another account or the computer (EN, FR, ES) |
| Word of the day | `/dailyword/` | Five letters, six tries, the same word for everyone each day (EN, FR, ES) |
| Crossword | `/crossword/` | A new criss-cross grid with clues each time, by theme (EN, FR, ES) |
| Word search | `/wordsearch/` | Themed words hidden in a grid, three difficulties (EN, FR, ES) |
| Hangman | `/hangman/` | Guess the word; the clue as a hint (EN, FR, ES) |
| Matching words | `/matching/` | Pair words with their translations, three rounds (EN, FR, ES, IT, RU) |
| Vocabulary quiz | `/vocabquiz/` | A word and four meanings, ten questions (EN, FR, ES, IT, RU) |
| Flashcards | `/flashcards/` | A deck to go through, "I knew it" or "again" (EN, FR, ES, IT, RU) |
| Tic-tac-toe | `/tictactoe/` | Against the computer (easy, medium, unbeatable) or two players |
| Number target | `/numbers/` | Six numbers, a three-digit target, + − × ÷; the solver shows the best answer |
| Minesweeper | `/minesweeper/` | Three sizes; the first square is always safe |
| 2048 | `/merge/` | Slide equal tiles together |
| Nonogram | `/nonogram/` | Number clues that reveal a picture, each solvable without guessing |
| Solitaire | `/solitaire/` | Klondike, turning one or three cards, with undo |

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
whose progress and settings these are. An account starts on the person's first visit, so an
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
- Games between two accounts (`src/matches.js`, table `matches`) work for every engine with a
  `match`: checkers, four in a row, reversi, sea battle, crazy 8, rami, quick eye and word tiles. Each player sees only
  their own view (the other fleet, rack or hand stays on the server), moves arrive live over
  Server-Sent Events (`src/hub.js`, shared with chess), and the landing page says when it is
  your turn. `src/versus.js` builds an engine from a set of board rules, with the computer's
  look-ahead search; `public/versus.js` is their shared page code, `public/cards.js` draws the playing cards.
- Word of the day (`src/daily.js`, table `daily_words`) changes at midnight in the server's
  time zone, so set `TZ`. The others' colours show once you are done, never their letters.
- Sudoku and chess puzzle of the day (`src/dailypuzzle.js`, table `daily_puzzles`): the same
  puzzle for everyone, chosen from the date alone, harder through the week. Sudoku: easy on
  Monday and Tuesday, medium on Wednesday and Thursday, hard on Friday and Saturday, expert on
  Sunday. Chess: Lichess rating under 900 on Monday, then 200 points more each day, up to
  1900–2100 on Sunday. Each weekday's list is in a fixed shuffled order and every one of its
  days takes the next puzzle, so none comes back before the list is used up (easy sudoku after
  three years, the others later). Adding or removing puzzles changes the days to come. A puzzle
  started before midnight can still be finished after it. The others' time, mistakes and hints
  show once you are done. Chess moves are checked by the page (`public/chess/trainer.js`), which
  tells the server what happened; the server decides when a sudoku is solved.
- Rules for every game: `public/rules.js` (Rules on each landing card and in each game header).

### Words (EN, FR, ES)

- `data/bank/daily-<lang>.json`: the words of the day, in a fixed shuffled order. Adding or
  removing one changes every day's word.
- `data/bank/<lang>.json`: 12 themes of 16 everyday words, each with a clue, written for
  this app; used by word search, crossword and hangman.
- `data/words/<lang>.txt.gz`: the word-tile dictionaries (271k English, 312k French, 635k
  Spanish words of 2-15 letters), built by `npm run words` from the MIT-licensed
  `an-array-of-{english,french,spanish}-words` lists (derived from the Letterpress list; dev
  dependencies only). CI rebuilds them and fails if they differ.
- Letters are written without accents on boards (É → E, Ç → C, Œ → OE), as in French and
  Spanish crosswords; Spanish keeps Ñ. Displayed words keep their accents.

### Languages (EN, FR, ES, IT, RU)

- `src/words/vocab.js`: 14 themes of 12 words in the five languages, written for this app;
  French, Spanish and Italian nouns keep their article. Used by matching, the vocabulary quiz
  and flashcards, between any two of the languages.
- Russian words show a Latin reading under them (computed, `transliterate`).
- Words are read aloud with the browser's speech synthesis (`public/vocab.js`), when the device
  has a voice for the language; nothing is sent anywhere.
- These games keep their two languages in the play's state: the `plays.lang` column is for
  the EN/FR/ES word games.

### Word tiles

An original crossword-tile game: its own symmetric board layout (`src/tiles/board.js`), and
per-language tile counts and letter points computed from how often each letter appears in that
language's words (`tools/build-words.mjs`), so there are 100 tiles (2 blanks) in every
language. The computer finds every legal play with the Appel-Jacobson algorithm over a trie of
the dictionary (`src/tiles/movegen.js`; ~10 MB per language, loaded on first use, typically
5-20 ms per move, up to ~150 ms with blanks); easy picks a modest short word, medium a good
play, hard the best score. Your plays are checked by the same scoring code. Hint lays the best
play on the board for you.

### Card games

Cards are numbers: 0-51 a pack as in solitaire (suit = card / 13, rank = card % 13), and in
rami 52-103 the second pack and 104-107 the jokers. Rami checks melds in `readMeld` (it places
the joker and the ace itself, so the page only sends card ids); its computer finds the best
melds in its hand with a bounded search (`plan`). If rami's stock runs out three times, or after
300 turns, the game is a draw.

### Quick eye

57 cards of 8 symbols, built as the projective plane of order 7 (`allCards`), so any two cards
share exactly one. The symbols are emoji (`public/symbols.js`), drawn by each device's own font.
In a race both sides may tap at any time and the server takes the first right one: a tap names
the `round` it was made on, so one that comes too late costs nothing. The two-second block after
a wrong symbol is kept by the server too; the 3-2-1 countdown is only in the page.

### Number target

The solver tries every combination with pruning (well under half a second).

### Removed games

Darts was removed in December 2026. Its old rows stay in the `plays` table but are no longer
shown or counted. On the first start after that, `src/database.js` copies `plays` into a table
without a fixed list of game names, keeping every row.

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
| `public/chess/pieces/` | the piece sets other than cburnett (chessground's own), built by `node tools/build-pieces.mjs <folder>` from lichess.org's SVGs (`public/piece/<set>/` in [lila](https://github.com/lichess-org/lila), commit 6a5f9bd, 2026-12-18), one CSS file per set and `previews.css` (the white knights shown in Settings). Only sets whose licence allows a public repository; the non-commercial and freeware ones are left out. |

### Chess piece sets

Chosen in chess Settings (`PIECE_SETS` in `src/database.js` and `public/chess/app.js`).

| Set | Author | Licence |
| --- | --- | --- |
| cburnett (Classic, the default) | Colin M.L. Burnett | GPLv2+ |
| merida | Armando Hernandez Marroquin | GPLv2+ |
| chessnut | [Alexis Luengas](https://github.com/LexLuengas/chessnut-pieces) | Apache-2.0 |
| fantasy, celtic, spatial | [Maurizio Monge](https://github.com/maurimo/chess-art) | MIT |
| mpchess | [Maxime Chupin](https://github.com/chupinmaxime) | GPLv3+ |
| papercut | [Nikolay Anzarov](https://nikoichu.itch.io/) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |

Built on [chess.js](https://github.com/jhlywa/chess.js) (BSD-2-Clause) and
[chessground](https://github.com/lichess-org/chessground) (GPL-3.0), served from `node_modules`. The container image includes chessground, so publishing the
image means meeting GPL-3.0; keep the image private otherwise.

## API

Shared: `GET /api/me` (name, role, settings),
`PUT /api/me/settings {theme, showMistakes, boardTheme}` (theme `auto` follows the device), `GET /api/overview` (your progress in
every game), `GET /healthz`, `GET /metrics` (on `METRICS_PORT` when set).

| Prefix | |
| --- | --- |
| `/chess/api/` | `daily` (GET; POST `{date, event: time\|wrong\|hint\|solution\|solved, seconds}`), `categories`, `puzzles?category=&status=`, `puzzles/next`, `puzzles/:id` (GET, POST `{solved}`), `progress/reset`, `games` (GET, POST), `games/:id` (GET, DELETE), `games/:id/move\|resign\|draw\|undo`, `players`, `events` (Server-Sent Events) |
| `/sudoku/api/` | `daily` (GET; PUT `{date, grid, notes, elapsedSeconds, mistakes, hints}`), `ranks`, `puzzles?rank=&status=`, `puzzles/next`, `puzzles/:id`, `puzzles/:id/progress` (PUT), `puzzles/:id/restart` |
| `/<play game>/api/` | `options`, `current`, `new` (POST), `plays/:id` (GET; POST `{action, ...}`) |
| `/<game with match>/api/` | also `players`, `events` (Server-Sent Events), `matches` (GET; POST `{opponent, first: me\|them\|random}`), `matches/:id` (GET; POST `{action, version?, ...}`, `resign` for all) |
| `/dailyword/api/` | `options`, `day?lang=`, `guess` (POST `{lang, date, guess}`) |

Play actions: word search `find {from, to}`; crossword `save|check|reveal {fill, r, c \| clue}`;
hangman `guess {letter}`, `hint`; word tiles `play {tiles}`, `check {tiles}`, `hint`,
`exchange {letters}`, `pass`, `resign`; matching `match {left, right}`; vocabulary quiz
`answer {choice}`; flashcards `flip`, `known`, `again`; tic-tac-toe `move {cell}`; number target
`answer {steps, value}`; checkers, four in a row and
reversi `move {move}`; crazy 8 `play {card, suit?}`, `draw`, `pass`; rami `draw {from: stock|discard}`,
`meld {melds}`, `add {meld, cards}`, `swap {meld, card}`, `discard {card}`; sea battle `suggest`, `place {ships}`, `fire {cell}`; quick eye `tap {symbol, round, side?}` (`side` on one device), and `ready` in a match; the other actions
are at the top of, or in `act` of, each `src/play/*.js`.

Metrics: `homelab_games_*` (database, users, dictionaries loaded, `plays{game,status}`,
`plays_started_total{game}`, `matches`, `daily_words{lang,status}`, `daily_puzzles{game,status}`, `event_streams`), plus the chess and sudoku apps' `homelab_chess_*` and
`homelab_sudoku_*` series, unchanged, so their dashboard panels keep working, and
`homelab_authz_denied_total` (requests without a personal certificate).
