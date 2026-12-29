import assert from "node:assert/strict";
import test from "node:test";
import { GOALS, LENGTHS, LOCK_MS, allCards, quickeye } from "../../src/play/quickeye.js";
import { SYMBOLS, layout } from "../../public/symbols.js";

const shared = ({ mine, pile }) => mine.filter((s) => pile.includes(s));
const wrong = ({ mine, pile }) => mine.find((s) => !pile.includes(s));

test("quick eye: 57 cards of 8 symbols, any two share exactly one", () => {
  const cards = allCards();
  assert.equal(cards.length, 57);
  for (const card of cards) assert.equal(new Set(card).size, 8);
  assert.deepEqual([...new Set(cards.flat())].sort((a, b) => a - b), [...Array(57).keys()]);
  cards.forEach((a, i) => cards.slice(i + 1).forEach((b) => assert.equal(a.filter((s) => b.includes(s)).length, 1)));
});

test("quick eye: 57 different symbols, inside the card and apart from each other", () => {
  assert.equal(SYMBOLS.length, 57);
  assert.equal(new Set(SYMBOLS.map(([sign]) => sign)).size, 57);
  assert.equal(new Set(SYMBOLS.map(([, name]) => name)).size, 57);
  for (const card of allCards()) {
    const spots = layout(card);
    assert.deepEqual(spots, layout(card));
    spots.forEach((a, i) => {
      assert.ok(Math.hypot(a.x - 50, a.y - 50) + a.size / 2 < 50);
      for (const b of spots.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > (a.size + b.size) / 2);
    });
  }
});

test("quick eye alone: every length can be finished, a wrong symbol blocks for two seconds", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1000000 });
  for (const [level, total] of Object.entries(LENGTHS)) {
    const { state } = quickeye.create({ level });
    const view = () => quickeye.view(state, "playing");
    const first = view();
    const tap = (symbol, round = view().round) => quickeye.act(state, { action: "tap", symbol, round });
    assert.deepEqual(tap(wrong(first.cards)).reply, { right: false, wait: LOCK_MS });
    const [symbol] = shared(first.cards);
    t.mock.timers.tick(LOCK_MS - 1);
    assert.deepEqual(tap(symbol).reply, { wait: 1 });
    assert.equal(view().found, 0);
    t.mock.timers.tick(1);
    assert.deepEqual(tap(symbol), { reply: { right: true } });
    assert.deepEqual(view().cards.mine, first.cards.pile, "the pile's card is now yours");
    assert.deepEqual(tap(symbol, first.round).reply, { late: true });
    let result;
    for (let n = 1; n < total; n += 1) result = tap(shared(view().cards)[0]);
    assert.equal(result.status, "won");
    const { found, mistakes, cards } = quickeye.view(state, "won");
    assert.deepEqual([found, mistakes, cards], [total, 1, null]);
  }
  const { state } = quickeye.create({});
  const { cards, round } = quickeye.view(state, "playing");
  const absent = [...Array(57).keys()].find((s) => !cards.mine.includes(s) && !cards.pile.includes(s));
  for (const symbol of [absent, "1", undefined]) assert.throws(() => quickeye.act(state, { action: "tap", symbol, round }), { status: 400 });
});

test("quick eye race: both ready, the first tap counts, the block is one side's only", () => {
  const { match } = quickeye;
  for (const goal of GOALS) {
    const { state } = match.create({ goal });
    const view = (side) => match.view(state, side, false);
    const tap = (side, symbol, round = view(side).round) => match.act(state, side, { action: "tap", symbol, round });
    assert.deepEqual([match.turn(state), view(0).cards], [null, null]);
    assert.throws(() => tap(0, 1), { status: 409 });
    match.act(state, 1, { action: "ready" });
    assert.deepEqual([match.turn(state), view(0).cards, view(1).cards], [0, null, null]);
    match.act(state, 0, { action: "ready" });
    assert.equal(match.turn(state), null);
    assert.deepEqual(view(0).cards.pile, view(1).cards.pile);

    const { round } = view(0);
    const late = shared(view(1).cards)[0];
    assert.deepEqual(tap(0, shared(view(0).cards)[0]).reply, { right: true });
    assert.deepEqual(tap(1, late, round).reply, { late: true });
    assert.deepEqual(view(1).scores, { you: 0, them: 1 });
    assert.equal(tap(0, wrong(view(0).cards)).reply.right, false);
    assert.equal(tap(1, shared(view(1).cards)[0]).reply.right, true, "the other side is not blocked");
    // The longest race there is: goal - 1 all.
    state.game.locked = [0, 0];
    for (let n = 1; n < goal - 1; n += 1) for (const side of [0, 1]) tap(side, shared(view(side).cards)[0]);
    assert.deepEqual(state.scores, [goal - 1, goal - 1]);
    assert.deepEqual(tap(1, shared(view(1).cards)[0]).over, { winner: 1 });
    assert.equal(match.view(state, 0, true).cards, null);
  }
  const { state } = quickeye.create({ mode: "local", goal: 5 });
  const view = () => quickeye.view(state, "playing");
  const tap = (side, symbol, { round } = view()) => quickeye.act(state, { action: "tap", side, symbol, round });
  const find = (side) => shared({ mine: view().cards.hands[side], pile: view().cards.pile })[0];
  assert.throws(() => tap(2, find(0)), { status: 400 });
  const before = view();
  const late = find(1);
  assert.deepEqual(tap(0, find(0)).reply, { right: true });
  assert.deepEqual(tap(1, late, before).reply, { late: true });
  for (let n = 0; n < 4; n += 1) tap(1, find(1));
  assert.equal(tap(1, find(1)).status, "finished");
  const over = quickeye.view(state, "finished");
  assert.deepEqual([over.winner, over.scores, over.cards], [1, [1, 5], null]);
  assert.throws(() => match.create({ goal: 50 }), { status: 400 });
});
