import assert from "node:assert/strict";
import test from "node:test";
import { around, minesweeper } from "../../src/play/minesweeper.js";
import { merge, slide } from "../../src/play/merge.js";
import { deduce, nonogram, randomPattern, runs, solve } from "../../src/play/nonogram.js";
import { PICTURES } from "../../src/play/pictures.js";
import { deal, solitaire, targets } from "../../src/play/solitaire.js";
import { loadDailyWords, marks } from "../../src/daily.js";
import { loadDictionary } from "../../src/words/dictionary.js";

test("minesweeper: the first tap is safe, numbers are right, flags protect", () => {
  for (const level of ["easy", "medium", "hard"]) {
    const { state } = minesweeper.create({ level });
    assert.deepEqual(minesweeper.act(state, { action: "open", cell: 0 }), {});
    assert.equal(new Set(state.field).size, state.mines);
    const { cells } = minesweeper.view(state, "playing");
    assert.equal(cells[0], 0);
    assert.ok(!cells.includes("mine"), "mines stay hidden");
    cells.forEach((v, i) => {
      if (typeof v === "number") assert.equal(v, around(state, i).filter((k) => state.field.includes(k)).length);
    });
    const [mine] = state.field;
    minesweeper.act(state, { action: "flag", cell: mine });
    assert.deepEqual(minesweeper.act(state, { action: "open", cell: mine }), {}, "a flagged square does not open");
    let result = {};
    for (let i = 0; i < state.width * state.height; i += 1) {
      if (!state.field.includes(i) && !state.open.includes(i)) result = minesweeper.act(state, { action: "open", cell: i });
    }
    assert.equal(result.status, "won");
  }
  // Opening a number with all its flags set opens the rest around it; a wrong flag loses.
  const state = { level: "easy", width: 3, height: 3, mines: 1, field: [0], open: [4], flags: [0], boom: null };
  assert.equal(minesweeper.act(structuredClone(state), { action: "open", cell: 4 }).status, "won");
  const wrong = { ...structuredClone(state), flags: [8] };
  assert.equal(minesweeper.act(wrong, { action: "open", cell: 4 }).status, "lost");
  const view = minesweeper.view(wrong, "lost");
  assert.deepEqual([view.cells[0], view.cells[8]], ["boom", "wrong"]);
});

test("2048: tiles merge once per move, and the score is their sum", () => {
  const row = (...v) => [...v, ...new Array(12).fill(0)];
  assert.deepEqual(slide(row(2, 2, 2, 2), "left").board.slice(0, 4), [4, 4, 0, 0]);
  assert.deepEqual(slide(row(2, 2, 2, 0), "right").board.slice(0, 4), [0, 0, 2, 4]);
  assert.deepEqual(slide(row(4, 2, 2, 0), "left").board.slice(0, 4), [4, 4, 0, 0], "no second merge");
  assert.equal(slide(row(2, 2, 4, 4), "left").gained, 12);
  assert.equal(slide(row(2, 0, 0, 0), "up").moved, false);
  assert.equal(slide(row(2, 0, 0, 0), "down").board[12], 2);
  const { state } = merge.create();
  assert.equal(state.board.filter(Boolean).length, 2);
  let result = {};
  for (let n = 0; !result.status; n += 1) {
    assert.ok(n < 20000);
    result = merge.act(state, { action: "move", direction: ["left", "up", "right", "down"][n % 4] });
  }
  assert.equal(result.score, state.score);
  assert.ok(!state.board.includes(0));
});

test("nonogram: every picture and pattern can be solved without guessing", () => {
  assert.deepEqual(runs("##.#"), [2, 1]);
  assert.deepEqual(runs("...."), [0]);
  assert.equal(deduce("?????", [4]), "?###?");
  assert.equal(deduce("#????", [2, 1]), "##.??");
  assert.equal(deduce("#?#", [1]), null);
  const columns = (rows) => [...rows[0]].map((_, c) => rows.map((r) => r[c]).join(""));
  assert.ok(PICTURES.length >= 30);
  for (const { title, rows } of PICTURES) {
    assert.ok(rows.length === 10 && rows.every((r) => /^[#.]{10}$/.test(r)), title);
    assert.deepEqual(solve(rows.map(runs), columns(rows).map(runs)), rows, title);
  }
  assert.equal(solve([[1], [1]], [[1], [1]]), null, "two answers");
  for (const size of [5, 10, 12]) assert.equal(randomPattern(size).length, size);
});

test("nonogram: the answer stays hidden, checks and wins, pictures do not repeat at once", () => {
  const { state } = nonogram.create({ kind: "picture" });
  const view = nonogram.view(state, "playing");
  assert.deepEqual([view.title, view.solution], [null, null]);
  const r = state.solution.findIndex((row) => row.includes("."));
  const c = state.solution[r].indexOf(".");
  const fill = state.solution.map((row, i) => (i === r ? `${row.slice(0, c)}#${row.slice(c + 1)}` : row));
  assert.deepEqual(nonogram.act(state, { action: "check", fill }).reply.wrong, [[r, c]]);
  assert.throws(() => nonogram.act(state, { action: "save", fill: ["#"] }), /one string/);
  assert.equal(nonogram.act(state, { action: "save", fill: state.solution.map((row) => row.replaceAll(".", "x")) }).status, "won");
  const seen = PICTURES.slice(1).map(({ title }) => ({ title }));
  assert.equal(nonogram.create({}, { recent: () => seen }).state.title, PICTURES[0].title);
});

test("solitaire: the deal, legal moves and undo", () => {
  const table = deal();
  const all = [...table.stock, ...table.piles.flatMap((p) => [...p.down, ...p.up])];
  assert.equal(new Set(all).size, 52);
  assert.deepEqual(table.piles.map((p) => [p.down.length, p.up.length]), [0, 1, 2, 3, 4, 5, 6].map((n) => [n, 1]));
  // Cards: spades 0-12, hearts 13-25, clubs 26-38, diamonds 39-51.
  const empty = () => ({ down: [], up: [] });
  const small = {
    stock: [], waste: [0], home: [0, 0, 0, 0],
    piles: [{ down: [5], up: [12 + 13, 11] }, { down: [], up: [12] }, { down: [], up: [23] }, { down: [], up: [9, 21] }, empty(), empty(), empty()]
  };
  assert.deepEqual(targets(small, "w"), ["h"], "the ace goes home");
  assert.deepEqual(targets(small, "t0:2"), ["t4"], "a king's run goes to an empty pile");
  assert.deepEqual(targets(small, "t1:1"), [], "a king alone on its pile has nowhere better");
  assert.deepEqual(targets(small, "t2:1"), ["t0"], "a red jack on a black queen");
  assert.deepEqual(targets(small, "t3:2"), ["t2"], "a run moves together");
  const state = { draw: 3, moves: 0, undo: [], table: structuredClone(small) };
  solitaire.act(state, { action: "move", from: "t0:2", to: "t5" });
  assert.deepEqual(state.table.piles[0], { down: [], up: [5] }, "the next card turns over");
  assert.deepEqual(state.table.piles[5].up, [25, 11]);
  solitaire.act(state, { action: "undo" });
  assert.deepEqual(state.table, small);
  assert.throws(() => solitaire.act(state, { action: "move", from: "w", to: "t1" }), /cannot go/);
  assert.throws(() => solitaire.act(state, { action: "move", from: "t9:1", to: "h" }), /cannot go/);

  // Going through the stock by threes and turning it over brings back the same order.
  const { state: fresh } = solitaire.create({ draw: 3 });
  const stock = [...fresh.table.stock];
  for (let n = 0; n < 8; n += 1) solitaire.act(fresh, { action: "draw" });
  assert.equal(fresh.table.waste.length, 24);
  solitaire.act(fresh, { action: "draw" });
  assert.deepEqual(fresh.table.stock, stock);
  const view = solitaire.view(fresh, "playing");
  assert.equal(typeof view.stock, "number");
  assert.ok(view.piles.every((p) => typeof p.down === "number"), "face-down cards stay hidden");

  const last = { draw: 1, moves: 0, undo: [], table: { stock: [], waste: [51], home: [13, 13, 12, 11], piles: [{ down: [], up: [50] }, { down: [], up: [38] }, ...Array.from({ length: 5 }, empty)] } };
  assert.equal(solitaire.act(last, { action: "finish" }).status, "won");
});

test("solitaire: cards are never lost, whatever is played", () => {
  for (let game = 0; game < 20; game += 1) {
    const { state } = solitaire.create({ draw: game % 2 ? 1 : 3 });
    for (let n = 0; n < 200; n += 1) {
      const list = Object.entries(solitaire.view(state, "playing").targets).flatMap(([from, to]) => to.map((t) => ({ action: "move", from, to: t })));
      if (state.table.stock.length + state.table.waste.length) list.push({ action: "draw" });
      if (!list.length) break;
      if (solitaire.act(state, list[Math.floor(Math.random() * list.length)]).status) break;
      const { stock, waste, home, piles } = state.table;
      const cards = [...stock, ...waste, ...piles.flatMap((p) => [...p.down, ...p.up]), ...home.flatMap((k, s) => Array.from({ length: k }, (_, i) => s * 13 + i))];
      assert.equal(new Set(cards).size, 52);
      assert.equal(cards.length, 52);
    }
  }
});

test("word of the day: the words and the colours", () => {
  for (const lang of ["en", "fr", "es"]) {
    const words = loadDailyWords(lang);
    const { trie } = loadDictionary(lang);
    assert.ok(words.length >= 365, `${lang}: a year without a repeat`);
    assert.equal(new Set(words.map((w) => w.letters)).size, words.length);
    for (const { word, letters } of words) assert.ok([...letters].length === 5 && trie.has(letters), `${lang} ${word}`);
    assert.deepEqual(loadDailyWords(lang), words, "the same order every time");
  }
  assert.equal(marks("APPLE", "APPLE"), "ggggg");
  assert.equal(marks("LEVEL", "HELLO"), "ygxxy", "a letter counts as often as it is in the word");
  assert.equal(marks("SPEED", "ERASE"), "yxyyx");
});
