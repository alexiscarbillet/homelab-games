// The language games, on the vocabulary of src/words/vocab.js, between any two of English,
// French, Spanish, Italian and Russian:
// - matching: tap a word, then its translation; pairs come in rounds of five or six;
// - vocabquiz: a word and four translations to choose from, ten questions;
// - flashcards: a deck to go through, "I knew it" or "again" (the card comes back later).
// The answers stay on the server until they are given. The plays table keeps lang for the
// en/fr/es word games only, so these keep their two languages in their state.
import { HttpError } from "../http.js";
import { choice, shuffle } from "../plays.js";
import { VOCAB_LANGS, VOCAB_THEMES, shown, vocabWords } from "../words/vocab.js";
import { DIFFICULTIES } from "./common.js";

const LANG_IDS = Object.keys(VOCAB_LANGS);

function options(extra = {}) {
  return {
    languages: Object.entries(VOCAB_LANGS).map(([id, { label, speech }]) => ({ id, label, speech })),
    themes: VOCAB_THEMES,
    difficulties: DIFFICULTIES,
    ...extra
  };
}

// {from, to, theme, difficulty, words}: the words of the theme, newest-played last.
function readSetup(payload, recent) {
  const from = choice(payload.from, LANG_IDS, "from", "en");
  const to = choice(payload.to, LANG_IDS, "to", "fr");
  if (from === to) throw new HttpError(400, "Pick two different languages.");
  const theme = payload.theme ?? "mixed";
  const words = typeof theme === "string" ? vocabWords(theme) : null;
  if (!words) throw new HttpError(400, "Unknown theme.");
  const difficulty = choice(payload.difficulty, DIFFICULTIES, "difficulty", "medium");
  // Words seen in the last games go to the back, so a new game brings new ones first.
  const seen = new Set(recent(5).flatMap((s) => s.seen ?? []));
  const fresh = shuffle(words.filter((w) => !seen.has(w.id)));
  const again = shuffle(words.filter((w) => seen.has(w.id)));
  return { from, to, theme, themeLabel: VOCAB_THEMES.find((t) => t.id === theme)?.label ?? "Mixed", difficulty, words: [...fresh, ...again] };
}

const index = (value, length, name) => {
  if (!Number.isInteger(value) || value < 0 || value >= length) throw new HttpError(400, `${name} must be a position in the list.`);
  return value;
};

const header = (state) => ({ from: state.from, to: state.to, theme: state.themeLabel, difficulty: state.difficulty });

// Matching: rounds of pairs, the two columns shuffled apart. Up to three rounds: a theme has
// 12 words, so on medium and hard one theme gives two rounds (a mixed game gives three).
const PAIRS = { easy: 4, medium: 5, hard: 6 };
const ROUNDS = 3;

function matchingRound(state) {
  const start = state.round * state.pairs;
  const words = state.words.slice(start, start + state.pairs);
  state.left = shuffle(words.map((w) => w.id));
  state.right = shuffle(words.map((w) => w.id));
  state.matched = [];
}

export const matching = {
  id: "matching",
  options: () => options({ pairs: PAIRS, rounds: ROUNDS }),

  create(payload, { recent }) {
    const setup = readSetup(payload, recent);
    const pairs = Math.min(PAIRS[setup.difficulty], setup.words.length);
    const rounds = Math.max(1, Math.min(ROUNDS, Math.floor(setup.words.length / pairs)));
    const words = setup.words.slice(0, pairs * rounds);
    const state = {
      ...setup, words, pairs, rounds, round: 0, mistakes: 0, found: 0,
      seen: words.map((w) => w.id)
    };
    matchingRound(state);
    return { state };
  },

  act(state, payload) {
    if (payload.action !== "match") throw new HttpError(400, "action must be match.");
    const left = state.left[index(payload.left, state.left.length, "left")];
    const right = state.right[index(payload.right, state.right.length, "right")];
    if (state.matched.includes(left) || state.matched.includes(right)) return { reply: { repeated: true } };
    if (left !== right) {
      state.mistakes += 1;
      return { reply: { correct: false } };
    }
    state.matched.push(left);
    state.found += 1;
    if (state.matched.length < state.left.length) return { reply: { correct: true } };
    if (state.round + 1 < state.rounds) {
      state.round += 1;
      matchingRound(state);
      return { reply: { correct: true, nextRound: true } };
    }
    // Two points a pair, one off a mistake.
    return { status: "won", score: Math.max(0, state.found * 2 - state.mistakes), reply: { correct: true } };
  },

  view(state, status) {
    const byId = new Map(state.words.map((w) => [w.id, w]));
    const over = status !== "playing";
    return {
      ...header(state),
      round: state.round + 1,
      rounds: state.rounds,
      mistakes: state.mistakes,
      found: state.found,
      total: state.words.length,
      left: state.left.map((id) => ({ ...shown(byId.get(id), state.from), done: state.matched.includes(id) })),
      right: state.right.map((id) => ({ ...shown(byId.get(id), state.to), done: state.matched.includes(id) })),
      // After the game: the whole list, to read again.
      words: over ? state.words.map((w) => ({ from: shown(w, state.from), to: shown(w, state.to) })) : null
    };
  }
};

// Vocabulary quiz: one word, four translations from the same theme.
const QUESTIONS = 10;

export const vocabquiz = {
  id: "vocabquiz",
  options: () => options({ questions: QUESTIONS }),

  create(payload, { recent }) {
    const setup = readSetup(payload, recent);
    const asked = setup.words.slice(0, QUESTIONS);
    const pool = vocabWords(setup.theme);
    const questions = asked.map((word) => {
      // Medium and hard: in a mixed game the choices still come from the word's theme, so they
      // look alike; easy mixes themes.
      const near = setup.difficulty === "easy" ? pool : pool.filter((w) => w.theme === word.theme);
      const others = shuffle(near.filter((w) => w.id !== word.id && w[setup.to] !== word[setup.to]));
      const choices = [word.id];
      for (const other of others) {
        if (choices.length === 4) break;
        if (!choices.some((id) => pool.find((w) => w.id === id)[setup.to] === other[setup.to])) choices.push(other.id);
      }
      return { word: word.id, choices: shuffle(choices), answer: null };
    });
    return {
      state: {
        from: setup.from, to: setup.to, theme: setup.theme, themeLabel: setup.themeLabel, difficulty: setup.difficulty,
        questions, current: 0, correct: 0, seen: asked.map((w) => w.id)
      }
    };
  },

  act(state, payload) {
    if (payload.action !== "answer") throw new HttpError(400, "action must be answer.");
    const question = state.questions[state.current];
    const picked = question.choices[index(payload.choice, question.choices.length, "choice")];
    question.answer = picked;
    const correct = picked === question.word;
    if (correct) state.correct += 1;
    state.current += 1;
    const reply = { correct, answer: question.choices.indexOf(question.word) };
    if (state.current >= state.questions.length) return { status: "finished", score: state.correct, reply };
    return { reply };
  },

  view(state, status) {
    const pool = vocabWords(state.theme);
    const word = (id) => pool.find((w) => w.id === id);
    const question = status === "playing" ? state.questions[state.current] : null;
    return {
      ...header(state),
      number: Math.min(state.current + 1, state.questions.length),
      questions: state.questions.length,
      correct: state.correct,
      question: question && {
        word: shown(word(question.word), state.from),
        choices: question.choices.map((id) => shown(word(id), state.to))
      },
      // The answers given so far, with the right one.
      answered: state.questions.slice(0, state.current).map((q) => ({
        word: shown(word(q.word), state.from),
        answer: shown(word(q.word), state.to),
        given: shown(word(q.answer), state.to),
        correct: q.answer === q.word
      }))
    };
  }
};

// Flashcards: "again" puts the card back three places on (or at the end).
const DECK = { easy: 8, medium: 12, hard: 20 };

export const flashcards = {
  id: "flashcards",
  options: () => options({ decks: DECK }),

  create(payload, { recent }) {
    const setup = readSetup(payload, recent);
    const deck = setup.words.slice(0, DECK[setup.difficulty]).map((w) => w.id);
    return {
      state: {
        from: setup.from, to: setup.to, theme: setup.theme, themeLabel: setup.themeLabel, difficulty: setup.difficulty,
        deck, size: deck.length, flipped: false, known: 0, firstTry: 0, missed: [], seen: [...deck]
      }
    };
  },

  act(state, payload) {
    if (!state.deck.length) throw new HttpError(409, "The deck is done.");
    if (payload.action === "flip") {
      state.flipped = true;
      return {};
    }
    if (payload.action !== "known" && payload.action !== "again") throw new HttpError(400, "action must be flip, known or again.");
    const [card] = state.deck.splice(0, 1);
    state.flipped = false;
    if (payload.action === "again") {
      if (!state.missed.includes(card)) state.missed.push(card);
      state.deck.splice(Math.min(3, state.deck.length), 0, card);
      return {};
    }
    state.known += 1;
    if (!state.missed.includes(card)) state.firstTry += 1;
    if (!state.deck.length) return { status: "finished", score: state.firstTry };
    return {};
  },

  view(state, status) {
    const pool = vocabWords(state.theme);
    const word = (id) => pool.find((w) => w.id === id);
    const card = status === "playing" && state.deck.length ? word(state.deck[0]) : null;
    return {
      ...header(state),
      size: state.size,
      left: state.deck.length,
      known: state.known,
      firstTry: state.firstTry,
      card: card && { front: shown(card, state.from), back: state.flipped ? shown(card, state.to) : null },
      // The cards that needed another go, to practise.
      missed: state.missed.map((id) => ({ from: shown(word(id), state.from), to: shown(word(id), state.to) }))
    };
  }
};
