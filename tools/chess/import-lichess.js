// Builds data/chess/puzzles.json from the Lichess puzzle database, which Lichess releases under
// CC0 (public domain): https://database.lichess.org/#puzzles
//
//   node tools/chess/import-lichess.js <lichess_db_puzzle.csv.zst> [data/chess/puzzles.json]
//
// The same input gives the same file: puzzles are picked by a hash of their Lichess id, not at
// random. Each row's FEN is the position before the opponent's move; the first of its moves is
// that move, so it is played here and the rest is the solution.
import { readFileSync, writeFileSync } from "node:fs";
import { zstdDecompressSync } from "node:zlib";
import { Chess } from "chess.js";

const CATEGORIES = [
  { id: "mate-in-1", label: "Mate in one", prompt: "Mate in one.", count: 600, test: (t) => t.has("mateIn1") },
  { id: "mate-in-2", label: "Mate in two", prompt: "Mate in two.", count: 1500, test: (t) => t.has("mateIn2") },
  { id: "mate-in-3", label: "Mate in three", prompt: "Mate in three.", count: 800, test: (t) => t.has("mateIn3") },
  { id: "opening", label: "Opening traps", prompt: "Opening trap.", count: 600, test: (t) => t.has("opening") && !t.has("mate") },
  { id: "endgame", label: "Endgames", prompt: "Endgame.", count: 800, test: (t) => t.has("endgame") && !t.has("mate") },
  { id: "combination", label: "Combinations", prompt: "Combination.", count: 700,
    test: (t) => t.has("sacrifice") && t.has("middlegame") && !t.has("mate") }
];
// Well-tried puzzles only: liked by most players, played often, with a settled rating.
const MIN_POPULARITY = 90;
const MIN_PLAYS = 1000;
const MAX_RATING_DEVIATION = 80;
// Picks are spread evenly over rating bands of this width, so every level gets puzzles.
const BAND = 100;

const [input, output = "data/chess/puzzles.json"] = process.argv.slice(2);
if (!input) {
  console.error("usage: node tools/chess/import-lichess.js <lichess_db_puzzle.csv.zst> [output]");
  process.exit(2);
}

function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

// The file is a seekable Zstandard archive: many small frames, then a seek table in a skippable
// frame. Node's decoder stops after one frame, so each frame is found and decoded on its own.
function* frames(data) {
  for (let at = 0; at < data.length;) {
    const magic = data.readUInt32LE(at);
    if ((magic & 0xfffffff0) === 0x184d2a50) {
      at += 8 + data.readUInt32LE(at + 4);
      continue;
    }
    if (magic !== 0xfd2fb528) throw new Error(`not a Zstandard frame at byte ${at}`);
    const descriptor = data[at + 4];
    const singleSegment = (descriptor >> 5) & 1;
    const contentSizeBytes = [singleSegment, 2, 4, 8][descriptor >> 6];
    let end = at + 5 + (singleSegment ? 0 : 1) + [0, 1, 2, 4][descriptor & 3] + contentSizeBytes;
    for (let last = 0; !last;) {
      const block = data.readUIntLE(end, 3);
      last = block & 1;
      // An RLE block (type 1) holds one byte; raw and compressed blocks hold their size.
      end += 3 + (((block >> 1) & 3) === 1 ? 1 : block >> 3);
    }
    if ((descriptor >> 2) & 1) end += 4;
    yield data.subarray(at, end);
    at = end;
  }
}

function* lines(path) {
  let rest = "";
  for (const frame of frames(readFileSync(path))) {
    const text = rest + zstdDecompressSync(frame).toString("utf8");
    const parts = text.split("\n");
    rest = parts.pop();
    yield* parts;
  }
  if (rest) yield rest;
}

// category id -> band -> candidates, each band trimmed to the lowest hashes it could ever need.
const pools = new Map(CATEGORIES.map((c) => [c.id, new Map()]));
function keep(category, row) {
  const bands = pools.get(category.id);
  const band = Math.floor(row.rating / BAND);
  const list = bands.get(band) ?? [];
  list.push(row);
  if (list.length > 2 * category.count) {
    list.sort((a, b) => a.hash - b.hash);
    list.length = category.count;
  }
  bands.set(band, list);
}

let header = null;
let rows = 0;
for (const raw of lines(input)) {
  const line = raw.replace(/\r$/, "");
  if (!header) {
    header = Object.fromEntries(line.split(",").map((name, i) => [name, i]));
    continue;
  }
  const cells = line.split(",");
  if (cells.length < Object.keys(header).length) continue;
  rows += 1;
  if (Number(cells[header.Popularity]) < MIN_POPULARITY) continue;
  if (Number(cells[header.NbPlays]) < MIN_PLAYS) continue;
  if (Number(cells[header.RatingDeviation]) > MAX_RATING_DEVIATION) continue;
  const themes = new Set(cells[header.Themes].split(" "));
  const category = CATEGORIES.find((c) => c.test(themes));
  if (!category) continue;
  const id = cells[header.PuzzleId];
  keep(category, { lichess: id, fen: cells[header.FEN], moves: cells[header.Moves].split(" "),
    rating: Number(cells[header.Rating]), hash: hash(id) });
}

// Round robin over the rating bands, lowest hash first in each, until the category is full.
function pick(category) {
  const bands = [...pools.get(category.id).entries()].sort(([a], [b]) => a - b)
    .map(([, list]) => list.sort((a, b) => a.hash - b.hash));
  const picked = [];
  for (let round = 0; picked.length < category.count && bands.some((list) => round < list.length); round += 1) {
    for (const list of bands) if (round < list.length && picked.length < category.count) picked.push(list[round]);
  }
  if (picked.length < category.count) throw new Error(`${category.id}: only ${picked.length} of ${category.count}`);
  return picked.sort((a, b) => a.rating - b.rating || a.hash - b.hash);
}

const uci = (m) => m.from + m.to + (m.promotion ?? "");
const toMove = (text) => ({ from: text.slice(0, 2), to: text.slice(2, 4), promotion: text[4] });

const puzzles = [];
for (const category of CATEGORIES) {
  for (const row of pick(category)) {
    const game = new Chess(row.fen);
    game.move(toMove(row.moves[0]));
    const fen = game.fen();
    const side = game.turn() === "w" ? "White" : "Black";
    const line = row.moves.slice(1).map((m) => game.move(toMove(m)));
    puzzles.push({
      id: puzzles.length + 1,
      category: category.id,
      fen,
      moves: line.map(uci),
      rating: row.rating,
      prompt: `${category.prompt} ${side} to move.`,
      line: line.map((m) => m.san).join(" "),
      lichess: row.lichess
    });
  }
}

const source = "Lichess puzzle database (CC0), https://database.lichess.org/#puzzles";
const categories = CATEGORIES.map(({ id, label }) => ({ id, label }));
writeFileSync(output, `${JSON.stringify({ source, categories, puzzles })}\n`);
console.log(`${rows} rows read, ${puzzles.length} puzzles written to ${output}`);
