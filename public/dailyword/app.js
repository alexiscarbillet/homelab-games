import { $, ALPHABETS, api, el, start, toast, typedLetter } from "/common.js";
import { rulesButton } from "/rules.js";

const ROWS = {
  en: ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"],
  fr: ["AZERTYUIOP", "QSDFGHJKLM", "WXCVBN"],
  es: ["QWERTYUIOP", "ASDFGHJKLÑ", "ZXCVBNM"]
};
const MEANING = { g: "right place", y: "in the word, another place", x: "not in the word" };
let day = null;
let typed = "";
let busy = false;

function row(letters, marks) {
  return el("div", { class: "dw-row" }, Array.from({ length: day.length }, (_, i) => el("span", {
    class: `dw-cell ${marks ? `mark-${marks[i]}` : letters[i] ? "typed" : ""}`.trim(), text: letters[i] ?? "",
    "aria-label": letters[i] && marks ? `${letters[i]}, ${MEANING[marks[i]]}` : null
  })));
}

function renderGrid() {
  const rows = day.guesses.map((g) => row([...g.guess], g.marks));
  if (day.status === "playing") rows.push(row([...typed]));
  while (rows.length < day.tries) rows.push(row([]));
  $("#grid").replaceChildren(...rows);
}

function renderKeys() {
  // The best colour seen for each letter.
  const best = {};
  for (const { guess, marks } of day.guesses) {
    [...guess].forEach((ch, i) => { if ("xyg".indexOf(marks[i]) >= "xyg".indexOf(best[ch] ?? "x")) best[ch] = marks[i]; });
  }
  const key = (label, value, extra = "") => el("button", {
    type: "button", class: `${best[value] ? `mark-${best[value]}` : ""} ${extra}`.trim(), text: label,
    "aria-label": { Enter: "Enter", Backspace: "Delete" }[value] ?? null, disabled: day.status !== "playing",
    onclick: () => press(value)
  });
  const [first, second, third] = ROWS[day.lang].map((letters) => [...letters].map((ch) => key(ch, ch)));
  $("#keys").replaceChildren(el("div", {}, first), el("div", {}, second),
    el("div", {}, key("Enter", "Enter", "wide"), third, key("⌫", "Backspace", "wide")));
}

function renderOthers() {
  const told = (o) => (o.status === "won" ? `found in ${o.tries}` : o.status === "lost" ? "not found" : `${o.tries} ${o.tries === 1 ? "try" : "tries"} so far`);
  const colours = (marks) => el("div", { class: "dw-mini" },
    marks.map((m) => el("div", {}, [...m].map((ch) => el("span", { class: `mark-${ch}` })))));
  const people = day.others.map((o) => el("div", { class: "dw-other" },
    el("p", {}, el("strong", { text: o.name }), ` · ${told(o)}`), o.marks ? colours(o.marks) : null));
  const note = !people.length ? "Nobody else has played yet."
    : day.status === "playing" ? "Their colours show once you are done." : null;
  $("#others").replaceChildren(el("h2", { text: "The others today" }), ...people,
    ...(note ? [el("p", { class: "muted small", text: note })] : []));
}

function render() {
  renderGrid();
  renderKeys();
  renderOthers();
  const status = $("#status");
  status.className = `status-line ${{ won: "good", lost: "bad" }[day.status] ?? ""}`;
  status.textContent = day.status === "won" ? `${day.word.toUpperCase()}: found in ${day.guesses.length}! A new word tomorrow.`
    : day.status === "lost" ? `The word was ${day.word.toUpperCase()}. A new word tomorrow.` : "";
  const { played, won, streak, tries } = day.stats;
  $("#stats").replaceChildren(...[["Played", played], ["Found", won], ["Days in a row", streak]].map(([label, value]) =>
    el("span", {}, `${label} `, el("strong", { text: String(value) }))));
  const most = Math.max(1, ...tries);
  $("#spread").replaceChildren(el("h2", { text: "Your tries" }), ...tries.map((n, i) => {
    const bar = el("span", { class: "dw-bar", text: String(n) });
    bar.style.width = `${10 + (80 * n) / most}%`;
    return el("div", { class: "dw-spread" }, el("span", { text: String(i + 1) }), bar);
  }));
}

async function load() {
  const next = await api(`api/day?lang=${$("#lang").value}`);
  typed = "";
  day = next;
  render();
}

async function enter() {
  if ([...typed].length < day.length) return toast(`Type ${day.length} letters.`);
  busy = true;
  try {
    day = await api("api/guess", { method: "POST", body: { lang: day.lang, date: day.date, guess: typed } });
    typed = "";
    render();
  } catch (error) {
    toast(error.message);
    if (error.status === 409) await load();
  } finally {
    busy = false;
  }
}

function press(key) {
  if (!day || day.status !== "playing" || busy) return;
  if (key === "Enter") {
    enter().catch((error) => toast(error.message));
    return;
  }
  if (key === "Backspace") typed = [...typed].slice(0, -1).join("");
  else if ([...typed].length < day.length) typed += key;
  renderGrid();
}

document.addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || !day || event.target.closest("select, dialog, header")) return;
  const key = ["Enter", "Backspace"].includes(event.key) ? event.key : typedLetter(event.key, ALPHABETS[day.lang]);
  if (!key) return;
  event.preventDefault();     // Enter would also press the last key tapped
  press(key);
});
// Back on the page: the day may have changed, or someone may have finished.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && day && !typed) load().catch(() => {});
});

async function main() {
  await start();
  rulesButton("dailyword");
  const { languages } = await api("api/options");
  const lang = $("#lang");
  lang.append(...languages.map((l) => el("option", { value: l.id, text: l.label })));
  lang.value = localStorage.getItem("dailyword") ?? "en";
  lang.addEventListener("change", () => {
    localStorage.setItem("dailyword", lang.value);
    lang.blur();
    load().catch((error) => toast(error.message));
  });
  await load();
}

main().catch((error) => toast(error.message));
