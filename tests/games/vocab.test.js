import assert from "node:assert/strict";
import test from "node:test";
import { VOCAB, VOCAB_LANGS, VOCAB_THEMES, transliterate, vocabWords } from "../../src/words/vocab.js";
import { flashcards, matching, vocabquiz } from "../../src/play/vocab.js";

const none = () => [];
const LANGS = Object.keys(VOCAB_LANGS);

test("vocabulary: every word in all five languages, no repeats in a language", () => {
  assert.deepEqual(LANGS, ["en", "fr", "es", "it", "ru"]);
  assert.ok(VOCAB_THEMES.length >= 12);
  for (const theme of VOCAB_THEMES) assert.ok(vocabWords(theme.id).length >= 12, theme.id);
  for (const lang of LANGS) {
    for (const word of VOCAB) assert.ok(word[lang].trim().length > 0, `${word.id} ${lang}`);
    const texts = VOCAB.map((w) => w[lang].toLowerCase());
    const repeats = texts.filter((t, i) => texts.indexOf(t) !== i);
    assert.deepEqual(repeats, [], `${lang}: the same word twice would make two right answers`);
  }
  for (const word of VOCAB) assert.match(word.ru, /^[а-яё ?!-]+$/i, word.id);
  assert.equal(transliterate("ребёнок"), "rebyonok");
  assert.equal(transliterate("Щука"), "Shchuka");
  assert.equal(vocabWords("nope"), null);
});

test("matching: the pairs are hidden in two shuffled columns, three rounds to win", () => {
  const { state } = matching.create({ from: "en", to: "ru", theme: "animals", difficulty: "easy" }, { recent: none });
  let view = matching.view(state, "playing");
  assert.equal(view.left.length, 4);
  assert.ok(view.right.every((w) => w.reading), "Russian shows its reading");
  assert.equal(view.words, null, "no answer list before the end");
  assert.throws(() => matching.create({ from: "it", to: "it" }, { recent: none }), /two different/);
  let result;
  let wrongDone = false;
  assert.equal(state.rounds, 3);
  for (let round = 0; round < 3; round += 1) {
    for (let i = 0; i < state.left.length; i += 1) {
      if (!wrongDone) {
        const j = state.right.findIndex((id) => id !== state.left[i]);
        assert.equal(matching.act(state, { action: "match", left: i, right: j }).reply.correct, false);
        wrongDone = true;
      }
      result = matching.act(state, { action: "match", left: i, right: state.right.indexOf(state.left[i]) });
    }
  }
  assert.equal(result.status, "won");
  assert.equal(result.score, 12 * 2 - 1);
  view = matching.view(state, "won");
  assert.equal(view.words.length, 12);
  assert.throws(() => matching.act(state, { action: "match", left: 9, right: 0 }), /position/);
});

test("matching: one theme on hard gives two rounds of six", () => {
  const { state } = matching.create({ from: "es", to: "it", theme: "colours", difficulty: "hard" }, { recent: none });
  assert.equal(state.pairs, 6);
  assert.equal(state.rounds, 2);
  assert.equal(matching.view(state, "playing").total, 12);
});

test("vocabulary quiz: four different choices, the answer given only after answering", () => {
  const { state } = vocabquiz.create({ from: "fr", to: "it", theme: "mixed", difficulty: "hard" }, { recent: none });
  assert.equal(state.questions.length, 10);
  let right = 0;
  let result;
  for (let n = 0; n < 10; n += 1) {
    const view = vocabquiz.view(state, "playing");
    assert.equal(view.question.choices.length, 4);
    assert.equal(new Set(view.question.choices.map((c) => c.text)).size, 4);
    assert.ok(!("answer" in view.question));
    const q = state.questions[state.current];
    const pick = n % 2 ? q.choices.indexOf(q.word) : (q.choices.indexOf(q.word) + 1) % 4;
    result = vocabquiz.act(state, { action: "answer", choice: pick });
    assert.equal(result.reply.answer, q.choices.indexOf(q.word));
    if (result.reply.correct) right += 1;
  }
  assert.equal(result.status, "finished");
  assert.equal(result.score, 5);
  assert.equal(right, 5);
  assert.equal(vocabquiz.view(state, "finished").answered.filter((a) => a.correct).length, 5);
});

test("flashcards: the back stays hidden until turned, again brings the card back", () => {
  const { state } = flashcards.create({ from: "it", to: "es", theme: "food", difficulty: "easy" }, { recent: none });
  assert.equal(state.deck.length, 8);
  assert.equal(flashcards.view(state, "playing").card.back, null);
  flashcards.act(state, { action: "flip" });
  assert.ok(flashcards.view(state, "playing").card.back.text);
  const first = state.deck[0];
  flashcards.act(state, { action: "again" });
  assert.equal(state.deck.indexOf(first), 3);
  let result;
  while (state.deck.length) result = flashcards.act(state, { action: "known" });
  assert.equal(result.status, "finished");
  assert.equal(result.score, 7, "the card seen twice does not count");
  assert.equal(flashcards.view(state, "finished").missed.length, 1);
});

test("a new game brings words not seen in the last games first", () => {
  const first = flashcards.create({ from: "en", to: "fr", theme: "colours", difficulty: "easy" }, { recent: none }).state;
  const second = flashcards.create({ from: "en", to: "fr", theme: "colours", difficulty: "easy" }, { recent: () => [first] }).state;
  const overlap = second.deck.filter((id) => first.deck.includes(id));
  assert.equal(overlap.length, 4, "12 colours, 8 a deck: only 4 can repeat");
});
