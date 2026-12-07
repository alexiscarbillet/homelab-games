// Writes data/sudoku/puzzles.json: PER_RANK puzzles for each rank, every one with a unique solution.
// Seeded, so running it again gives the same file (progress refers to puzzle ids). Usage:
//   node tools/sudoku/generate.mjs
import { writeFileSync } from "node:fs";
import { RANKS, generate, random, solve } from "../../src/sudoku/sudoku.js";

const PER_RANK = 300;
const SEED = 20261206;

const rand = random(SEED);
const puzzles = [];
for (const rank of RANKS) {
  let made = 0;
  let tries = 0;
  while (made < PER_RANK) {
    tries += 1;
    const target = rank.min + Math.floor(rand() * (rank.max - rank.min + 1));
    const result = generate(rand, target);
    if (!result) continue;
    if (solve(result.puzzle).count !== 1) throw new Error("not unique");
    puzzles.push({ id: puzzles.length + 1, rank: rank.id, givens: target, ...result });
    made += 1;
  }
  console.log(`${rank.id}: ${made} puzzles in ${tries} tries`);
}
const out = {
  ranks: RANKS.map(({ id, label, min, max }) => ({ id, label, min, max })),
  puzzles
};
writeFileSync(new URL("../../data/sudoku/puzzles.json", import.meta.url), `${JSON.stringify(out)}\n`);
console.log(`${puzzles.length} puzzles`);
