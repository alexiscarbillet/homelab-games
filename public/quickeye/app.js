import { $, api, el, formatTime, start, stopwatch, toast } from "/common.js";
import { rulesButton } from "/rules.js";
import { SYMBOLS, layout } from "/symbols.js";
import { lobby } from "/versus.js";

const LEVELS = { short: "10 cards", medium: "20 cards", long: "40 cards" };
const SETTLE_MS = 350;   // a tap meant for the cards that just left does not count
const clock = stopwatch($("#timer"));
let game = null;
let people = null;
let busy = false;
let counting = 0;        // 3, 2, 1, then 0: the cards show
let countTimer;
let lockTimer;
let note = "";           // what the last tap did
let drawn = null;        // the round on screen
let drawnAt = 0;

const named = (symbol) => `${SYMBOLS[symbol][1]} ${SYMBOLS[symbol][0]}`;
const playing = () => game?.status === "playing";

function drawCard(node, card) {
  node.replaceChildren(...layout(card).map(({ symbol, size, turn, x, y }) => {
    const [sign, name] = SYMBOLS[symbol];
    const button = el("button", { type: "button", class: "qe-symbol", "data-symbol": symbol, "aria-label": name, text: sign });
    Object.assign(button.style, {
      left: `${x - size / 2}%`, top: `${y - size / 2}%`, width: `${size}%`, height: `${size}%`,
      fontSize: `${size * 0.8}cqw`, transform: `rotate(${turn}deg)`
    });
    return button;
  }));
}

function statusText() {
  const solo = game.kind === "solo";
  if (game.status === "won" && solo) {
    return `${game.total} cards in ${formatTime(game.elapsedSeconds)}, ${game.mistakes || "no"} mistake${game.mistakes === 1 ? "" : "s"}!`;
  }
  if (solo && !playing()) return "Given up.";
  if (!playing()) {
    const why = game.termination === "resigned" ? " by resignation" : "";
    return game.status === "won" ? `You win${why}!` : `${game.opponent} wins${why}.`;
  }
  if (!solo && !game.started) {
    return game.ready ? `Waiting for ${game.opponent} to be ready` : `Play this when ${game.opponent} is there too. Ready?`;
  }
  if (counting) return "Get ready";
  if (note) return note;
  if (!game.last) return "Which symbol is on both cards?";
  return `${game.last.you ? "You" : game.opponent} found the ${named(game.last.symbol)}`;
}

function render() {
  const solo = game.kind === "solo";
  $("#game").hidden = false;
  $("#versus").textContent = solo ? "Against the clock" : `Against ${game.opponent}, first to ${game.goal}`;
  $("#score").textContent = solo ? `${game.found} of ${game.total}` : `You ${game.scores.you} · ${game.opponent} ${game.scores.them}`;
  $("#timer").hidden = !solo;
  const line = $("#status");
  line.className = `status-line ${{ won: "good", lost: "bad" }[game.status] ?? ""}`;
  line.textContent = statusText();
  $("#ready-row").hidden = solo || !playing() || game.ready;
  $("#resign").hidden = !playing();
  $("#count").hidden = !counting;
  $("#count").textContent = counting || "";
  const shown = Boolean(game.cards) && !counting;
  $("#cards").hidden = !shown;
  const key = shown ? `${game.id} ${game.round}` : null;
  if (key && key !== drawn) {
    drawCard($("#pile"), game.cards.pile);
    drawCard($("#mine"), game.cards.mine);
    drawnAt = performance.now();
  }
  drawn = key;
}

function countdown(from) {
  clearTimeout(countTimer);
  counting = from;
  $("#toast").hidden = true;
  if (from) countTimer = setTimeout(() => countdown(from - 1), 800);
  else if (game.kind === "solo") clock.start(game.elapsedSeconds);
  render();
  // On a phone the game is below the pickers: bring both cards into view.
  if ($("#game").getBoundingClientRect().bottom > innerHeight) $("#game").scrollIntoView();
}

function lock(ms) {
  clearTimeout(lockTimer);
  $("#cards").classList.toggle("locked", ms > 0);
  if (ms > 0) {
    lockTimer = setTimeout(() => {
      note = "";
      lock(0);
      render();
    }, ms);
  }
}

// Another game than the one on screen.
function open(next) {
  clearTimeout(countTimer);
  counting = 0;
  note = "";
  lock(0);
  clock.stop();
  game = next;
  if (game.kind === "solo" && playing()) {
    $("#timer").textContent = formatTime(game.elapsedSeconds);
    countdown(3);
  } else render();
}

// The game on screen changed: my own tap, or the other side's.
function update(next) {
  // An invitation opens by itself unless another game is going on.
  if (next.kind === "match" && next.status === "playing" && !next.started && game?.id !== next.id && !playing()) {
    people.select(next.id);
    return open(next);
  }
  if (game?.id !== next.id || next.version < game.version) return;
  const starts = next.kind === "match" && !game.started && next.started && next.status === "playing";
  game = next;
  if (starts) return countdown(3);
  if (!playing()) {
    clearTimeout(countTimer);
    counting = 0;
    clock.stop();
  }
  render();
}

async function send(body) {
  if (busy || !playing()) return null;
  busy = true;
  const acted = game;
  try {
    // version: undefined, as both sides may act at once; a tap says its round instead.
    const result = acted.kind === "match" ? await people.act(acted, { ...body, version: undefined })
      : await api(`api/plays/${acted.id}`, { method: "POST", body: { ...body, elapsedSeconds: clock.seconds } });
    if (game.id !== acted.id) return null;
    if (result.reply?.right) note = "";
    update(result.match ?? result.play);
    if (!playing()) (acted.kind === "match" ? people.refresh() : refreshStats()).catch(() => {});
    return result.reply;
  } catch (error) {
    // The other side finished the race, or started it, a moment before.
    if (error.status === 409 && acted.kind === "match") people.refresh().catch(() => {});
    else toast(error.message);
    return null;
  } finally {
    busy = false;
  }
}

$("#cards").addEventListener("click", async (event) => {
  const button = event.target.closest(".qe-symbol");
  if (!button || !game.cards || $("#cards").classList.contains("locked")) return;
  if (performance.now() - drawnAt < SETTLE_MS) return;
  const symbol = Number(button.dataset.symbol);
  const reply = await send({ action: "tap", symbol, round: game.round });
  if (!reply?.wait || !playing()) return;
  if (reply.right === false) {
    note = `Not the ${named(symbol)}, wait two seconds`;
    button.classList.add("wrong");
    setTimeout(() => button.classList.remove("wrong"), reply.wait);
  }
  lock(reply.wait);
  render();
});
$("#ready").addEventListener("click", () => send({ action: "ready" }));
$("#resign").addEventListener("click", () => {
  if (confirm("Give up this game?")) send({ action: game.kind === "match" ? "resign" : "give-up" });
});

async function refreshStats() {
  const { play, stats } = await api("api/current");
  const best = stats.fastestByLevel;
  const times = Object.keys(LEVELS).filter((l) => best[l] !== undefined).map((l) => `${LEVELS[l]} in ${formatTime(best[l])}`);
  $("#stats").textContent = times.length ? `Best: ${times.join(" · ")}` : "";
  return play;
}

function syncFields() {
  const solo = $("#mode").value === "solo";
  $("#level-field").hidden = !solo;
  $("#goal-field").hidden = solo;
}

async function main() {
  await start();
  rulesButton("quickeye");
  people = await lobby({ onOpen: open, onUpdate: update });
  const saved = JSON.parse(localStorage.getItem("quickeye") ?? "{}");
  for (const key of ["mode", "level", "goal"]) {
    if ([...$(`#${key}`).options].some((o) => o.value === saved[key])) $(`#${key}`).value = saved[key];
  }
  syncFields();
  $("#mode").addEventListener("change", syncFields);

  $("#setup").addEventListener("submit", async (event) => {
    event.preventDefault();
    const picked = { mode: $("#mode").value, level: $("#level").value, goal: $("#goal").value };
    localStorage.setItem("quickeye", JSON.stringify(picked));
    try {
      if (picked.mode.startsWith("with:")) {
        open(await people.create(picked.mode.slice(5), { goal: Number(picked.goal) }));
        return;
      }
      if (game?.kind === "solo" && playing() && game.found && !confirm("Start a new game? The one in progress counts as lost.")) return;
      const { play } = await api("api/new", { method: "POST", body: { level: picked.level } });
      people.select(null);
      open(play);
      refreshStats().catch(() => {});
    } catch (error) {
      toast(error.message);
    }
  });

  // A person waiting for you comes first, then the game left against the clock.
  const play = await refreshStats();
  const waiting = people.waiting();
  if (waiting) {
    people.select(waiting.id);
    open(waiting);
  } else if (play) open(play);
}

main().catch((error) => toast(error.message));
