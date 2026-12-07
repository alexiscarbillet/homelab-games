// Shared by the landing page and the word and table games. API paths are relative ("api/..."),
// so on /hangman/ they reach /hangman/api/ and on / they reach /api/.

export const $ = (selector, root = document) => root.querySelector(selector);

export function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat()) if (child !== null && child !== undefined) node.append(child);
  return node;
}

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function api(path, { method = "GET", body } = {}) {
  const response = await fetch(path, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && !path.endsWith("api/login") && !location.pathname.match(/^\/$/)) {
    location.href = `/?next=${encodeURIComponent(location.pathname)}`;
  }
  if (!response.ok) throw new ApiError(response.status, data.error ?? `Request failed (${response.status}).`);
  return data;
}

let toastTimer;
export function toast(message) {
  const box = $("#toast");
  box.textContent = message;
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, 3500);
}

export function applyTheme(user) {
  document.body.dataset.theme = user?.theme ?? "light";
}

// Fills the header and returns the signed-in user (or sends the browser to the landing page).
export async function start() {
  const { user } = await api("api/me");
  applyTheme(user);
  $("#user-name").textContent = user.username;
  $("#user-tools").hidden = false;
  $("#logout").addEventListener("click", async () => {
    await api("api/logout", { method: "POST", body: {} }).catch(() => {});
    location.href = "/";
  });
  return user;
}

export function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = String(seconds % 60).padStart(2, "0");
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

// A stopwatch shown in `node`, paused while the tab is hidden.
export function stopwatch(node) {
  let seconds = 0;
  let timer = null;
  const show = () => { node.textContent = formatTime(seconds); };
  const tick = () => { if (!document.hidden) { seconds += 1; show(); } };
  return {
    start(from = 0) { seconds = from; show(); clearInterval(timer); timer = setInterval(tick, 1000); },
    stop() { clearInterval(timer); timer = null; },
    get seconds() { return seconds; }
  };
}

// Language / theme / difficulty pickers for the word games, remembered per game.
export function setupPickers(options, key, { themes = true } = {}) {
  const saved = JSON.parse(localStorage.getItem(key) ?? "{}");
  const lang = $("#lang");
  const theme = $("#theme");
  const difficulty = $("#difficulty");
  for (const l of options.languages) lang.append(el("option", { value: l.id, text: l.label }));
  for (const d of options.difficulties) difficulty?.append(el("option", { value: d, text: d[0].toUpperCase() + d.slice(1) }));
  const fillThemes = () => {
    if (!themes) return;
    const chosen = theme.value || saved.theme;
    theme.replaceChildren(el("option", { value: "mixed", text: { en: "Mixed", fr: "Mélange", es: "Mezcla" }[lang.value] }));
    for (const t of options.languages.find((l) => l.id === lang.value).themes) theme.append(el("option", { value: t.id, text: t.label }));
    theme.value = [...theme.options].some((o) => o.value === chosen) ? chosen : "mixed";
  };
  lang.value = saved.lang ?? options.languages[0].id;
  if (difficulty) difficulty.value = saved.difficulty ?? "medium";
  fillThemes();
  lang.addEventListener("change", fillThemes);
  return () => {
    const value = { lang: lang.value, theme: themes ? theme.value : undefined, difficulty: difficulty?.value };
    localStorage.setItem(key, JSON.stringify(value));
    return value;
  };
}

export function statsLine(node, stats, { score = false } = {}) {
  const parts = [["Played", stats.played], ["Won", stats.won]];
  if (stats.fastestSeconds !== null && stats.fastestSeconds !== undefined) parts.push(["Fastest", formatTime(stats.fastestSeconds)]);
  if (score && stats.bestScore !== null) parts.push(["Best score", stats.bestScore]);
  node.replaceChildren(...parts.map(([label, value]) => el("span", {}, `${label} `, el("strong", { text: String(value) }))));
}

// Letters typed on a keyboard, accents dropped (é -> E), ñ kept for Spanish.
export function typedLetter(key, alphabet) {
  if (typeof key !== "string" || [...key].length !== 1) return null;
  let ch = key.toUpperCase();
  if (ch !== "Ñ") ch = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
  return alphabet.includes(ch) ? ch : null;
}

export const ALPHABETS = { en: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", fr: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", es: "ABCDEFGHIJKLMNÑOPQRSTUVWXYZ" };
