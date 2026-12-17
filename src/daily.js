// Word of the day under /dailyword/: one five-letter word per day and language, the same for
// everyone, six tries. The day changes at midnight in the server's time zone (TZ).
//   GET  /api/day?lang=en   today's game, how the others did, your stats
//   POST /api/guess         {lang, date, guess}
// Words are compared without accents (É is E). data/bank/daily-<lang>.json holds the words; the
// order is a fixed shuffle, so adding or removing one changes every day's word.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { HttpError, gauges, readJson, sendJson, withTransaction } from "./http.js";
import { loadDictionary } from "./words/dictionary.js";
import { LANGS, isLang, isPlain, normalize } from "./words/lang.js";

export const TRIES = 6;
export const LENGTH = 5;

// mulberry32: the same order on every start.
export function seeded(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function loadDailyWords(lang) {
  const { words } = JSON.parse(readFileSync(new URL(`../data/bank/daily-${lang}.json`, import.meta.url), "utf8"));
  const rand = seeded(20261216);
  for (let i = words.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [words[i], words[j]] = [words[j], words[i]];
  }
  return words.map((word) => ({ word, letters: normalize(word, lang) }));
}

export function localDate(now) {
  const two = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}
export const dayNumber = (date) => Math.round(Date.parse(`${date}T00:00:00Z`) / 86400000);

// One character per letter: g right place, y elsewhere in the word, x not (or no more) in it.
export function marks(guess, answer) {
  const out = new Array(LENGTH).fill("x");
  const left = [];
  for (let i = 0; i < LENGTH; i += 1) {
    if (guess[i] === answer[i]) out[i] = "g";
    else left.push(answer[i]);
  }
  for (let i = 0; i < LENGTH; i += 1) {
    const at = out[i] === "g" ? -1 : left.indexOf(guess[i]);
    if (at < 0) continue;
    out[i] = "y";
    left.splice(at, 1);
  }
  return out.join("");
}

export function daily({ database, clock, root }) {
  const words = Object.fromEntries(Object.keys(LANGS).map((lang) => [lang, loadDailyWords(lang)]));
  const file = (path) => resolve(root, path);
  const answerFor = (lang, date) => words[lang][dayNumber(date) % words[lang].length];
  const find = database.prepare("SELECT * FROM daily_words WHERE user_id = ? AND date = ? AND lang = ?");

  function stats(userId, lang, today) {
    const rows = database.prepare(`
      SELECT date, status, json_array_length(guesses) AS tries FROM daily_words
      WHERE user_id = ? AND lang = ? AND status <> 'playing' ORDER BY date DESC
    `).all(userId, lang);
    // The streak holds until the end of today: not played yet does not break it.
    let streak = 0;
    let expected = dayNumber(today);
    for (const row of rows) {
      const day = dayNumber(row.date);
      if (streak === 0 && day === expected - 1) expected = day;
      if (row.status !== "won" || day !== expected) break;
      streak += 1;
      expected -= 1;
    }
    const tries = new Array(TRIES).fill(0);
    for (const row of rows) if (row.status === "won") tries[row.tries - 1] += 1;
    return { played: rows.length, won: tries.reduce((a, b) => a + b, 0), streak, tries };
  }

  function day(user, lang) {
    const date = localDate(clock());
    const answer = answerFor(lang, date);
    const row = find.get(user.id, date, lang);
    const guesses = row ? JSON.parse(row.guesses) : [];
    const status = row?.status ?? "playing";
    const over = status !== "playing";
    const others = database.prepare(`
      SELECT u.username, d.status, d.guesses FROM daily_words d JOIN users u ON u.id = d.user_id
      WHERE d.date = ? AND d.lang = ? AND d.user_id <> ? ORDER BY u.username
    `).all(date, lang, user.id);
    return {
      date, lang, status, length: LENGTH, tries: TRIES,
      guesses: guesses.map((guess) => ({ guess, marks: marks(guess, answer.letters) })),
      word: over ? answer.word : null,
      // Their colours only once you are done, and never their letters.
      others: others.map((o) => {
        const list = JSON.parse(o.guesses);
        return { name: o.username, status: o.status, tries: list.length, marks: over ? list.map((g) => marks(g, answer.letters)) : null };
      }),
      stats: stats(user.id, lang, date)
    };
  }

  function guess(user, payload) {
    const { lang } = payload;
    if (!isLang(lang)) throw new HttpError(400, "lang must be en, fr or es.");
    const date = localDate(clock());
    if (payload.date !== date) throw new HttpError(409, "It is a new day, with a new word.");
    const letters = typeof payload.guess === "string" ? normalize(payload.guess, lang) : "";
    if ([...letters].length !== LENGTH || !isPlain(letters, lang)) throw new HttpError(400, `Type a word of ${LENGTH} letters.`);
    if (!loadDictionary(lang).trie.has(letters)) throw new HttpError(400, "That word is not in the word list.");
    const answer = answerFor(lang, date).letters;
    withTransaction(database, () => {
      const row = find.get(user.id, date, lang);
      if (row && row.status !== "playing") throw new HttpError(409, "You have played today's word.");
      const guesses = row ? JSON.parse(row.guesses) : [];
      if (guesses.includes(letters)) throw new HttpError(400, "You already tried that word.");
      guesses.push(letters);
      const status = letters === answer ? "won" : guesses.length === TRIES ? "lost" : "playing";
      database.prepare(`
        INSERT INTO daily_words(user_id, date, lang, guesses, status, updated_at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, date, lang) DO UPDATE SET guesses = excluded.guesses, status = excluded.status, updated_at = excluded.updated_at
      `).run(user.id, date, lang, JSON.stringify(guesses), status, clock().toISOString());
    });
    return day(user, lang);
  }

  return {
    id: "dailyword",
    static: new Map([
      ["/", [file("public/dailyword/index.html"), "text/html; charset=utf-8"]],
      ["/app.js", [file("public/dailyword/app.js"), "text/javascript; charset=utf-8"]]
    ]),

    metrics() {
      const rows = database.prepare("SELECT lang, status, COUNT(*) AS n FROM daily_words GROUP BY lang, status").all();
      return gauges("games", [["daily_words", "Words of the day by language and status.",
        rows.map((r) => [{ lang: r.lang, status: r.status }, r.n])]]);
    },

    summary(userId) {
      const rows = database.prepare("SELECT lang, status FROM daily_words WHERE user_id = ? AND date = ?")
        .all(userId, localDate(clock()));
      return { today: Object.fromEntries(rows.map((r) => [r.lang, r.status])) };
    },

    async api(request, response, { pathname, searchParams }, user) {
      if (request.method === "GET" && pathname === "/api/options") {
        return sendJson(response, 200, {
          languages: Object.entries(LANGS).map(([id, { label }]) => ({ id, label })), length: LENGTH, tries: TRIES
        });
      }
      if (request.method === "GET" && pathname === "/api/day") {
        const lang = searchParams.get("lang") ?? "en";
        if (!isLang(lang)) throw new HttpError(400, "lang must be en, fr or es.");
        return sendJson(response, 200, day(user, lang));
      }
      if (request.method === "POST" && pathname === "/api/guess") {
        return sendJson(response, 200, guess(user, await readJson(request)));
      }
      return null;
    }
  };
}
