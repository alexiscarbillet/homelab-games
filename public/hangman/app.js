import { $, ALPHABETS, api, el, setupPickers, start, statsLine, toast, typedLetter } from "/common.js";
import { rulesButton } from "/rules.js";

let play = null;
let read = null;
const PARTS = 6;

function render() {
  $("#game").hidden = false;
  const over = play.status !== "playing";
  $("#title").textContent = `${play.theme} · ${play.pattern.length} letters`;
  $("#word").replaceChildren(...play.pattern.map((ch) => el("span", { text: ch ?? " " })));
  const guessed = new Set(play.guessed);
  const hits = new Set(play.pattern.filter(Boolean).map((ch) => typedLetter(ch, ALPHABETS[play.lang])));
  $("#keys").replaceChildren(...[...ALPHABETS[play.lang]].map((letter) => el("button", {
    type: "button", text: letter, disabled: over || guessed.has(letter),
    class: guessed.has(letter) ? (hits.has(letter) ? "hit" : "miss") : "",
    onclick: () => guess(letter)
  })));
  // The six body parts appear in proportion to the lives used.
  const shown = Math.round((play.wrong / play.lives) * PARTS);
  document.querySelectorAll(".hm-figure .part").forEach((part, i) => part.classList.toggle("shown", i < shown));
  $("#lives").textContent = `${play.lives - play.wrong} of ${play.lives} lives left`;
  $("#clue").textContent = play.clue ?? "";
  $("#hint").hidden = Boolean(play.clue) || over;
  const status = $("#status");
  status.className = "status-line";
  if (play.status === "won") {
    status.textContent = "You found it!";
    status.classList.add("good");
  } else if (play.status === "lost") {
    status.textContent = `The word was ${play.word}.`;
    status.classList.add("bad");
  } else status.textContent = "";
  $("#again").hidden = !over;
}

async function act(body) {
  try {
    const before = play.status;
    ({ play } = await api(`api/plays/${play.id}`, { method: "POST", body }));
    render();
    if (play.status !== before) refreshStats();
  } catch (error) {
    toast(error.message);
  }
}

const guess = (letter) => act({ action: "guess", letter });

async function newGame() {
  try {
    ({ play } = await api("api/new", { method: "POST", body: read() }));
    render();
    refreshStats();
  } catch (error) {
    toast(error.message);
  }
}

async function refreshStats() {
  const { stats } = await api("api/current");
  statsLine($("#stats"), stats);
}

document.addEventListener("keydown", (event) => {
  if (!play || play.status !== "playing" || event.ctrlKey || event.metaKey || event.target.closest("select, input")) return;
  const letter = typedLetter(event.key, ALPHABETS[play.lang]);
  if (letter && !play.guessed.includes(letter)) guess(letter);
});

async function main() {
  await start();
  rulesButton("hangman");
  const [options, current] = await Promise.all([api("api/options"), api("api/current")]);
  read = setupPickers(options, "hangman");
  statsLine($("#stats"), current.stats);
  if (current.play) {
    play = current.play;
    render();
  }
  $("#setup").addEventListener("submit", (event) => {
    event.preventDefault();
    newGame();
  });
  $("#again").addEventListener("click", newGame);
  $("#hint").addEventListener("click", () => act({ action: "hint" }));
}

main().catch((error) => toast(error.message));
