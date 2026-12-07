// Builds the word-tile game's dictionaries and tile sets from the MIT word lists (devDependencies
// an-array-of-{english,french,spanish}-words, derived from the Letterpress list):
//   data/words/<lang>.txt.gz  normalized words of 2-15 letters, one per line, sorted
//   data/words/<lang>.json    alphabet, number of tiles and points per letter
// Tile counts and points come from how often each letter appears in the language's words of up
// to 8 letters: common letters get more tiles and fewer points. Usage: node tools/build-words.mjs
// With --check (CI) nothing is written: exit 1 if the committed files hold different content.
// The .gz files are compared decompressed, because gzip bytes vary with the OS and zlib build.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { gunzipSync, gzipSync } from "node:zlib";
import { LANGS, isPlain, normalize } from "../src/words/lang.js";

const require = createRequire(import.meta.url);
const SOURCES = { en: "an-array-of-english-words", fr: "an-array-of-french-words", es: "an-array-of-spanish-words" };
const LETTER_TILES = 98;   // plus 2 blanks: 100 tiles
const BLANKS = 2;
const out = (name) => new URL(`../data/words/${name}`, import.meta.url);
const CHECK = process.argv.includes("--check");
let stale = 0;

function check(name, text, gz) {
  let current = null;
  try {
    const bytes = readFileSync(out(name));
    current = (gz ? gunzipSync(bytes) : bytes).toString("utf8");
  } catch { /* missing file: stale */ }
  if (current !== text) {
    console.error(`data/words/${name} is out of date: run node tools/build-words.mjs`);
    stale += 1;
  }
}

function points(frequency) {
  // ~8% (E, A) -> 1 point; every halving of the frequency adds about a point; rare letters jump.
  const r = Math.log2(0.08 / frequency) + 1;
  if (r < 1.6) return 1;
  if (r < 2.6) return 2;
  if (r < 3.4) return 3;
  if (r < 4.2) return 4;
  if (r < 5.0) return 5;
  if (r < 6.0) return 8;
  return 10;
}

function tileCounts(alphabet, frequency) {
  const raw = [...alphabet].map((ch) => frequency[ch] * LETTER_TILES);
  const counts = raw.map((x) => Math.min(12, Math.max(1, Math.floor(x))));
  let total = counts.reduce((a, b) => a + b, 0);
  const order = raw.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; total < LETTER_TILES; k = (k + 1) % order.length) {
    const i = order[k][1];
    if (counts[i] < 12) { counts[i] += 1; total += 1; }
  }
  const byCount = raw.map((x, i) => [x, i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; total > LETTER_TILES; k = (k + 1) % byCount.length) {
    const i = byCount[k][1];
    if (counts[i] > 1) { counts[i] -= 1; total -= 1; }
  }
  return Object.fromEntries([...alphabet].map((ch, i) => [ch, counts[i]]));
}

for (const [lang, { alphabet }] of Object.entries(LANGS)) {
  const source = JSON.parse(readFileSync(require.resolve(`${SOURCES[lang]}/index.json`), "utf8"));
  const words = new Set();
  for (const word of source) {
    if (word !== word.toLowerCase()) continue;          // proper nouns
    const letters = normalize(word, lang);
    if (letters.length >= 2 && letters.length <= 15 && isPlain(letters, lang)) words.add(letters);
  }
  const sorted = [...words].sort();
  const seen = Object.fromEntries([...alphabet].map((ch) => [ch, 0]));
  let letters = 0;
  for (const word of sorted) {
    if (word.length > 8) continue;
    for (const ch of word) { seen[ch] += 1; letters += 1; }
  }
  const frequency = Object.fromEntries([...alphabet].map((ch) => [ch, Math.max(seen[ch], 1) / letters]));
  const tiles = {
    alphabet,
    blanks: BLANKS,
    counts: tileCounts(alphabet, frequency),
    points: Object.fromEntries([...alphabet].map((ch) => [ch, points(frequency[ch])])),
    frequency: Object.fromEntries([...alphabet].map((ch) => [ch, Number(frequency[ch].toFixed(5))])),
    words: sorted.length,
    source: SOURCES[lang]
  };
  const list = `${sorted.join("\n")}\n`;
  const json = `${JSON.stringify(tiles, null, 2)}\n`;
  if (CHECK) {
    check(`${lang}.txt.gz`, list, true);
    check(`${lang}.json`, json, false);
  } else {
    writeFileSync(out(`${lang}.txt.gz`), gzipSync(list, { level: 9 }));
    writeFileSync(out(`${lang}.json`), json);
  }
  console.log(lang, sorted.length, "words;",
    [...alphabet].map((ch) => `${ch}${tiles.counts[ch]}/${tiles.points[ch]}`).join(" "));
}

if (stale) process.exit(1);
