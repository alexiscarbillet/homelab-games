import assert from "node:assert/strict";
import test from "node:test";
import { choose as chooseEight, crazyeights, deal as dealEights, fits } from "../../src/play/crazyeights.js";
import { choose as chooseRami, meldPoints, plan, rami, readMeld } from "../../src/play/rami.js";

const card = (suit, rank, copy = 0) => copy * 52 + suit * 13 + rank;   // suits: spades, hearts, clubs, diamonds
const JOKER = 104;

// Plays a whole game between two computers, checking that no card is ever lost or doubled.
function playOut(engine, choose, total, levels) {
  const { match } = engine;
  const { state } = match.create({});
  for (let n = 0; n < 5000; n += 1) {
    const side = match.turn(state);
    const { over } = match.act(state, side, choose(state, side, levels[side]));
    const all = total === 52 ? [...state.hands.flat(), ...state.stock, ...state.pile]
      : [...state.hands.flat(), ...state.stock, ...state.discard, ...state.melds.flatMap((m) => m.cards.map((c) => c.id))];
    assert.equal(all.length, total, "every card once");
    assert.equal(new Set(all).size, total, "every card once");
    if (over) return over;
  }
  return assert.fail("the game never ended");
}

test("crazy 8: what fits, an 8 names the suit, the 2s add up", () => {
  const { match } = crazyeights;
  const fresh = dealEights();
  assert.deepEqual(fresh.hands.map((h) => h.length), [7, 7]);
  assert.ok(![0, 1, 7, 10].includes(fresh.pile[0] % 13), "the first card is a plain one");

  const state = dealEights();
  Object.assign(state, {
    hands: [[card(0, 4), card(0, 1), card(2, 7), card(3, 9)], [card(1, 1), card(2, 5), card(0, 9)]],
    pile: [card(0, 5)], suit: 0, stock: [card(2, 3), card(3, 3), card(1, 12), card(0, 11)], turn: 0
  });
  assert.ok(fits(state, card(0, 4)) && fits(state, card(2, 5)) && fits(state, card(3, 7)) && !fits(state, card(1, 1)));
  assert.throws(() => match.act(state, 0, { action: "play", card: card(3, 9) }), /does not fit/);
  assert.throws(() => match.act(state, 0, { action: "play", card: card(2, 7) }), /Name a suit/);
  assert.throws(() => match.act(state, 0, { action: "play", card: card(2, 5) }), /not in your hand/);
  match.act(state, 0, { action: "play", card: card(2, 7), suit: 1 });
  assert.deepEqual([state.suit, state.turn], [1, 1], "the 8 asks for hearts");
  match.act(state, 1, { action: "play", card: card(1, 1) });
  assert.deepEqual([state.pending, state.turn], [2, 0]);
  assert.deepEqual(match.view(state, 0, false).playable, [card(0, 1)], "only a 2 answers a 2");
  match.act(state, 0, { action: "play", card: card(0, 1) });
  assert.equal(state.pending, 4);
  const { reply } = match.act(state, 1, { action: "draw" });
  assert.equal(reply.cards.length, 4);
  assert.deepEqual([state.pending, state.turn, state.hands[1].length], [0, 0, 6]);
  const seen = match.view(state, 0, false);
  assert.deepEqual([seen.theirCount, seen.theirHand, seen.log.at(-1)], [6, null, { side: "them", draw: 4, forced: true }]);
});

test("crazy 8: jacks and aces play again, the drawn card, the last card wins", () => {
  const { match } = crazyeights;
  const state = dealEights();
  Object.assign(state, {
    hands: [[card(3, 10), card(3, 0), card(1, 4), card(3, 6)], [card(2, 2), card(2, 4)]],
    pile: [card(3, 5)], suit: 3, stock: [card(1, 8), card(3, 9)], turn: 0
  });
  match.act(state, 0, { action: "play", card: card(3, 10) });
  assert.equal(state.turn, 0, "a jack plays again");
  match.act(state, 0, { action: "play", card: card(3, 0) });
  assert.equal(state.turn, 0, "so does an ace");
  assert.throws(() => match.act(state, 0, { action: "pass" }), /Draw a card first/);
  match.act(state, 0, { action: "draw" });
  assert.equal(state.drawn, card(3, 9), "the 10 of diamonds fits");
  assert.deepEqual(match.view(state, 0, false).playable, [card(3, 9)], "only the drawn card");
  assert.throws(() => match.act(state, 0, { action: "draw" }), /drawn already/);
  match.act(state, 0, { action: "pass" });
  assert.equal(state.turn, 1);
  match.act(state, 1, { action: "draw" });
  assert.deepEqual([state.drawn, state.turn], [null, 0], "a card that does not fit ends the turn");
  state.hands[0] = [card(3, 6)];
  assert.deepEqual(match.act(state, 0, { action: "play", card: card(3, 6) }), { over: { winner: 0 } });
  assert.equal(match.view(state, 1, true).theirHand.length, 0);
});

test("crazy 8: whole games end, the computer at every level", () => {
  for (const level of ["easy", "medium", "hard"]) {
    for (let game = 0; game < 20; game += 1) assert.ok([0, 1].includes(playOut(crazyeights, chooseEight, 52, [level, "medium"]).winner));
  }
  const { state } = crazyeights.create({ difficulty: "hard", first: "computer" });
  assert.equal(crazyeights.view(state, "playing").yourTurn, true);
});

test("rami: sets, runs, aces, jokers and their points", () => {
  const run = readMeld([card(0, 2), card(0, 0), card(0, 1)]);
  assert.deepEqual([run.kind, run.cards.map((c) => c.rank), meldPoints(run)], ["run", [0, 1, 2], 6], "A-2-3: the ace counts 1");
  assert.equal(meldPoints(readMeld([card(0, 11), card(0, 12), card(0, 0)])), 31, "Q-K-A: the ace counts 11");
  assert.equal(meldPoints(readMeld([card(0, 0), card(1, 0), JOKER])), 33, "three aces");
  assert.deepEqual(readMeld([card(2, 3), JOKER, card(2, 5)]).cards.map((c) => [c.rank, c.joker]), [[3, false], [4, true], [5, false]]);
  assert.deepEqual(readMeld([card(2, 11), card(2, 12), JOKER]).cards.map((c) => c.rank), [11, 12, 13], "a spare joker goes on top");
  assert.deepEqual(readMeld([card(2, 12), card(2, 0), JOKER]).cards.map((c) => c.rank), [11, 12, 13], "below a top ace");
  for (const bad of [
    [card(0, 3), card(0, 3, 1), card(1, 3)],      // the same suit twice in a set
    [card(0, 3), card(0, 4)],                       // too short
    [card(0, 3), card(0, 4), card(1, 5)],           // two suits in a run
    [card(0, 12), card(0, 0), card(0, 1)],          // K-A-2 goes round the corner
    [card(0, 3), JOKER, JOKER + 1, card(0, 6)],     // two jokers
    [card(0, 3), card(1, 3), card(2, 3), card(3, 3), JOKER]  // a set of five
  ]) assert.equal(readMeld(bad), null, JSON.stringify(bad));
  const best = plan([card(0, 9), card(0, 10), card(0, 11), card(1, 9), card(2, 9), JOKER, card(3, 4)]);
  assert.equal(best.points, 60, "three 10s and J-Q-joker beat 10-J-Q-joker");
});

test("rami: drawing, opening with 51 points, adding, swapping a joker, discarding", () => {
  const { match } = rami;
  const { state } = match.create({});
  assert.deepEqual([state.hands[0].length, state.hands[1].length, state.discard.length, state.stock.length], [13, 13, 1, 81]);
  Object.assign(state, {
    hands: [[card(0, 9), card(0, 10), card(0, 11), card(1, 0), card(2, 0), card(3, 4), card(1, 6)],
      [card(3, 0), card(2, 6), card(2, 7), card(2, 8), card(3, 5), card(3, 6), card(3, 7), card(1, 2)]],
    discard: [card(3, 0, 1)], stock: [card(0, 1, 1), card(0, 2, 1), JOKER]
  });
  assert.throws(() => match.act(state, 0, { action: "discard", card: card(3, 4) }), /Draw a card first/);
  match.act(state, 0, { action: "draw", from: "discard" });
  assert.throws(() => match.act(state, 0, { action: "draw", from: "stock" }), /drawn already/);
  assert.throws(() => match.act(state, 0, { action: "discard", card: card(3, 0, 1) }), /Keep the card/);
  assert.throws(() => match.act(state, 0, { action: "meld", melds: [[card(1, 0), card(2, 0), card(3, 0, 1)]] }), /these make 33/);
  assert.throws(() => match.act(state, 0, { action: "add", meld: 0, cards: [card(3, 4)] }), /First lay down/);
  match.act(state, 0, { action: "meld", melds: [[card(1, 0), card(2, 0), card(3, 0, 1)], [card(0, 9), card(0, 10), card(0, 11)]] });
  assert.equal(state.opened[0], true);
  assert.throws(() => match.act(state, 0, { action: "discard", card: card(3, 0, 1) }), /not all in your hand/);
  match.act(state, 0, { action: "discard", card: card(3, 4) });
  assert.deepEqual([state.turn, state.phase, state.hands[0]], [1, "draw", [card(1, 6)]]);

  match.act(state, 1, { action: "draw", from: "stock" });
  assert.equal(state.hands[1].at(-1), JOKER);
  assert.equal(match.view(state, 1, false).theirHand, null, "the other hand stays hidden");
  assert.throws(() => match.act(state, 1, { action: "meld", melds: [[card(2, 6), card(2, 7), card(2, 8)], [card(3, 5), card(3, 6), card(3, 7)]] }), /these make 45/);
  match.act(state, 1, { action: "meld", melds: [[card(2, 6), card(2, 7), card(2, 8)], [card(3, 5), card(3, 6), card(3, 7), JOKER]] });
  assert.deepEqual(state.melds[3].cards.at(-1), { id: JOKER, rank: 8, suit: 3, joker: true }, "the joker is the 9 of diamonds");
  assert.throws(() => match.act(state, 1, { action: "add", meld: 0, cards: [card(3, 0)] }), /do not fit/);
  match.act(state, 1, { action: "discard", card: card(1, 2) });

  match.act(state, 0, { action: "draw", from: "stock" });
  state.hands[0].push(card(3, 8));
  assert.throws(() => match.act(state, 0, { action: "swap", meld: 3, card: card(1, 6) }), /stands for/);
  match.act(state, 0, { action: "swap", meld: 3, card: card(3, 8) });
  assert.ok(state.hands[0].includes(JOKER));
  assert.equal(state.melds[3].cards.some((c) => c.joker), false);
  match.act(state, 0, { action: "add", meld: 1, cards: [JOKER] });
  state.hands[0] = [card(0, 12)];
  assert.deepEqual(match.act(state, 0, { action: "add", meld: 1, cards: [card(0, 12)] }), { over: { winner: 0 } }, "the last card laid down wins");
  const seen = match.view(state, 1, true);
  assert.deepEqual([seen.melds.length, seen.melds[0].mine, seen.theirHand], [4, false, []]);
});

test("rami: whole games end, the computer at every level", () => {
  for (const level of ["easy", "medium", "hard"]) {
    for (let game = 0; game < 12; game += 1) assert.ok([0, 1, null].includes(playOut(rami, chooseRami, 108, [level, "medium"]).winner));
  }
  const { state } = rami.create({ difficulty: "easy", first: "computer" });
  const view = rami.view(state, "playing");
  assert.deepEqual([view.yourTurn, view.phase, view.hand.length], [true, "draw", 13]);
});
