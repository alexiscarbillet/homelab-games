// Hangman: guess the hidden word letter by letter. The word stays on the server until the game
// ends, so it cannot be read from the page. Lives: easy 8, medium 6, hard 4. The clue can be
// shown as a hint (it counts in the stats).
import { HttpError } from "../http.js";
import { choice } from "../plays.js";
import { displayLetters, themeLabel } from "../words/bank.js";
import { LANGS } from "../words/lang.js";
import { DIFFICULTIES, readLangTheme, wordOptions } from "./common.js";

const LIVES = { easy: 8, medium: 6, hard: 4 };

export const hangman = {
  id: "hangman",
  options: () => wordOptions({ lives: LIVES }),

  create(payload) {
    const { lang, theme, words } = readLangTheme(payload);
    const difficulty = choice(payload.difficulty, DIFFICULTIES, "difficulty", "medium");
    const pool = words.filter((w) => w.letters.length >= (difficulty === "easy" ? 3 : 5));
    const entry = pool[Math.floor(Math.random() * pool.length)];
    return {
      lang,
      state: {
        word: entry.word, letters: entry.letters, clue: entry.clue, theme: themeLabel(lang, theme),
        difficulty, lives: LIVES[difficulty], guessed: [], wrong: 0, hint: false
      }
    };
  },

  act(state, payload, { lang }) {
    if (payload.action === "hint") {
      state.hint = true;
      return {};
    }
    if (payload.action !== "guess") throw new HttpError(400, "action must be guess or hint.");
    const letter = typeof payload.letter === "string" ? payload.letter.toUpperCase() : "";
    if (letter.length !== 1 || !LANGS[lang].alphabet.includes(letter)) {
      throw new HttpError(400, "letter must be one letter of the alphabet.");
    }
    if (state.guessed.includes(letter)) return { reply: { repeated: true } };
    state.guessed.push(letter);
    const hit = state.letters.includes(letter);
    if (!hit) state.wrong += 1;
    if ([...state.letters].every((ch) => state.guessed.includes(ch))) {
      return { status: "won", score: state.lives - state.wrong, reply: { hit } };
    }
    if (state.wrong >= state.lives) return { status: "lost", score: 0, reply: { hit } };
    return { reply: { hit } };
  },

  view(state, status, lang) {
    const over = status !== "playing";
    const shown = displayLetters(state.word, lang);
    return {
      theme: state.theme,
      difficulty: state.difficulty,
      lives: state.lives,
      wrong: state.wrong,
      guessed: state.guessed,
      pattern: [...state.letters].map((ch, i) => (over || state.guessed.includes(ch) ? shown[i] : null)),
      clue: state.hint || over ? state.clue : null,
      hint: state.hint,
      word: over ? state.word : null
    };
  }
};
