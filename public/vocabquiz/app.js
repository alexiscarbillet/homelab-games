import { $, api, el, start, toast } from "/common.js";
import { rulesButton } from "/rules.js";
import { setupVocab, speak, vocabStats, wordNode } from "/vocab.js";

let play = null;
let read = null;
let shownAnswer = null;   // {picked, answer} of the last question, shown before the next one
let busy = false;

function render() {
  $("#game").hidden = false;
  const over = play.status !== "playing";
  $("#title").textContent = `${play.theme} · question ${play.number} of ${play.questions} · ${play.correct} right`;
  const question = $("#question");
  const choices = $("#choices");
  if (play.question && !shownAnswer) {
    question.hidden = false;
    question.replaceChildren(el("p", { class: "muted small", text: "What does this mean?" }), wordNode(play.question.word, play.from, { cls: "vocab-word big" }));
    choices.replaceChildren(...play.question.choices.map((choice, i) => el("button", {
      class: "button quiz-choice", type: "button", onclick: () => answer(i)
    }, wordNode(choice, play.to, { sayIt: false }))));
  }
  const status = $("#status");
  status.className = "status-line";
  status.textContent = "";
  if (over) {
    question.hidden = true;
    choices.replaceChildren();
    status.textContent = `${play.correct} of ${play.questions} right`;
    status.classList.add(play.correct >= play.questions / 2 ? "good" : "bad");
  }
  $("#review").hidden = !over;
  if (over) {
    $("#list").replaceChildren(...play.answered.map((a) => el("li", { class: a.correct ? "good" : "bad" },
      el("span", { text: a.correct ? "✓ " : "✗ " }), wordNode(a.word, play.from), el("span", { class: "muted", text: " — " }), wordNode(a.answer, play.to),
      a.correct ? null : el("span", { class: "muted small", text: ` (you said ${a.given.text})` }))));
  }
  $("#again").hidden = !over;
}

async function answer(i) {
  if (busy) return;
  busy = true;
  try {
    const before = play.status;
    const asked = play.question;
    const result = await api(`api/plays/${play.id}`, { method: "POST", body: { action: "answer", choice: i } });
    // Show which one was right for a moment, then move on.
    const buttons = [...document.querySelectorAll(".quiz-choice")];
    buttons.forEach((button, j) => {
      button.disabled = true;
      if (j === result.reply.answer) button.classList.add("right");
      else if (j === i) button.classList.add("wrong");
    });
    speak(asked.choices[result.reply.answer].text, play.to);
    shownAnswer = true;
    await new Promise((resolve) => setTimeout(resolve, result.reply.correct ? 700 : 1600));
    shownAnswer = null;
    play = result.play;
    render();
    if (play.status !== before) refreshStats();
  } catch (error) {
    toast(error.message);
  } finally {
    busy = false;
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

document.addEventListener("keydown", (event) => {
  if (!play?.question || event.target.closest("select, input")) return;
  const n = Number(event.key);
  if (n >= 1 && n <= play.question.choices.length) answer(n - 1);
});

async function main() {
  await start();
  rulesButton("vocabquiz");
  const [options, current] = await Promise.all([api("api/options"), api("api/current")]);
  read = setupVocab(options, "vocabquiz");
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
}

main().catch((error) => toast(error.message));
