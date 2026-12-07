// Word lists for the tile game (data/words/<lang>.txt.gz, built by tools/build-words.mjs), held
// as a trie in typed arrays: first-child / next-sibling links, one byte per letter index. The
// biggest (Spanish, 635k words) is about 1.1M nodes, ~11 MB, built in under half a second.
// Loaded on first use per language and kept.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { LANGS } from "./lang.js";

const DATA = (name) => new URL(`../../data/words/${name}`, import.meta.url);
const cache = new Map();

export class Trie {
  constructor(alphabet) {
    this.alphabet = alphabet;
    this.index = new Map([...alphabet].map((ch, i) => [ch, i]));
    this.size = 1;
    this.grow(1 << 20);
  }

  grow(capacity) {
    const copy = (Type, old) => {
      const next = new Type(capacity);
      if (old) next.set(old.subarray(0, this.size));
      return next;
    };
    this.first = copy(Int32Array, this.first);
    this.next = copy(Int32Array, this.next);
    this.letter = copy(Uint8Array, this.letter);
    this.terminal = copy(Uint8Array, this.terminal);
    this.capacity = capacity;
  }

  // Child of `node` for letter index `l`, or 0 (the root is never a child).
  child(node, l) {
    for (let c = this.first[node]; c; c = this.next[c]) if (this.letter[c] === l) return c;
    return 0;
  }

  insert(word) {
    let node = 0;
    for (const ch of word) {
      const l = this.index.get(ch);
      if (l === undefined) return false;
      let c = this.child(node, l);
      if (!c) {
        if (this.size === this.capacity) this.grow(this.capacity * 2);
        c = this.size++;
        this.letter[c] = l;
        this.next[c] = this.first[node];
        this.first[node] = c;
      }
      node = c;
    }
    this.terminal[node] = 1;
    return true;
  }

  // Node reached by the letter indexes, or -1.
  walk(indexes, from = 0) {
    let node = from;
    for (const l of indexes) {
      node = this.child(node, l);
      if (!node) return -1;
    }
    return node;
  }

  has(word) {
    let node = 0;
    for (const ch of word) {
      const l = this.index.get(ch);
      if (l === undefined) return false;
      node = this.child(node, l);
      if (!node) return false;
    }
    return this.terminal[node] === 1;
  }

  compact() {
    this.grow(this.size);
    return this;
  }
}

export function loadDictionary(lang) {
  if (cache.has(lang)) return cache.get(lang);
  const { alphabet } = LANGS[lang];
  const trie = new Trie(alphabet);
  const text = gunzipSync(readFileSync(DATA(`${lang}.txt.gz`))).toString("utf8");
  let start = 0;
  for (let end = text.indexOf("\n"); end !== -1; end = text.indexOf("\n", start)) {
    if (end > start) trie.insert(text.slice(start, end));
    start = end + 1;
  }
  const dictionary = { lang, trie: trie.compact(), tiles: loadTiles(lang) };
  cache.set(lang, dictionary);
  return dictionary;
}

export function loadTiles(lang) {
  return JSON.parse(readFileSync(DATA(`${lang}.json`), "utf8"));
}

export function loadedLanguages() {
  return [...cache.keys()];
}
