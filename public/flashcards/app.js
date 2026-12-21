import { $, api, el, start, toast } from "/common.js";
import { rulesButton } from "/rules.js";
import { setupVocab, speak, vocabStats, wordNode } from "/vocab.js";

let play = null;
let read = null;

function render() {
  $("#game").hidden = false;
  const over = play.status !== "playing";
  $("#title").textContent = `${play.theme} · ${play.left} card${play.left === 1 ? "" : "s"} left of ${play.size} · ${play.firstTry} known at first sight`;
  const card = $("#card");
  card.hidden = !play.card;
  if (play.card) {
    card.classList.toggle("flipped", Boolean(play.card.back));
    card.replaceChildren(
      wordNode(play.card.front, play.from, { cls: "vocab-word big" }),
      play.card.back ? wordNode(play.card.back, play.to, { cls: "vocab-word big answer" }) : el("p", { class: "muted small", text: "Think of the word, then turn the card over." }));
  }
  const flipped = Boolean(play.card?.back);
  $("#answers").hidden = over;
  $("#flip").hidden = flipped;
  $("#known").hidden = !flipped;
  $("#again-card").hidden = !flipped;
  const status = $("#status");
  status.className = "status-line";
  status.textContent = over ? `Deck done: ${play.firstTry} of ${play.size} known at first sight` : "";
  if (over) status.classList.add("good");
  $("#review").hidden = !over || !play.missed.length;
  if (over) {
    $("#list").replaceChildren(...play.missed.map((w) => el("li", {}, wordNode(w.from, play.from), el("span", { class: "muted", text: " — " }), wordNode(w.to, play.to))));
  }
  $("#again").hidden = !over;
}

async function act(action) {
  if (!play || play.status !== "playing") return;
  try {
    const before = play.status;
    ({ play } = await api(`api/plays/${play.id}`, { method: "POST", body: { action } }));
    if (action === "flip" && play.card?.back) speak(play.card.back.text, play.to);
    render();
    if (play.status !== before) refreshStats();
  } catch (error) {
    toast(error.message);
  }
}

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
  vocabStats($("#stats"), stats, "Best");
}

// Space or Enter turns the card; then 1 = again, 2 = I knew it.
document.addEventListener("keydown", (event) => {
  if (!play?.card || event.target.closest("select, input, button")) return;
  if (!play.card.back && (event.key === " " || event.key === "Enter")) {
    event.preventDefault();
    act("flip");
  } else if (play.card.back && event.key === "1") act("again");
  else if (play.card.back && event.key === "2") act("known");
});

async function main() {
  await start();
  rulesButton("flashcards");
  const [options, current] = await Promise.all([api("api/options"), api("api/current")]);
  read = setupVocab(options, "flashcards");
  vocabStats($("#stats"), current.stats, "Best");
  if (current.play) {
    play = current.play;
    render();
  }
  $("#setup").addEventListener("submit", (event) => {
    event.preventDefault();
    newGame();
  });
  $("#again").addEventListener("click", newGame);
  $("#flip").addEventListener("click", () => act("flip"));
  $("#card").addEventListener("click", () => { if (!play?.card?.back) act("flip"); });
  $("#known").addEventListener("click", () => act("known"));
  $("#again-card").addEventListener("click", () => act("again"));
}

main().catch((error) => toast(error.message));
