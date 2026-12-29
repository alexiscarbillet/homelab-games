// Shared by the two-player games: the list of games against other accounts with live updates
// (lobby), and a whole page for the games that only differ by their board (versusPage).
import { $, api, el, start, toast } from "/common.js";
import { rulesButton } from "/rules.js";

const RESULT = { won: "you won", lost: "you lost", finished: "a draw" };

// Fills #matches and adds the other accounts to the #mode picker ("with:<name>").
//   onOpen(match)    the person picked a match in the list
//   onUpdate(match)  a match changed (a move by either side, or a new one)
export async function lobby({ onOpen, onUpdate }) {
  const matches = new Map();
  let record = null;
  let current = null;

  // An account exists once its person has opened the site, so newcomers are added as they come.
  const known = new Set();
  async function addPlayers() {
    const { players } = await api("api/players");
    for (const name of players) {
      if (known.has(name)) continue;
      known.add(name);
      $("#mode").append(el("option", { value: `with:${name}`, text: `${name}, on their device` }));
    }
    const nobody = $("#mode option[value='']");
    if (known.size) nobody?.remove();
    else if (!nobody) $("#mode").append(el("option", { value: "", disabled: true, text: "Others: once they open this site" }));
  }
  setInterval(() => { if (!known.size && !document.hidden) addPlayers().catch(() => {}); }, 10000);

  function render() {
    const list = [...matches.values()].sort((a, b) =>
      (a.status !== "playing") - (b.status !== "playing") || b.yourTurn - a.yourTurn || b.updatedAt.localeCompare(a.updatedAt));
    $("#matches").hidden = !list.length;
    $("#matches").replaceChildren(
      el("h2", { text: "With other people" }),
      el("div", { class: "vs-list" }, list.map((m) => el("button", {
        type: "button", class: `button vs-match ${m.status === "playing" && m.yourTurn ? "yours" : ""}`.trim(),
        "aria-pressed": String(m.id === current), onclick: () => { current = m.id; render(); onOpen(matches.get(m.id)); }
      }, el("strong", { text: m.opponent }), ` · ${m.status !== "playing" ? RESULT[m.status] : m.yourTurn ? "your turn" : "their turn"}`))),
      record ? el("p", { class: "muted small", text: `Won ${record.won} · lost ${record.lost} · drawn ${record.drawn}` }) : null);
  }

  // The answer to a move can come after a newer update.
  function store(match) {
    if (matches.get(match.id)?.version > match.version) return;
    matches.set(match.id, match);
    render();
  }

  async function refresh() {
    const [data] = await Promise.all([api("api/matches"), addPlayers()]);
    matches.clear();
    for (const m of data.matches) matches.set(m.id, m);
    record = data.record;
    render();
    if (matches.has(current)) onUpdate(matches.get(current));
  }

  await refresh();
  const events = new EventSource("api/events");
  let dropped = false;
  const quietly = () => refresh().catch(() => {});
  events.addEventListener("match", (event) => {
    const match = JSON.parse(event.data);
    // One connection carries every game's updates.
    if (match.game !== location.pathname.split("/")[1]) {
      if (match.yourTurn) toast(`${match.opponent} is waiting for you in another game.`);
      return;
    }
    const before = matches.get(match.id);
    if (before && before.version > match.version) return;
    store(match);
    if (match.status !== "playing") quietly();
    else if (!before && match.yourTurn) toast(`${match.opponent} started a game with you.`);
    onUpdate(match);
  });
  // A phone closes the connection when the page is in the background: catch up on return.
  events.addEventListener("error", () => { dropped = true; });
  events.addEventListener("open", () => { if (dropped) quietly(); dropped = false; });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) quietly(); });

  return {
    waiting: () => [...matches.values()].find((m) => m.status === "playing" && m.yourTurn) ?? null,
    select(id) { current = id; render(); },
    async create(opponent, body) {
      const { match } = await api("api/matches", { method: "POST", body: { ...body, opponent } });
      current = match.id;
      store(match);
      return match;
    },
    // The move is refused if the game changed meanwhile, unless body has version: undefined.
    async act(match, body) {
      const result = await api(`api/matches/${match.id}`, { method: "POST", body: { version: match.version, ...body } });
      store(result.match);
      return result;
    },
    refresh
  };
}

// The page of a board game. draw(game, act) shows the board; act(payload) sends a move and
// resolves to the server's reply. describe(game) may replace the status text.
export async function versusPage({ id, draw, describe }) {
  let game = null;
  let busy = false;

  function status() {
    const text = describe?.(game);
    if (text) return text;
    const over = game.status !== "playing";
    if (game.mode === "local") {
      const name = (side) => (side === 0 ? "Player 1" : "Player 2");
      return !over ? `${name(game.you)} to play` : game.winner === null ? "A draw." : `${name(game.winner)} wins!`;
    }
    const other = game.opponent ?? "The computer";
    if (!over) return game.yourTurn ? "Your turn" : `Waiting for ${other}`;
    const why = game.termination === "resigned" ? " by resignation" : "";
    if (game.status === "won") return `You win${why}!`;
    return game.status === "lost" ? `${other} wins${why}.` : `A draw${game.termination ? `: ${game.termination}` : ""}.`;
  }

  function show(next) {
    game = next;
    $("#game").hidden = false;
    $("#versus").textContent = game.kind === "match" ? `Against ${game.opponent}`
      : game.mode === "local" ? "Two players, this device" : `Against the computer (${game.difficulty})`;
    const line = $("#status");
    line.textContent = status();
    line.className = "status-line";
    if (game.mode !== "local") {
      if (game.status === "won") line.classList.add("good");
      if (game.status === "lost") line.classList.add("bad");
    }
    $("#resign").hidden = game.status !== "playing";
    draw(game, act);
  }

  async function act(body) {
    if (busy || !game || game.status !== "playing") return null;
    busy = true;
    try {
      const acted = game;
      const result = acted.kind === "match" ? await people.act(acted, body)
        : await api(`api/plays/${acted.id}`, { method: "POST", body });
      const next = result.match ?? result.play;
      busy = false;
      if (game.id === acted.id && !(next.version < game.version)) show(next);
      if (next.status !== "playing") (next.kind === "match" ? people.refresh() : refreshStats()).catch(() => {});
      return result.reply ?? null;
    } catch (error) {
      toast(error.message);
      if (error.status === 409) people.refresh().catch(() => {});
      return null;
    } finally {
      busy = false;
    }
  }

  async function refreshStats() {
    const { play, stats } = await api("api/current");
    $("#stats").textContent = `Against the computer: won ${stats.won} · lost ${stats.lost}`;
    return play;
  }

  function syncFields() {
    const mode = $("#mode").value;
    $("#difficulty-field").hidden = mode !== "computer";
    $("#first-field").hidden = mode === "local";
  }

  await start();
  rulesButton(id);
  const people = await lobby({
    onOpen: show,
    onUpdate(match) {
      if (game?.id === match.id && !(match.version < game.version) && !busy) show(match);
    }
  });
  const saved = JSON.parse(localStorage.getItem(id) ?? "{}");
  for (const key of ["mode", "difficulty", "first"]) {
    if ([...$(`#${key}`).options].some((o) => o.value === saved[key])) $(`#${key}`).value = saved[key];
  }
  syncFields();
  $("#mode").addEventListener("change", syncFields);

  $("#setup").addEventListener("submit", async (event) => {
    event.preventDefault();
    const choice = { mode: $("#mode").value, difficulty: $("#difficulty").value, first: $("#first").value };
    localStorage.setItem(id, JSON.stringify(choice));
    try {
      if (choice.mode.startsWith("with:")) {
        const first = { you: "me", computer: "them" }[choice.first] ?? "random";
        show(await people.create(choice.mode.slice(5), { first }));
        return;
      }
      if (game?.kind === "solo" && game.status === "playing" && !confirm("Start a new game? The one in progress counts as lost.")) return;
      if (choice.first === "random") choice.first = Math.random() < 0.5 ? "you" : "computer";
      const { play } = await api("api/new", { method: "POST", body: choice });
      people.select(null);
      show(play);
      refreshStats();
    } catch (error) {
      toast(error.message);
    }
  });
  $("#resign").addEventListener("click", () => {
    if (confirm("Resign this game?")) act({ action: game.kind === "match" ? "resign" : "give-up" });
  });

  // A person waiting for you comes first, then the game left against the computer.
  const play = await refreshStats();
  const waiting = people.waiting();
  if (waiting) {
    people.select(waiting.id);
    show(waiting);
  } else if (play) show(play);
}
