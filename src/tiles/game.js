// Word tiles against the computer: the play engine for /tiles/. You move first; after each of
// your turns the computer plays at once. Easy picks a modest play with short words, medium a
// good one, hard the highest score it finds. The game ends when the bag is empty and one side
// has used all its tiles (it gains the other's remaining points), after six scoreless turns in a
// row (both lose their remaining points), or on resignation.
// Between two accounts (tiles.match, matches.js) side 0 uses the "you" rack and side 1 the
// "computer" one; the view swaps them, so each person sees their own as "you".
import { HttpError } from "../http.js";
import { choice, shuffle } from "../plays.js";
import { loadDictionary, loadTiles } from "../words/dictionary.js";
import { LANGS, isLang } from "../words/lang.js";
import { CENTER, PREMIUMS, RACK, SIZE, emptyBoard, wordsFormed } from "./board.js";
import { generateMoves } from "./movegen.js";

const SCORELESS_LIMIT = 6;
const HISTORY = 40;

function newBag(lang) {
  const { counts, blanks } = loadTiles(lang);
  const bag = Object.entries(counts).flatMap(([ch, n]) => new Array(n).fill(ch));
  return shuffle([...bag, ...new Array(blanks).fill("?")]);
}

function draw(state, who) {
  while (state.racks[who].length < RACK && state.bag.length) state.racks[who].push(state.bag.pop());
}

function rackPoints(rack, points) {
  return rack.reduce((n, ch) => n + (ch === "?" ? 0 : points[ch]), 0);
}

function take(rack, placements) {
  const left = [...rack];
  for (const { ch } of placements) {
    const tile = ch === ch.toUpperCase() ? ch : "?";
    const at = left.indexOf(tile);
    if (at < 0) return null;
    left.splice(at, 1);
  }
  return left;
}

// Checks a play by `who` and returns its words and score, or throws a 400 with the reason.
export function checkPlay(state, placements, dictionary, who = "you") {
  const alphabet = LANGS[state.lang].alphabet;
  if (!Array.isArray(placements) || placements.length < 1 || placements.length > RACK) {
    throw new HttpError(400, "Place between 1 and 7 tiles.");
  }
  const seen = new Set();
  const clean = placements.map((p) => {
    const i = p?.r * SIZE + p?.c;
    const letter = typeof p?.letter === "string" ? p.letter.toUpperCase() : "";
    if (!Number.isInteger(p?.r) || !Number.isInteger(p?.c) || p.r < 0 || p.c < 0 || p.r >= SIZE || p.c >= SIZE) {
      throw new HttpError(400, "Tiles must be on the board.");
    }
    if (state.board[i] !== "" || seen.has(i)) throw new HttpError(400, "A square can hold only one tile.");
    if (letter.length !== 1 || !alphabet.includes(letter)) throw new HttpError(400, "Unknown letter.");
    seen.add(i);
    return { i, ch: p.blank === true ? letter.toLowerCase() : letter };
  });
  if (!take(state.racks[who], clean)) throw new HttpError(400, "Those tiles are not all on your rack.");
  const empty = state.board.every((ch) => ch === "");
  if (empty && !seen.has(CENTER)) throw new HttpError(400, "The first word must cover the centre square.");
  const result = wordsFormed(state.board, clean, dictionary.tiles.points);
  if (!result) throw new HttpError(400, "Tiles must be in one row or column, with no gaps.");
  if (result.words.length === 0) throw new HttpError(400, "Make a word of at least two letters.");
  if (!empty && !result.words.some((w) => w.squares.some((i) => state.board[i] !== ""))) {
    throw new HttpError(400, "Your word must join the tiles already on the board.");
  }
  const bad = result.words.filter((w) => !dictionary.trie.has(w.word));
  if (bad.length) throw new HttpError(400, `Not in the ${LANGS[state.lang].label} word list: ${bad.map((w) => w.word).join(", ")}.`);
  return { placements: clean, ...result };
}

function apply(state, who, play) {
  for (const { i, ch } of play.placements) state.board[i] = ch;
  state.racks[who] = take(state.racks[who], play.placements);
  state.scores[who] += play.score;
  state.last = play.placements.map((p) => p.i);
  draw(state, who);
  state.scoreless = 0;
  log(state, { who, kind: "play", words: play.words.map((w) => w.word), score: play.score });
}

function log(state, entry) {
  state.history.push(entry);
  if (state.history.length > HISTORY) state.history.shift();
}

// Picks the computer's play from all legal ones, by difficulty.
export function choosePlay(moves, difficulty, rand = Math.random) {
  if (!moves.length) return null;
  const sorted = [...moves].sort((a, b) => b.score - a.score);
  if (difficulty === "hard") return sorted[0];
  const pool = difficulty === "easy"
    ? sorted.filter((m) => m.words[0].word.length <= 5)
    : sorted;
  const list = pool.length ? pool : sorted;
  const [low, high] = difficulty === "easy" ? [0.4, 0.8] : [0.08, 0.3];
  const from = Math.floor(list.length * low);
  const to = Math.max(from + 1, Math.ceil(list.length * high));
  return list[Math.min(list.length - 1, from + Math.floor(rand() * (to - from)))];
}

function finishIfOver(state, mover, points) {
  const other = mover === "you" ? "computer" : "you";
  if (state.bag.length === 0 && state.racks[mover].length === 0) {
    const bonus = rackPoints(state.racks[other], points);
    state.scores[mover] += bonus;
    state.scores[other] -= bonus;
    log(state, { who: mover, kind: "out", score: bonus });
    return true;
  }
  if (state.scoreless >= SCORELESS_LIMIT) {
    for (const who of ["you", "computer"]) state.scores[who] -= rackPoints(state.racks[who], points);
    log(state, { who: mover, kind: "blocked", score: 0 });
    return true;
  }
  return false;
}

function computerTurn(state, dictionary) {
  const moves = generateMoves(state.board, state.racks.computer, dictionary);
  const play = choosePlay(moves, state.difficulty);
  if (play) {
    apply(state, "computer", play);
  } else if (state.bag.length >= RACK) {
    const rack = state.racks.computer;
    state.bag.push(...rack.splice(0, rack.length));
    shuffle(state.bag);
    draw(state, "computer");
    state.scoreless += 1;
    log(state, { who: "computer", kind: "exchange", score: 0 });
  } else {
    state.scoreless += 1;
    log(state, { who: "computer", kind: "pass", score: 0 });
  }
  return finishIfOver(state, "computer", dictionary.tiles.points);
}

function ended(state) {
  state.over = true;
  const { you, computer } = state.scores;
  const status = you > computer ? "won" : you < computer ? "lost" : "finished";
  return { status, score: you };
}

function newGame(lang) {
  if (!isLang(lang)) throw new HttpError(400, "lang must be en, fr or es.");
  loadDictionary(lang);
  const state = {
    lang, board: emptyBoard(), bag: newBag(lang),
    racks: { you: [], computer: [] }, scores: { you: 0, computer: 0 },
    scoreless: 0, history: [], last: [], hints: 0, over: false
  };
  draw(state, "you");
  draw(state, "computer");
  return state;
}

// A person's turn: play, exchange or pass. True when it ends the game.
function personTurn(state, who, payload, dictionary) {
  const points = dictionary.tiles.points;
  switch (payload.action) {
    case "play":
      apply(state, who, checkPlay(state, payload.tiles, dictionary, who));
      return finishIfOver(state, who, points);
    case "exchange": {
      if (state.bag.length < RACK) throw new HttpError(409, "Exchanges need at least 7 tiles in the bag.");
      const give = Array.isArray(payload.letters) ? payload.letters.map((ch) => String(ch).toUpperCase()) : [];
      const left = [...state.racks[who]];
      for (const ch of give) {
        const at = left.indexOf(ch);
        if (at < 0) throw new HttpError(400, "Choose tiles from your rack to exchange.");
        left.splice(at, 1);
      }
      if (!give.length) throw new HttpError(400, "Choose tiles from your rack to exchange.");
      state.racks[who] = left;
      draw(state, who);
      state.bag.push(...give);
      shuffle(state.bag);
      state.scoreless += 1;
      log(state, { who, kind: "exchange", score: 0, count: give.length });
      return false;
    }
    case "pass":
      state.scoreless += 1;
      log(state, { who, kind: "pass", score: 0 });
      return finishIfOver(state, who, points);
    default:
      throw new HttpError(400, "action must be play, exchange, pass, resign, hint or check.");
  }
}

// Score preview of the tiles on the board (no turn is played).
function preview(state, who, payload, dictionary) {
  const play = checkPlay(state, payload.tiles, dictionary, who);
  return { words: play.words.map((w) => w.word), score: play.score };
}

const SIDES = ["you", "computer"];

const match = {
  create: (payload) => ({ lang: payload.lang, state: { ...newGame(payload.lang), turn: 0 } }),
  turn: (state) => state.turn,
  anytime: (payload) => payload.action === "check",

  act(state, side, payload) {
    const dictionary = loadDictionary(state.lang);
    const who = SIDES[side];
    if (payload.action === "check") return { reply: preview(state, who, payload, dictionary) };
    if (payload.action === "hint") throw new HttpError(400, "No hints between two people.");
    const ends = personTurn(state, who, payload, dictionary);
    // Six turns in a row without a point: exchanges count too.
    if (!ends && !(state.scoreless >= SCORELESS_LIMIT && finishIfOver(state, who, dictionary.tiles.points))) {
      state.turn = 1 - side;
      return {};
    }
    state.over = true;
    const { you, computer } = state.scores;
    return { over: { winner: you > computer ? 0 : you < computer ? 1 : null } };
  },

  view(state, side, over) {
    const me = SIDES[side];
    const them = SIDES[1 - side];
    return {
      difficulty: null,
      board: state.board,
      rack: state.racks[me],
      computerTiles: state.racks[them].length,
      bag: state.bag.length,
      scores: { you: state.scores[me], computer: state.scores[them] },
      history: state.history.map((h) => ({ ...h, who: h.who === me ? "you" : "computer" })),
      last: state.last,
      hints: 0,
      over,
      computerRack: over ? state.racks[them] : null
    };
  }
};

export const tiles = {
  id: "tiles",
  match,
  options: () => ({
    languages: Object.entries(LANGS).map(([id, { label }]) => {
      const set = loadTiles(id);
      return { id, label, points: set.points, counts: set.counts, blanks: set.blanks, words: set.words };
    }),
    difficulties: ["easy", "medium", "hard"],
    size: SIZE,
    rack: RACK,
    premiums: PREMIUMS
  }),

  create(payload) {
    const difficulty = choice(payload.difficulty, ["easy", "medium", "hard"], "difficulty", "medium");
    return { lang: payload.lang, state: { ...newGame(payload.lang), difficulty } };
  },

  act(state, payload) {
    const dictionary = loadDictionary(state.lang);
    switch (payload.action) {
      case "resign":
        state.over = true;
        log(state, { who: "you", kind: "resign", score: 0 });
        return { status: "lost", score: state.scores.you };
      case "hint": {
        state.hints += 1;
        const best = choosePlay(generateMoves(state.board, state.racks.you, dictionary), "hard");
        return {
          reply: best && {
            tiles: best.placements.map(({ i, ch }) => ({ r: Math.floor(i / SIZE), c: i % SIZE, letter: ch.toUpperCase(), blank: ch !== ch.toUpperCase() })),
            words: best.words.map((w) => w.word), score: best.score
          }
        };
      }
      case "check":
        return { reply: preview(state, "you", payload, dictionary) };
      default:
        if (personTurn(state, "you", payload, dictionary)) return ended(state);
    }
    if (computerTurn(state, dictionary)) return ended(state);
    return { score: state.scores.you };
  },

  view(state) {
    return {
      difficulty: state.difficulty,
      board: state.board,
      rack: state.racks.you,
      computerTiles: state.racks.computer.length,
      bag: state.bag.length,
      scores: state.scores,
      history: state.history,
      last: state.last,
      hints: state.hints,
      over: state.over,
      // The computer's rack is shown only at the end.
      computerRack: state.over ? state.racks.computer : null
    };
  }
};
