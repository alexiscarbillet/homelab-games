// How to play each game: shown from the landing page ("Rules" on each card, or /#rules-<id>) and
// from the Rules button on each game's page.
import { el } from "/common.js";

export const RULES = {
  chess: {
    title: "Chess",
    intro: "Puzzles from the Lichess puzzle database, and games between two accounts or on one device.",
    sections: [
      ["Puzzles", [
        "Find the move (or the line of moves) the position calls for: mate in one, two or three, an opening trap, a winning combination, or the endgame plan.",
        "For mates, any move that still forces mate in the moves left is accepted.",
        "Hint highlights the piece to move. Show solution plays the line but counts as a failed try. A puzzle stays solved once solved."
      ]],
      ["Games", [
        "Online: challenge another account; each of you plays your own colour from your own device, and moves appear live.",
        "Same device: one account plays both sides, with take-backs.",
        "Standard chess rules: checkmate, stalemate, threefold repetition, fifty-move rule and insufficient material end the game. You can offer a draw or resign."
      ]]
    ]
  },
  sudoku: {
    title: "Sudoku",
    intro: "Fill the 9×9 grid so that every row, every column and every 3×3 box holds the digits 1 to 9 once each.",
    sections: [
      ["Playing", [
        "The starting numbers cannot be changed. Every puzzle has exactly one solution.",
        "Ranks go from Beginner (46 to 50 starting numbers) to Master (22 to 25).",
        "Notes (N) pencil small candidates into a square; placing a number tidies them. Undo (Z), erase and hints are there when you need them.",
        "Your board is saved as you play; Continue on the sudoku home page lists unfinished boards."
      ]]
    ]
  },
  tiles: {
    title: "Word tiles",
    intro: "Make words on a 15×15 board with letter tiles, crossword style, and score more than the computer.",
    sections: [
      ["Turns", [
        "You and the computer each hold 7 tiles. On your turn, play, exchange or pass.",
        "A play puts 1 to 7 tiles in a single row or column, forming one connected word that joins the tiles already down (the first word covers the star in the centre).",
        "Every word your tiles make, across and down, must be in the language's word list. Accents do not matter (É counts as E); Spanish has Ñ.",
        "After a play you draw back up to 7 tiles from the bag. Exchanging puts tiles back and draws new ones (only with 7 or more in the bag); it uses your turn."
      ]],
      ["Scoring", [
        "Each letter shows its points; a blank tile is worth 0 but can be any letter you choose.",
        "DL and TL squares double or triple the letter on them; DW and TW double or triple the whole word. Bonus squares count only on the turn a tile is placed on them.",
        "Using all 7 tiles in one play: 50 extra points.",
        "Letter points and tile counts are set per language from how common each letter is."
      ]],
      ["The end", [
        "When the bag is empty and someone uses their last tile, the game ends: that player gains the points left on the other rack, which the other loses.",
        "Six scoreless turns in a row also end the game; each side then loses the points left on its rack.",
        "Easy plays short, modest words; medium plays well; hard plays the best-scoring move it can find. Hint lays the best play for you."
      ]]
    ]
  },
  crossword: {
    title: "Crossword",
    intro: "Fill the white squares with the words the clues describe: across words left to right, down words top to bottom.",
    sections: [
      ["Playing", [
        "Pick a language, a theme (or mixed) and a size; every grid is new.",
        "Type letters without accents (É is written E); Spanish keeps Ñ.",
        "Click a square twice or press Space to switch between across and down. Click a clue to jump to its word.",
        "Check marks the wrong letters in red. Reveal square or word fills in the answer (and counts in your result). Your letters are saved as you go."
      ]]
    ]
  },
  wordsearch: {
    title: "Word search",
    intro: "Find every word of the list hidden in the grid of letters.",
    sections: [
      ["Playing", [
        "Words run in straight lines: easy across and down only; medium also diagonally; hard in all eight directions, backwards too.",
        "Drag from the first letter to the last, or tap the first letter and then the last.",
        "Words can share letters. Accents are dropped in the grid (É is E).",
        "Your time counts while the page is open; Show the answers ends the puzzle."
      ]]
    ]
  },
  hangman: {
    title: "Hangman",
    intro: "Guess the hidden word one letter at a time before the drawing is finished.",
    sections: [
      ["Playing", [
        "Each wrong letter adds to the drawing. Easy gives 8 lives, medium 6, hard 4 (and hard words are longer).",
        "A right letter shows everywhere it appears. Accents do not matter: E reveals É, È and Ê.",
        "Show the clue gives the word's definition, if you are stuck.",
        "Type on your keyboard or tap the letters."
      ]]
    ]
  },
  tictactoe: {
    title: "Tic-tac-toe",
    intro: "Three in a row wins: across, down or diagonally, on a 3×3 grid.",
    sections: [
      ["Playing", [
        "X and O take turns placing their mark in an empty square. A full grid with no line is a draw.",
        "Against the computer you are X. Easy plays almost at random, medium makes mistakes now and then, unbeatable never loses.",
        "Two players on one device take turns at the same screen."
      ]]
    ]
  },
  numbers: {
    title: "Number target",
    intro: "Reach the three-digit target using six numbers and + − × ÷.",
    sections: [
      ["Playing", [
        "Choose how many large numbers you want (25, 50, 75, 100); the rest are small (1 to 10). Then a target from 101 to 999 is drawn.",
        "Combine two numbers at a time; the result joins the numbers you can use. Each number is used at most once, and you do not have to use them all.",
        "Every step must give a whole, positive number: no fractions, no negatives.",
        "Answer before the clock runs out (or play without a clock)."
      ]],
      ["Scoring", [
        "Exactly on target: 10 points. Within 5: 7 points. Within 10: 5 points.",
        "After you answer, the solver shows how close it is possible to get, and how."
      ]]
    ]
  },
  darts: {
    title: "Darts 501",
    intro: "Each player starts on 501; every dart's score is taken off, and the first to reach exactly zero wins.",
    sections: [
      ["Throwing", [
        "Players throw three darts per visit, taking turns.",
        "The outer narrow ring doubles the number, the inner narrow ring triples it. The outer bull is 25, the bullseye 50 (it counts as a double).",
        "Double out: the last dart must land in a double or the bullseye. Going below zero, leaving 1, or reaching zero without a double is a bust: the visit's darts do not count and the turn passes.",
        "The page suggests a checkout when you can finish in the darts you have left."
      ]],
      ["On this page", [
        "Against the computer: tap where you want your dart to land; the computer throws at its level (easy, medium, pro).",
        "With a real dartboard: choose players on this device and tap where each dart landed. The page keeps the scores; Undo takes back the last dart."
      ]]
    ]
  }
};

// A dialog with a game's rules (created once, filled on demand).
export function showRules(id) {
  const rules = RULES[id];
  if (!rules) return;
  let dialog = document.querySelector("#rules-dialog");
  if (!dialog) {
    dialog = el("dialog", { id: "rules-dialog", class: "rules" });
    document.body.append(dialog);
  }
  dialog.replaceChildren(
    el("h2", { text: `How to play: ${rules.title}` }),
    el("p", { text: rules.intro }),
    ...rules.sections.flatMap(([heading, items]) => [el("h3", { text: heading }), el("ul", {}, items.map((item) => el("li", { text: item })))]),
    el("form", { method: "dialog" }, el("button", { class: "button primary", text: "Got it" }))
  );
  dialog.showModal();
}

// The Rules button in a game page's header.
export function rulesButton(id) {
  const tools = document.querySelector("#user-tools");
  tools.prepend(el("button", { class: "button quiet", type: "button", text: "Rules", onclick: () => showRules(id) }));
}
