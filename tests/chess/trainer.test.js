import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Chess } from "chess.js";
import { Trainer } from "../../public/chess/trainer.js";

const { puzzles, categories } = JSON.parse(readFileSync(new URL("../../data/chess/puzzles.json", import.meta.url), "utf8"));

function solveWithHints(puzzle) {
  const trainer = new Trainer(Chess, puzzle, { nodeLimit: 400000, timeLimitMs: 60000 });
  for (let i = 0; i < 40 && !trainer.done; i += 1) {
    const hint = trainer.hint();
    assert.ok(hint, `puzzle ${puzzle.id}: no hint at player move ${trainer.played + 1}`);
    const { result } = trainer.play(hint);
    assert.ok(result === "correct" || result === "solved", `puzzle ${puzzle.id}: ${hint} was ${result}`);
  }
  return trainer.done;
}

test("the catalogue has all 5000 puzzles in six categories", () => {
  assert.equal(puzzles.length, 5000);
  assert.deepEqual(categories.map((c) => c.id),
    ["mate-in-1", "mate-in-2", "mate-in-3", "opening", "endgame", "combination"]);
  assert.deepEqual(puzzles.map((p) => p.id), puzzles.map((_, i) => i + 1));
  for (const p of puzzles) {
    assert.doesNotThrow(() => new Chess(p.fen), `puzzle ${p.id}`);
    assert.ok(p.moves.length > 0);
  }
});

// The full catalogue takes minutes (tools: see README); a sample from every category, with the
// hardest puzzle of each, keeps the test quick.
test("sampled puzzles are solvable by following the hints", () => {
  const sample = categories.flatMap((c) => {
    const list = puzzles.filter((p) => p.category === c.id);
    return [...list.filter((_, i) => i % 97 === 0), list.at(-1)];
  });
  for (const puzzle of sample) assert.ok(solveWithHints(puzzle), `puzzle ${puzzle.id}`);
});

test("any mate is accepted, other moves are not", () => {
  const puzzle = { id: 0, category: "mate-in-1", fen: "6k1/5ppp/8/8/8/8/5PPP/R2R2K1 w - - 0 1", moves: ["a1a8"] };
  assert.equal(new Trainer(Chess, puzzle).play("g2g3").result, "wrong");
  assert.equal(new Trainer(Chess, puzzle).play("d1d8").result, "solved");
  assert.equal(new Trainer(Chess, puzzle).play("a1a8").result, "solved");
  assert.equal(new Trainer(Chess, puzzle).play("a1a9").result, "illegal");
});

test("a mate in two with only the key move: the reply is chosen, then any mate wins", () => {
  const full = puzzles.find((p) => p.category === "mate-in-2" &&
    !new Chess(p.fen).move({ from: p.moves[0].slice(0, 2), to: p.moves[0].slice(2, 4) }).san.endsWith("#"));
  const puzzle = { ...full, moves: [full.moves[0]] };
  const trainer = new Trainer(Chess, puzzle, { nodeLimit: 400000 });
  const first = trainer.play(puzzle.moves[0]);
  assert.equal(first.result, "correct");
  assert.ok(first.reply, "the opponent replied");
  const mate = trainer.hint();
  assert.equal(trainer.play(mate).result, "solved");
});

test("an illegal reply in the puzzle data leaves the line instead of failing", () => {
  const puzzle = { id: 0, category: "opening", fen: new Chess().fen(), moves: ["e2e4", "e2e4", "d2d4"] };
  const trainer = new Trainer(Chess, puzzle);
  const first = trainer.play("e2e4");
  assert.equal(first.result, "correct");
  assert.ok(first.reply);
  assert.equal(trainer.onBook, false);
});

test("searches stop at the time limit", () => {
  const hardest = puzzles.filter((p) => p.category === "mate-in-3").at(-1);
  const trainer = new Trainer(Chess, hardest, { nodeLimit: Infinity, timeLimitMs: 300 });
  const start = Date.now();
  const fen = trainer.fen;
  trainer.mateMove();
  assert.ok(Date.now() - start < 2000, `took ${Date.now() - start} ms`);
  assert.equal(trainer.fen, fen, "a search stopped half-way leaves the position as it was");
});

test("lines that are not mates follow the book", () => {
  const puzzle = puzzles.find((p) => p.category === "combination" && p.moves.length >= 3);
  const trainer = new Trainer(Chess, puzzle);
  const other = new Chess(puzzle.fen).moves({ verbose: true })
    .map((m) => m.from + m.to + (m.promotion ?? "")).find((m) => m !== puzzle.moves[0]);
  assert.equal(trainer.play(other).result, "wrong");
  const right = trainer.play(puzzle.moves[0]);
  assert.equal(right.result, puzzle.moves.length <= 2 ? "solved" : "correct");
  assert.equal(right.reply.from + right.reply.to, puzzle.moves[1].slice(0, 4));
});
