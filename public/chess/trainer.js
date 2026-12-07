// Puzzle checking, shared by the browser and the tests. `Chess` is the chess.js class, passed in
// so this module has no import path (browser: /vendor/chess.js, Node: the npm package).
//
// A puzzle is { fen, moves: [uci...], category }. Even plies of `moves` are the player's, odd
// plies the opponent's replies. For mate categories any move that still forces mate in the moves
// left is accepted (a puzzle may also give only the key move), and when the game leaves the
// puzzle's line the opponent's reply is chosen here. Other categories (openings, endgames,
// combinations) follow the puzzle's line; a checkmating move is always accepted.

export const MATE_IN = { "mate-in-1": 1, "mate-in-2": 2, "mate-in-3": 3 };

class Budget extends Error {}

export function uci(move) {
  return move.from + move.to + (move.promotion ?? "");
}

function toMove(text) {
  return { from: text.slice(0, 2), to: text.slice(2, 4), promotion: text[4] };
}

// Checks first, then captures: mates are found sooner and refutations too.
function ordered(game) {
  const score = (m) => (m.san.includes("#") ? 0 : m.san.includes("+") ? 1 : m.captured ? 2 : 3);
  return game.moves({ verbose: true }).sort((a, b) => score(a) - score(b));
}

// A search budget: nodes and wall-clock time (chess.js computes check and mate for every
// generated move, so a node costs about a millisecond; time is what the player notices).
function budget(nodeLimit, timeLimitMs) {
  return { nodes: 0, limit: nodeLimit, deadline: Date.now() + timeLimitMs };
}

function spend(counter) {
  counter.nodes += 1;
  if (counter.nodes > counter.limit || ((counter.nodes & 15) === 0 && Date.now() > counter.deadline)) {
    throw new Budget();
  }
}

// Can the side to move force mate within n of its moves? Throws Budget when out of budget.
export function forcesMate(game, n, counter = budget(60000, 1000)) {
  for (const move of ordered(game)) {
    spend(counter);
    game.move(move);
    let wins;
    try {   // a Budget thrown deeper must not leave moves on the board
      wins = game.isCheckmate() || (n > 1 && !game.isDraw() && losesToMate(game, n - 1, counter));
    } finally {
      game.undo();
    }
    if (wins) return move;
  }
  return null;
}

// Does every reply of the side to move still allow mate in n?
function losesToMate(game, n, counter) {
  const replies = game.moves({ verbose: true });
  if (replies.length === 0) return game.isCheckmate();
  for (const reply of replies) {
    spend(counter);
    game.move(reply);
    let mated;
    try {
      mated = forcesMate(game, n, counter) !== null;
    } finally {
      game.undo();
    }
    if (!mated) return false;
  }
  return true;
}

export class Trainer {
  // timeLimitMs bounds each search; the browser keeps the default so a move answers quickly.
  constructor(Chess, puzzle, { nodeLimit = 60000, timeLimitMs = 1000 } = {}) {
    this.puzzle = puzzle;
    this.game = new Chess(puzzle.fen);
    this.color = this.game.turn();
    // bookOnly: a position with no forced mate after all: follow its line.
    this.mateIn = puzzle.bookOnly ? 0 : MATE_IN[puzzle.category] ?? 0;
    this.nodeLimit = nodeLimit;
    this.timeLimitMs = timeLimitMs;
    this.ply = 0;          // next index in puzzle.moves while on the book line
    this.onBook = true;
    this.played = 0;       // player moves made
    this.done = false;
  }

  get fen() { return this.game.fen(); }
  get expected() { return this.onBook ? this.puzzle.moves[this.ply] ?? null : null; }

  legal(text) {
    return this.game.moves({ verbose: true }).some((m) => uci(m) === text);
  }

  // A move that forces mate in the moves left (null: none found within the node budget).
  mateMove() {
    const left = this.mateIn - this.played;
    if (left < 1) return null;
    try {
      const move = forcesMate(this.game, left, budget(this.nodeLimit, this.timeLimitMs));
      return move ? uci(move) : null;
    } catch (error) {
      if (error instanceof Budget) return null;
      throw error;
    }
  }

  // Is `text` (uci) a right move here? Does not change the position.
  // Does `text` mate, or (mate puzzles) force mate in the moves left? true, false, or null when
  // the search ran out of budget. Does not change the position.
  forces(text) {
    this.game.move(toMove(text));
    try {
      if (this.game.isCheckmate()) return true;
      const left = this.mateIn - this.played - 1;
      if (left < 1 || this.game.isDraw()) return false;
      return losesToMate(this.game, left, budget(this.nodeLimit, this.timeLimitMs));
    } catch (error) {
      if (error instanceof Budget) return null;
      throw error;
    } finally {
      this.game.undo();
    }
  }

  // Is `text` (uci) a right move here? Mates and moves that still force mate always are. The
  // puzzle's own ("book") move is too, unless the search proves it wrong and finds a sound move
  // instead, in case the data has a wrong move or one refuted by a defence it missed.
  accepts(text) {
    if (!this.legal(text)) return false;
    const book = text === this.expected;
    if (book && this.mateIn === 0) return true;
    const verdict = this.forces(text);
    if (verdict === true) return true;
    if (!book) return false;
    return verdict === null || this.mateMove() === null;
  }

  // The opponent's reply off the book line: one that still allows mate in the moves left (the
  // book's key is not always sound against every defence), preferring one that delays the mate.
  chooseReply() {
    const replies = ordered(this.game);
    const left = this.mateIn - this.played;
    if (left < 1) return replies.find((m) => m.captured) ?? replies[0];
    const counter = budget(this.nodeLimit, this.timeLimitMs);
    const mateAfter = (reply, n) => {
      this.game.move(reply);
      try {
        return forcesMate(this.game, n, counter) !== null;
      } finally {
        this.game.undo();
      }
    };
    try {
      const keeping = replies.filter((reply) => mateAfter(reply, left));
      if (keeping.length > 0) {
        return (left > 1 && keeping.find((reply) => !mateAfter(reply, 1))) || keeping[0];
      }
    } catch (error) {
      if (!(error instanceof Budget)) throw error;
    }
    return replies.find((m) => m.captured) ?? replies[0];
  }

  // The player's move. Returns { result: "illegal" | "wrong" | "correct" | "solved", move, reply }.
  play(text) {
    if (this.done) return { result: "solved" };
    const legal = this.game.moves({ verbose: true }).find((m) => uci(m) === text);
    if (!legal) return { result: "illegal" };
    if (!this.accepts(text)) return { result: "wrong" };

    const move = this.game.move(toMove(text));
    this.played += 1;
    if (this.onBook && text === this.expected) this.ply += 1;
    else this.onBook = false;

    if (this.game.isCheckmate() || this.finishedLine()) return this.solved(move);
    if (this.game.isGameOver()) return { result: "wrong", move };

    // A book reply that is illegal here (bad data) leaves the book line.
    const bookReply = this.expected && this.legal(this.expected) ? this.expected : null;
    const reply = this.game.move(bookReply ? toMove(bookReply) : this.chooseReply());
    if (bookReply) this.ply += 1;
    else this.onBook = false;
    if (this.finishedLine()) return this.solved(move, reply);
    return { result: "correct", move, reply };
  }

  finishedLine() {
    return this.mateIn === 0 && this.onBook && this.ply >= this.puzzle.moves.length;
  }

  solved(move, reply) {
    this.done = true;
    return { result: "solved", move, reply };
  }

  // The next right move (uci) for a hint: the book move, else a forcing mate.
  hint() {
    const book = this.expected;
    if (book && this.accepts(book)) return book;
    return this.mateIn ? this.mateMove() : null;
  }
}
