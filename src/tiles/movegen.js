// Every legal play for a rack (Appel & Jacobson, "The World's Fastest Scrabble Program", 1988):
// for each row (then each column, by reading the board transposed), compute which letters may go
// on each empty square without making a bad cross word, take the "anchor" squares next to tiles
// already down, build every left part that fits before an anchor from the rack, and extend it to
// the right through the trie, over tiles already on the board. Words are scored with
// board.js's wordsFormed, the same function that checks the player's plays.
import { CENTER, SIZE, wordsFormed } from "./board.js";

export function generateMoves(board, rack, dictionary) {
  const { trie, tiles } = dictionary;
  const letters = tiles.alphabet;
  const N = letters.length;
  const ALL = (2 ** N) - 1;
  const counts = new Array(N).fill(0);
  let blanks = 0;
  for (const ch of rack) {
    if (ch === "?") blanks += 1;
    else counts[trie.index.get(ch)] += 1;
  }
  const code = board.map((ch) => (ch ? trie.index.get(ch.toUpperCase()) : -1));
  const empty = board.every((ch) => ch === "");
  const found = new Map();

  for (const across of [true, false]) {
    const sq = (r, c) => (across ? r * SIZE + c : c * SIZE + r);
    const get = (r, c) => (r < 0 || c < 0 || r >= SIZE || c >= SIZE ? -1 : code[sq(r, c)]);

    // Cross-checks: letters allowed on (r, c) by the word running across this line.
    const mask = new Array(SIZE * SIZE).fill(ALL);
    const anchor = new Array(SIZE * SIZE).fill(false);
    for (let r = 0; r < SIZE; r += 1) {
      for (let c = 0; c < SIZE; c += 1) {
        if (get(r, c) !== -1) continue;
        const k = r * SIZE + c;
        const hasNeighbour = get(r - 1, c) !== -1 || get(r + 1, c) !== -1 || get(r, c - 1) !== -1 || get(r, c + 1) !== -1;
        anchor[k] = empty ? sq(r, c) === CENTER : hasNeighbour;
        if (get(r - 1, c) === -1 && get(r + 1, c) === -1) continue;
        let top = r;
        while (get(top - 1, c) !== -1) top -= 1;
        const above = [];
        for (let rr = top; rr < r; rr += 1) above.push(get(rr, c));
        const below = [];
        for (let rr = r + 1; get(rr, c) !== -1; rr += 1) below.push(get(rr, c));
        const prefix = trie.walk(above);
        let allowed = 0;
        if (prefix >= 0) {
          for (let child = trie.first[prefix]; child; child = trie.next[child]) {
            const end = trie.walk(below, child);
            if (end >= 0 && trie.terminal[end]) allowed |= 1 << trie.letter[child];
          }
        }
        mask[k] = allowed;
      }
    }

    for (let r = 0; r < SIZE; r += 1) {
      const line = [];   // [column, letter, blank] of the tiles laid so far
      const record = () => {
        const placements = line.map(([c, l, blank]) => {
          const ch = letters[l];
          return { i: sq(r, c), ch: blank ? ch.toLowerCase() : ch };
        });
        const key = placements.map((p) => `${p.i}${p.ch}`).sort().join(",");
        if (found.has(key)) return;
        const result = wordsFormed(board, placements, tiles.points);
        if (result) found.set(key, { placements, ...result });
      };

      const extendRight = (node, c, anchorCol) => {
        if (c >= SIZE || get(r, c) === -1) {
          if (c > anchorCol && trie.terminal[node]) record();
          if (c >= SIZE) return;
          const allowed = mask[r * SIZE + c];
          for (let child = trie.first[node]; child; child = trie.next[child]) {
            const l = trie.letter[child];
            if (!(allowed & (1 << l))) continue;
            if (counts[l] > 0) {
              counts[l] -= 1;
              line.push([c, l, false]);
              extendRight(child, c + 1, anchorCol);
              line.pop();
              counts[l] += 1;
            }
            if (blanks > 0) {
              blanks -= 1;
              line.push([c, l, true]);
              extendRight(child, c + 1, anchorCol);
              line.pop();
              blanks += 1;
            }
          }
        } else {
          const child = trie.child(node, get(r, c));
          if (child) extendRight(child, c + 1, anchorCol);
        }
      };

      const leftPart = (node, limit, anchorCol, size) => {
        // The left part's tiles sit just before the anchor: shift them into place.
        const shift = line.map((t, i) => [anchorCol - size + i, t[1], t[2]]);
        const saved = line.splice(0, line.length, ...shift);
        extendRight(node, anchorCol, anchorCol);
        line.splice(0, line.length, ...saved);
        if (limit === 0) return;
        for (let child = trie.first[node]; child; child = trie.next[child]) {
          // Left-part squares are empty non-anchors: no tile next to them, so no cross-check.
          const l = trie.letter[child];
          if (counts[l] > 0) {
            counts[l] -= 1;
            line.push([0, l, false]);
            leftPart(child, limit - 1, anchorCol, size + 1);
            line.pop();
            counts[l] += 1;
          }
          if (blanks > 0) {
            blanks -= 1;
            line.push([0, l, true]);
            leftPart(child, limit - 1, anchorCol, size + 1);
            line.pop();
            blanks += 1;
          }
        }
      };

      for (let c = 0; c < SIZE; c += 1) {
        if (!anchor[r * SIZE + c]) continue;
        if (get(r, c - 1) !== -1) {
          let start = c - 1;
          while (get(r, start - 1) !== -1) start -= 1;
          const prefix = [];
          for (let cc = start; cc < c; cc += 1) prefix.push(get(r, cc));
          const node = trie.walk(prefix);
          if (node >= 0) extendRight(node, c, c);
        } else {
          let limit = 0;
          while (c - limit - 1 >= 0 && get(r, c - limit - 1) === -1 && !anchor[r * SIZE + c - limit - 1]) limit += 1;
          leftPart(0, limit, c, 0);
        }
      }
    }
  }
  return [...found.values()];
}
