import assert from "node:assert/strict";
import test from "node:test";
import { LANGS, isPlain, normalize } from "../../src/words/lang.js";
import { displayLetters, loadBank } from "../../src/words/bank.js";
import { loadDictionary } from "../../src/words/dictionary.js";
import { generate as wordsearchGrid, wordsearch } from "../../src/play/wordsearch.js";
import { generate as crosswordGrid, crossword } from "../../src/play/crossword.js";
import { hangman } from "../../src/play/hangman.js";
import { bestMoves, computerMove, tictactoe, winner } from "../../src/play/tictactoe.js";
import { check, numbers, points, solve } from "../../src/play/numbers.js";
import { checkout, darts, replay, segmentAt } from "../../src/play/darts.js";
import { CENTER, PREMIUMS, SIZE, emptyBoard, wordsFormed } from "../../src/tiles/board.js";
import { generateMoves } from "../../src/tiles/movegen.js";
import { checkPlay, choosePlay, tiles } from "../../src/tiles/game.js";

test("normalizing words for boards", () => {
  assert.equal(normalize("éléphant", "fr"), "ELEPHANT");
  assert.equal(normalize("cœur", "fr"), "COEUR");
  assert.equal(normalize("niño", "es"), "NIÑO");
  assert.equal(normalize("pingüino", "es"), "PINGUINO");
  assert.deepEqual(displayLetters("été", "fr"), ["É", "T", "É"]);
  assert.deepEqual(displayLetters("cœur", "fr"), ["C", "O", "E", "U", "R"]);
});

test("the word bank: plain letters, the same themes in every language", () => {
  const ids = loadBank("en").themes.map((t) => t.id);
  for (const lang of Object.keys(LANGS)) {
    const bank = loadBank(lang);
    assert.deepEqual(bank.themes.map((t) => t.id), ids, lang);
    for (const entry of bank.all) {
      assert.ok(isPlain(entry.letters, lang), `${lang} ${entry.word}`);
      assert.ok(entry.letters.length >= 3 && entry.clue.length > 3, `${lang} ${entry.word}`);
    }
    assert.equal(new Set(bank.all.map((e) => e.letters)).size, bank.all.length, `${lang}: duplicate words`);
  }
});

test("word search: every word reads in the grid where it was placed", () => {
  for (const difficulty of ["easy", "medium", "hard"]) {
    const puzzle = wordsearchGrid("fr", loadBank("fr").all, difficulty);
    assert.ok(puzzle.words.length >= 6);
    for (const { letters, r, c, dr, dc } of puzzle.words) {
      const read = [...letters].map((_, i) => puzzle.rows[r + dr * i][c + dc * i]).join("");
      assert.equal(read, letters);
    }
  }
  const { state } = wordsearch.create({ lang: "en", theme: "animals", difficulty: "easy" });
  const w = state.words[0];
  const end = [w.r + w.dr * (w.letters.length - 1), w.c + w.dc * (w.letters.length - 1)];
  assert.equal(wordsearch.act(state, { action: "find", from: end, to: [w.r, w.c] }).reply.found, true, "backwards selection");
  assert.equal(wordsearch.act(state, { action: "find", from: [w.r, w.c], to: end }).reply.found, false, "already found");
});

test("crossword: the grid holds exactly the clued words", () => {
  for (const lang of ["en", "fr", "es"]) {
    const puzzle = crosswordGrid(loadBank(lang).all, 15);
    assert.ok(puzzle.clues.length >= 10, `${lang}: ${puzzle.clues.length} words`);
    const runs = [];
    const scan = (get, height, width, direction) => {
      for (let a = 0; a < height; a += 1) {
        let run = "";
        let start = 0;
        for (let b = 0; b <= width; b += 1) {
          const ch = b < width ? get(a, b) : "#";
          if (ch !== "#") {
            if (!run) start = b;
            run += ch;
          } else {
            if (run.length > 1) runs.push(`${direction}:${direction === "across" ? `${a},${start}` : `${start},${a}`}:${run}`);
            run = "";
          }
        }
      }
    };
    const grid = puzzle.solution;
    scan((r, c) => grid[r][c], puzzle.height, puzzle.width, "across");
    scan((c, r) => grid[r][c], puzzle.width, puzzle.height, "down");
    const clued = puzzle.clues.map((cl) => `${cl.direction}:${cl.r},${cl.c}:${[...Array(cl.length)].map((_, i) =>
      cl.direction === "across" ? grid[cl.r][cl.c + i] : grid[cl.r + i][cl.c]).join("")}`);
    assert.deepEqual(runs.sort(), clued.sort(), lang);
  }
  const { state } = crossword.create({ lang: "es", difficulty: "easy" });
  const clue = state.clues[0];
  const es = { lang: "es" };
  const reply = crossword.act(state, { action: "reveal", clue: 0 }, es);
  assert.equal(reply.status, undefined);
  assert.equal(crossword.act(state, { action: "check" }, es).reply.wrong.length, 0);
  assert.ok(state.fill[clue.r].includes(state.solution[clue.r][clue.c]));
  const solved = crossword.act(state, { action: "save", fill: state.solution }, es);
  assert.equal(solved.status, "won");
});

test("hangman: the word stays hidden until the end", () => {
  const { state } = hangman.create({ lang: "fr", theme: "animals", difficulty: "hard" });
  const view = hangman.view(state, "playing", "fr");
  assert.equal(view.word, null);
  assert.ok(view.pattern.every((ch) => ch === null));
  let result = {};
  for (const letter of new Set(state.letters)) result = hangman.act(state, { action: "guess", letter }, { lang: "fr" });
  assert.equal(result.status, "won");
  const lost = hangman.create({ lang: "en", difficulty: "hard" }).state;
  const wrong = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].filter((ch) => !lost.letters.includes(ch));
  for (const letter of wrong.slice(0, 4)) result = hangman.act(lost, { action: "guess", letter }, { lang: "en" });
  assert.equal(result.status, "lost");
});

test("tic-tac-toe: the unbeatable level never loses", () => {
  assert.deepEqual(winner("XXXOO...."), { mark: "X", line: [0, 1, 2] });
  assert.deepEqual(bestMoves("XX.OO...."), [5], "O completes its own row rather than blocking X");
  for (let game = 0; game < 150; game += 1) {
    let board = ".........";
    let turn = game % 2 ? "O" : "X";
    while (!winner(board)) {
      const free = [...board].flatMap((ch, i) => (ch === "." ? [i] : []));
      const i = turn === "O" ? computerMove(board, "hard") : free[Math.floor(Math.random() * free.length)];
      board = `${board.slice(0, i)}${turn}${board.slice(i + 1)}`;
      turn = turn === "X" ? "O" : "X";
    }
    assert.notEqual(winner(board).mark, "X", board);
  }
  const { state } = tictactoe.create({ mode: "local" });
  tictactoe.act(state, { action: "move", cell: 0 });
  assert.equal(state.turn, "O");
});

test("number target: the solver, checking and points", () => {
  const best = solve([100, 75, 2, 6, 3, 8], 952);
  assert.equal(best.distance, 0);
  assert.deepEqual(check([1, 2, 3, 4, 5, 6], [{ a: 5, op: "*", b: 6 }]).sort((a, b) => a - b), [1, 2, 3, 4, 30]);
  assert.throws(() => check([1, 2, 3, 4, 5, 6], [{ a: 2, op: "-", b: 5 }]), /whole positive/);
  assert.throws(() => check([1, 2, 3, 4, 5, 6], [{ a: 7, op: "+", b: 1 }]), /not one of/);
  assert.throws(() => check([1, 2, 3, 4, 5, 6], [{ a: 5, op: "/", b: 2 }]), /whole positive/);
  assert.deepEqual([0, 3, 5, 9, 10, 11].map(points), [10, 7, 7, 5, 5, 0]);
  const { state } = numbers.create({ large: 2 });
  assert.equal(state.numbers.length, 6);
  const result = numbers.act(state, { action: "answer", steps: [], value: state.numbers[0] });
  assert.ok(["won", "finished", "lost"].includes(result.status));
  assert.ok(state.solution.distance <= Math.abs(state.numbers[0] - state.target));
});

test("darts: board geometry, checkouts and bust rules", () => {
  assert.deepEqual(segmentAt(0, 0), { s: 25, m: 2 });
  assert.deepEqual(segmentAt(0, 103), { s: 20, m: 3 });
  assert.deepEqual(segmentAt(0, -166), { s: 3, m: 2 });
  assert.deepEqual(segmentAt(0, 300), { s: 0, m: 1 });
  assert.equal(checkout(171), null);
  assert.equal(checkout(170).length, 3);
  assert.equal(checkout(40).length, 1);
  const { state } = darts.create({ mode: "local", players: ["A", "B"] });
  state.darts = [...Array(3).fill({ s: 20, m: 3 }), ...Array(3).fill({ s: 1, m: 1 })];   // A 180, B 3
  let now = replay(state);
  assert.equal(now.players[0].left, 321);
  assert.equal(now.players[1].left, 498);
  // A: 321 - 180 = 141 (B misses), then T20 T19 12 leaves 12.
  state.darts.push(...Array(3).fill({ s: 20, m: 3 }), ...Array(3).fill({ s: 0, m: 1 }));
  state.darts.push({ s: 20, m: 3 }, { s: 19, m: 3 }, { s: 12, m: 1 });
  now = replay(state);
  assert.equal(now.players[0].left, 12);
  state.darts.push(...Array(3).fill({ s: 0, m: 1 }), { s: 12, m: 1 });   // B misses; A's single 12 to zero is a bust
  now = replay(state);
  assert.equal(now.players[0].left, 12);
  assert.equal(now.players[0].visits.at(-1).bust, true);
  state.darts.push(...Array(3).fill({ s: 0, m: 1 }), { s: 6, m: 2 });   // B misses; A's D6 checks out
  assert.equal(replay(state).winner, 0);
  const cpu = darts.create({ mode: "computer", level: "pro" }).state;
  darts.act(cpu, { action: "throw", dart: { s: 20, m: 3 } });
  darts.act(cpu, { action: "throw", dart: { s: 20, m: 3 } });
  darts.act(cpu, { action: "throw", dart: { s: 20, m: 3 } });
  assert.equal(cpu.darts.length, 6, "the computer threw its visit");
  darts.act(cpu, { action: "undo" });
  assert.equal(cpu.darts.length, 2, "undo drops the computer's visit and your last dart");
});

test("word tiles: bonus squares, scoring, and every generated move is legal", () => {
  assert.equal(PREMIUMS[CENTER], "");
  for (let i = 0; i < SIZE * SIZE; i += 1) {
    const r = Math.floor(i / SIZE);
    const c = i % SIZE;
    assert.equal(PREMIUMS[i], PREMIUMS[c * SIZE + r], "diagonal symmetry");
    assert.equal(PREMIUMS[i], PREMIUMS[(SIZE - 1 - r) * SIZE + c], "mirror symmetry");
  }
  const dictionary = loadDictionary("en");
  const p = dictionary.tiles.points;
  const board = emptyBoard();
  const placed = [..."CAT"].map((ch, k) => ({ i: CENTER + k, ch }));
  assert.equal(wordsFormed(board, placed, p).score, p.C + p.A + p.T);
  const blank = [{ i: CENTER, ch: "c" }, { i: CENTER + 1, ch: "A" }, { i: CENTER + 2, ch: "T" }];
  assert.equal(wordsFormed(board, blank, p).score, p.A + p.T, "a blank scores 0");
  assert.equal(wordsFormed(board, [{ i: 0, ch: "A" }, { i: 16, ch: "B" }], p), null, "not in one line");

  const { state } = tiles.create({ lang: "en", difficulty: "hard" });
  state.racks.you = [..."RETAINS"];
  const moves = generateMoves(state.board, state.racks.you, dictionary);
  assert.ok(moves.some((m) => m.placements.length === 7), "a seven-letter opening exists");
  for (const move of moves.slice(0, 200)) {
    const tilesPlayed = move.placements.map(({ i, ch }) => ({ r: Math.floor(i / SIZE), c: i % SIZE, letter: ch.toUpperCase(), blank: ch !== ch.toUpperCase() }));
    assert.equal(checkPlay(state, tilesPlayed, dictionary).score, move.score);
  }
  assert.throws(() => checkPlay(state, [{ r: 0, c: 0, letter: "R" }, { r: 0, c: 1, letter: "E" }], dictionary), /centre/);
  const best = choosePlay(moves, "hard");
  const result = tiles.act(state, {
    action: "play",
    tiles: best.placements.map(({ i, ch }) => ({ r: Math.floor(i / SIZE), c: i % SIZE, letter: ch.toUpperCase(), blank: ch !== ch.toUpperCase() }))
  });
  assert.equal(state.scores.you, best.score);
  assert.equal(state.history.at(-1).who, "computer", "the computer answered");
  assert.equal(state.racks.you.length, 7);
  assert.equal(result.score, best.score);
});
