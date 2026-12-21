import { $, api, el, start, toast } from "/common.js";
import { rulesButton } from "/rules.js";
import { setupVocab, speak, vocabStats, wordNode } from "/vocab.js";

let play = null;
let read = null;
let picked = null;   // {side, index} of the first word tapped
let wrong = null;    // the two tapped words that do not match, shown red for a moment

function column(side, words, lang) {
  return words.map((word, i) => {
    const classes = ["match-tile"];
    if (word.done) classes.push("done");
    if (picked?.side === side && picked.index === i) classes.push("picked");
    if (wrong?.[side] === i) classes.push("wrong");
    return el("button", {
      class: classes.join(" "), type: "button", disabled: word.done || play.status !== "playing",
      "aria-pressed": String(picked?.side === side && picked.index === i),
      onclick: () => tap(side, i)
    }, wordNode(word, lang, { sayIt: false }));
  });
}

function render() {
  $("#game").hidden = false;
  const over = play.status !== "playing";
  $("#title").textContent = `${play.theme} · round ${play.round} of ${play.rounds} · ${play.found} of ${play.total} pairs · ${play.mistakes} mistake${play.mistakes === 1 ? "" : "s"}`;
  $("#left").replaceChildren(...column("left", play.left, play.from));
  $("#right").replaceChildren(...column("right", play.right, play.to));
  const status = $("#status");
  status.className = "status-line";
  status.textContent = "";
  if (over) {
    status.textContent = `All ${play.total} pairs found · score ${play.score}`;
    status.classList.add("good");
  }
  $("#review").hidden = !play.words;
  if (play.words) {
    $("#list").replaceChildren(...play.words.map((w) => el("li", {}, wordNode(w.from, play.from), el("span", { class: "muted", text: " — " }), wordNode(w.to, play.to))));
  }
  $("#again").hidden = !over;
}

async function tap(side, i) {
  wrong = null;
  const word = play[side][i];
  speak(word.text, side === "left" ? play.from : play.to);
  if (!picked || picked.side === side) {
    picked = { side, index: i };
    render();
    return;
  }
  const left = side === "left" ? i : picked.index;
  const right = side === "right" ? i : picked.index;
  picked = null;
  try {
    const result = await api(`api/plays/${play.id}`, { method: "POST", body: { action: "match", left, right } });
    if (result.reply?.correct === false) {
      wrong = { left, right };
      setTimeout(() => { wrong = null; render(); }, 700);
    }
    const before = play.status;
    play = result.play;
    render();
    if (play.status !== before) refreshStats();
  } catch (error) {
    toast(error.message);
  }
}

async function newGame() {
  try {
    picked = null;
    ({ play } = await api("api/new", { method: "POST", body: read() }));
    render();
    refreshStats();
  } catch (error) {
    toast(error.message);
  }
}

async function refreshStats() {
  const { stats } = await api("api/current");
  vocabStats($("#stats"), stats);
}

async function main() {
  await start();
  rulesButton("matching");
  const [options, current] = await Promise.all([api("api/options"), api("api/current")]);
  read = setupVocab(options, "matching");
  vocabStats($("#stats"), current.stats);
  if (current.play) {
    play = current.play;
    render();
  }
  $("#setup").addEventListener("submit", (event) => {
    event.preventDefault();
    newGame();
  });
  $("#again").addEventListener("click", newGame);
}

main().catch((error) => toast(error.message));
