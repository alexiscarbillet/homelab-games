import assert from "node:assert/strict";
import test from "node:test";
import { chooseMove } from "../../src/versus.js";
import { fourinarow, rules as four } from "../../src/play/fourinarow.js";
import { checkers, rules as draughts } from "../../src/play/checkers.js";
import { count, reversi, rules as discs } from "../../src/play/reversi.js";
import { SHIPS, aim, randomFleet, seabattle } from "../../src/play/seabattle.js";

const random = (list) => list[Math.floor(Math.random() * list.length)];
const play = (rules, moves, from = rules.initial()) => moves.reduce((pos, m) => {
  assert.ok(rules.moves(pos).includes(m), `move ${m}`);
  return rules.play(pos, m);
}, from);

test("four in a row: discs fall, every direction wins, a full board is a draw", () => {
  const up = play(four, [3, 0, 3, 0, 3, 0, 3]);
  assert.deepEqual(four.end(up), { winner: 0 });
  assert.equal(up.line.length, 4);
  assert.deepEqual(four.moves(up), []);
  assert.deepEqual(four.end(play(four, [0, 0, 1, 1, 2, 2, 3])), { winner: 0 });
  assert.deepEqual(four.end(play(four, [0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3])), { winner: 0 }, "diagonal");
  // No line across the edge of the board.
  assert.equal(four.end(play(four, [5, 0, 6, 0, 6, 1, 5, 2])), null);
  const full = { ...four.initial(), board: four.initial().board.map((_, i) => ((Math.floor(i / 7) >> 1) + i) % 2) };
  assert.deepEqual(four.end(full), { winner: null });
});

test("four in a row: the computer takes a win and blocks one", () => {
  for (const difficulty of ["medium", "hard"]) {
    const level = { ...four.levels[difficulty], slip: 0 };
    assert.equal(chooseMove(four, play(four, [0, 6, 0, 6, 0, 5]), level), 0, "wins");
    assert.equal(chooseMove(four, play(four, [0, 6, 0, 6, 0]), level), 0, "blocks");
  }
});

test("checkers: taking is compulsory, goes on, and crowning stops it", () => {
  const start = draughts.initial();
  assert.equal(draughts.moves(start).length, 7);
  assert.equal(start.board.filter((v) => v === 0).length, 12);
  const at = (pieces, turn = 0) => {
    const board = new Array(64).fill(-1);
    for (const [i, v] of Object.entries(pieces)) board[i] = v;
    return { board, turn, chain: null, quiet: 0 };
  };
  const move = (from, to) => from * 64 + to;
  // A man on 42 can take 35 then 19; the other man may not move instead.
  let pos = at({ 42: 0, 56: 0, 35: 1, 19: 1, 1: 1 });
  assert.deepEqual(draughts.moves(pos), [move(42, 28)]);
  pos = draughts.play(pos, move(42, 28));
  assert.equal(pos.turn, 0, "the same side goes on");
  assert.equal(pos.chain, 28);
  assert.deepEqual(draughts.moves(pos), [move(28, 10)]);
  pos = draughts.play(pos, move(28, 10));
  assert.deepEqual([pos.turn, pos.chain, pos.board[19], pos.board[35]], [1, null, -1, -1]);
  // Reaching the last row makes a king and ends the turn, even with another piece to take.
  pos = draughts.play(at({ 17: 0, 10: 1, 12: 1, 40: 1 }), move(17, 3));
  assert.deepEqual([pos.board[3], pos.turn], [2, 1]);
  // A king moves backwards, a man does not.
  assert.equal(draughts.moves(at({ 28: 2, 1: 1 })).length, 4);
  assert.equal(draughts.moves(at({ 28: 0, 1: 1 })).length, 2);
  assert.deepEqual(draughts.end(at({ 28: 0 }, 1)), { winner: 0 }, "no piece left");
  assert.equal(draughts.end({ ...at({ 28: 2, 1: 3 }), quiet: 80 }).winner, null);
});

test("reversi: discs turn over, a blocked side is skipped, most discs win", () => {
  const start = discs.initial();
  assert.deepEqual(discs.moves(start), [19, 26, 37, 44]);
  const pos = discs.play(start, 19);
  assert.deepEqual([count(pos.board, 0), count(pos.board, 1), pos.turn], [4, 1, 1]);
  const board = new Array(64).fill(-1);
  [board[0], board[1], board[8 * 7], board[8 * 7 + 1]] = [0, 1, 0, 1];
  const skipped = discs.play({ board, turn: 0, over: false }, 2);
  assert.deepEqual([skipped.turn, skipped.skipped, skipped.over], [0, true, false]);
  const end = discs.play(skipped, 58);
  assert.equal(end.over, true);
  assert.deepEqual(discs.end(end), { winner: 0 });
});

test("board games: random games always end, whoever plays", () => {
  for (const rules of [four, draughts, discs]) {
    for (let game = 0; game < 25; game += 1) {
      let pos = rules.initial();
      let n = 0;
      while (!rules.end(pos)) {
        pos = rules.play(pos, random(rules.moves(pos)));
        n += 1;
        assert.ok(n < 2000);
      }
    }
  }
});

test("board games: the hard level beats random play", () => {
  for (const rules of [four, draughts, discs]) {
    let won = 0;
    for (let game = 0; game < 4; game += 1) {
      const me = game % 2;
      let pos = rules.initial();
      while (!rules.end(pos)) {
        const level = { ...rules.levels.hard, depth: 4 };
        pos = rules.play(pos, pos.turn === me ? chooseMove(rules, pos, level) : random(rules.moves(pos)));
      }
      if (rules.end(pos).winner === me) won += 1;
    }
    assert.ok(won >= 3, `${won} of 4`);
  }
});

test("against the computer and on one device", () => {
  for (const engine of [fourinarow, checkers, reversi]) {
    const { state } = engine.create({ difficulty: "medium", first: "computer" });
    let view = engine.view(state, "playing");
    assert.equal(view.you, 1, engine.id);
    assert.equal(view.turn, 1, "the computer opened");
    let result = {};
    while (!result.status) {
      result = engine.act(state, { action: "move", move: random(engine.view(state, "playing").moves) });
    }
    view = engine.view(state, result.status);
    assert.deepEqual(view.moves, []);
    assert.equal(result.status, view.winner === null ? "finished" : view.winner === 1 ? "won" : "lost");
    const local = engine.create({ mode: "local" }).state;
    engine.act(local, { action: "move", move: engine.view(local, "playing").moves[0] });
    assert.equal(engine.view(local, "playing").you, 1, "the page turns to the other player");
    assert.throws(() => engine.act(local, { action: "move", move: -5 }), /not possible/);
  }
});

const asPayload = (fleet) => fleet.map((ship) => ({ cell: ship[0], down: ship[1] - ship[0] === 10 }));

test("sea battle: placing, firing, sinking and what each side sees", () => {
  for (let n = 0; n < 50; n += 1) {
    const fleet = randomFleet();
    assert.deepEqual(fleet.map((s) => s.length), SHIPS);
    assert.equal(new Set(fleet.flat()).size, 17, "no overlap");
  }
  const { match } = seabattle;
  const { state } = match.create();
  assert.equal(match.turn(state), null, "both may place");
  const rows = SHIPS.map((_, n) => ({ cell: n * 10, down: false }));
  assert.throws(() => match.act(state, 0, { action: "place", ships: rows.map(() => ({ cell: 0, down: false })) }), /overlap/);
  assert.throws(() => match.act(state, 0, { action: "place", ships: rows.map(() => ({ cell: 8, down: false })) }), /outside/);
  assert.throws(() => match.act(state, 0, { action: "fire", cell: 1 }), /placed first/);
  match.act(state, 1, { action: "place", ships: rows });
  assert.equal(match.turn(state), 0);
  match.act(state, 0, { action: "place", ships: rows });
  assert.equal(match.turn(state), 0);
  assert.deepEqual(match.act(state, 0, { action: "fire", cell: 40 }), { reply: { hit: true, sunk: null } });
  assert.equal(match.turn(state), 0, "a hit gives another shot");
  assert.throws(() => match.act(state, 0, { action: "fire", cell: 40 }), /already/);
  const seen = match.view(state, 0, false);
  assert.deepEqual([seen.shots, seen.sunk, seen.theirFleet], [[{ cell: 40, hit: true }], [], null], "the rest stays hidden");
  assert.equal(match.act(state, 0, { action: "fire", cell: 41 }).reply.sunk, 2);
  assert.deepEqual(match.view(state, 0, false).sunk, [[40, 41]]);
  match.act(state, 0, { action: "fire", cell: 99 });
  assert.equal(match.turn(state), 1);
  assert.deepEqual(match.view(state, 1, false).incoming, [40, 41, 99]);
});

test("sea battle: the computer finishes, and harder levels need fewer shots", () => {
  const average = (difficulty) => {
    let total = 0;
    for (let game = 0; game < 25; game += 1) {
      const state = { fleets: [null, randomFleet()], shots: [[], []] };
      while (!state.fleets[1].flat().every((i) => state.shots[0].includes(i))) {
        const cell = aim(state, 0, difficulty);
        assert.ok(!state.shots[0].includes(cell));
        state.shots[0].push(cell);
      }
      total += state.shots[0].length;
    }
    return total / 25;
  };
  const [easy, hard] = [average("easy"), average("hard")];
  assert.ok(hard < easy - 8, `hard ${hard}, easy ${easy}`);
  // A whole game through the engine.
  const { state } = seabattle.create({ difficulty: "hard", first: "computer" });
  let result = seabattle.act(state, { action: "place", ships: asPayload(randomFleet()) });
  while (!result.status) {
    const fired = new Set(state.game.shots[state.you]);
    result = seabattle.act(state, { action: "fire", cell: random([...Array(100).keys()].filter((i) => !fired.has(i))) });
  }
  assert.ok(["won", "lost"].includes(result.status));
  assert.equal(seabattle.view(state, result.status).theirFleet.length, 5);
});
