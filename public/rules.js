// How to play each game: shown from the landing page ("Rules" on each card, or /#rules-<id>) and
// from the Rules button on each game's page.
import { el } from "/common.js";

const TOGETHER = "With another account: pick their name as the opponent. Each of you plays from your own device, " +
  "right away or hours apart, and the game waits. Find it again under With other people.";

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
      ["Puzzle of the day", [
        "One puzzle a day, the same for everyone. Monday's is rated under 900, and each day is harder, up to 1900–2100 on Sunday.",
        "Its clock runs while the page is open. Wrong moves and hints are counted, and you can still solve it; Show solution ends it as not solved.",
        "How the others did (time, wrong moves, hints) shows once you are done. A new one comes at midnight; one you started before can still be finished."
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
      ]],
      ["Puzzle of the day", [
        "One grid a day, the same for everyone: easy on Monday and Tuesday, medium on Wednesday and Thursday, hard on Friday and Saturday, expert on Sunday.",
        "It is played once, without restarting. Its time, mistakes and hints are kept, and how the others did shows once you have solved it.",
        "A new one comes at midnight; one you started before can still be finished."
      ]]
    ]
  },
  tiles: {
    title: "Word tiles",
    intro: "Make words on a 15×15 board with letter tiles, crossword style, and score more than the other side.",
    sections: [
      ["Turns", [
        "Each side holds 7 tiles. On your turn, play, exchange or pass.",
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
        "Easy plays short, modest words; medium plays well; hard plays the best-scoring move it can find. Hint lays the best play for you (not between two people).",
        TOGETHER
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
  matching: {
    title: "Matching words",
    intro: "Pair each word with its translation, in any two of English, French, Spanish, Italian and Russian.",
    sections: [
      ["Playing", [
        "Tap a word on one side, then its translation on the other. A right pair fades out; a wrong one shakes.",
        "Rounds of 4 pairs on easy, 5 on medium, 6 on hard: three rounds, or two when one theme has too few words for three.",
        "Each word is read aloud when you tap it (your device's own voice, if it has one for that language)."
      ]],
      ["Score", [
        "Two points a pair, one point off for each mistake.",
        "Russian words show their reading in Latin letters under them."
      ]]
    ]
  },
  vocabquiz: {
    title: "Vocabulary quiz",
    intro: "A word, and four translations to choose from. Ten questions.",
    sections: [
      ["Playing", [
        "Pick the right meaning, or press 1 to 4. The right answer is shown and read aloud before the next question.",
        "Easy mixes the choices from every theme; medium and hard take them from the word's own theme, so they look alike.",
        "Words seen in your last games come back last, so new ones come first."
      ]],
      ["Score", ["One point a right answer; the review at the end shows what you missed."]]
    ]
  },
  flashcards: {
    title: "Flashcards",
    intro: "Go through a deck of words: think of the translation, turn the card, and say whether you knew it.",
    sections: [
      ["Playing", [
        "Turn over (or Space) shows the answer and reads it aloud.",
        "I knew it (or 2) takes the card out. Again (or 1) puts it back three cards on.",
        "Decks of 8 cards on easy, 12 on medium, 20 on hard."
      ]],
      ["Score", ["The cards known at first sight. The ones that needed another go are listed at the end, to practise."]]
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
  fourinarow: {
    title: "Four in a row",
    intro: "Drop discs into seven columns; the first to line up four wins.",
    sections: [["Playing", [
      "On your turn tap a column: your disc falls to the lowest free place.",
      "Four of your discs in a line win: across, down or diagonally. A full board with no line is a draw.",
      "The side that starts is red, the other yellow.",
      TOGETHER
    ]]]
  },
  checkers: {
    title: "Checkers",
    intro: "Take all the other side's pieces, or leave them with no move. These are the English rules, on 8×8.",
    sections: [["Playing", [
      "Men move one square forward, diagonally. A piece takes by jumping over one next to it, into the free square behind.",
      "If you can take, you must. If the same piece can then take again, it goes on: tap the next square.",
      "A man that reaches the last row becomes a king and stops there. Kings move and take one square at a time, forwards and backwards.",
      "The pieces you can move have a green ring. 40 moves each without taking or moving a man is a draw.",
      TOGETHER
    ]]]
  },
  reversi: {
    title: "Reversi",
    intro: "Have the most discs of your colour when nobody can play any more.",
    sections: [["Playing", [
      "Dark starts. Place a disc so that a line of the other side's discs lies between it and another of yours: they all turn over to your colour.",
      "A disc can only go where it turns at least one over; those squares have a dot.",
      "If you have no move, the other side plays again. Corners can never be turned over.",
      TOGETHER
    ]]]
  },
  seabattle: {
    title: "Sea battle",
    intro: "Sink the five ships hidden in the other side's sea before they sink yours.",
    sections: [["Playing", [
      "Place ships of 5, 4, 3, 3 and 2 squares, across or down. They may touch but not overlap. Place them for me does it at random.",
      "Then fire at their sea, one square at a time. A hit gives you another shot; a miss passes the turn.",
      "White dot: a miss. Red cross: a hit. Dark red: the whole ship is sunk.",
      "Against the computer: easy fires mostly at random, medium follows up its hits, hard works out where the ships can still be.",
      TOGETHER
    ]]]
  },
  quickeye: {
    title: "Quick eye",
    intro: "Two cards always have exactly one symbol in common. Find it as fast as you can.",
    sections: [["Playing", [
      "Tap the symbol that is on both your card and the pile's, on either card. It can be bigger, smaller or turned round.",
      "The pile's card then becomes yours, and the pile shows a new one.",
      "A wrong symbol blocks your taps for two seconds."
    ]], ["Alone", [
      "Clear 10, 20 or 40 cards. The clock keeps running while you are blocked; your best time for each length is kept."
    ]], ["Two players, this device", [
      "Put it flat between you: a card each, turned towards you, and the pile in the middle. Tap the shared symbol on your own card."
    ]], ["Against someone on their device", [
      "Their name is in the list once they have opened this site with their own certificate. Pick it, and both press I'm ready. You have different cards and share the pile: the first to find their symbol takes the point.",
      "The first to 5, 10 or 15 points wins. It is a race, so play it while you are both there: the cards do not wait."
    ]]]
  },
  dailyword: {
    title: "Word of the day",
    intro: "Find the five-letter word in six tries. Everyone gets the same one, and a new one comes at midnight.",
    sections: [["Playing", [
      "Type any five-letter word and press Enter. Green: the right letter in the right place. Yellow: in the word, somewhere else. Grey: not in the word.",
      "A letter is coloured at most as many times as it is in the word.",
      "Accents do not matter: É counts as E. Spanish has Ñ.",
      "There is one word a day in each language. The others' colours show once you are done, without their letters."
    ]]]
  },
  minesweeper: {
    title: "Minesweeper",
    intro: "Open every square that has no mine.",
    sections: [["Playing", [
      "A number says how many of the eight squares around it hold a mine. The first tap is always safe.",
      "Mark a mine with Flag on (or the right mouse button). A flagged square cannot be opened by mistake.",
      "Tap an open number whose flags are all set to open the other squares around it. If a flag is wrong, that loses."
    ]]]
  },
  merge: {
    title: "2048",
    intro: "Slide the tiles; two equal ones that meet become one, worth double. Reach 2048.",
    sections: [["Playing", [
      "Swipe on the board, use the arrow keys or the arrow buttons: every tile slides as far as it can.",
      "After each move a new 2 (sometimes a 4) appears. Each merge adds the new tile to your score.",
      "The game ends when no move is left. You can go on after 2048. Your best score is kept, even from a game you left."
    ]]]
  },
  nonogram: {
    title: "Nonogram",
    intro: "Fill the right squares to make the picture. The numbers beside each row and column say which.",
    sections: [["Playing", [
      "3 1 means three filled squares in a row, then at least one empty, then one filled.",
      "Cross out squares you know are empty. Drag to mark several at once.",
      "A clue turns grey when its line has those runs (they can still be in the wrong place). Check shows mistakes in red.",
      "You never need to guess. Pictures have a name, shown at the end; patterns are random."
    ]]]
  },
  crazyeights: {
    title: "Crazy 8",
    intro: "Be the first to play all your cards. Each of you starts with 7.",
    sections: [["Playing", [
      "Play one card of the same suit or the same rank as the card on top. The cards that fit have a green ring.",
      "An 8 goes on anything: you then say which suit the next card must be.",
      "A 2 makes the other side draw two cards, unless they play a 2 too: then the next one draws four, and so on.",
      "A jack or an ace gives you another turn straight away.",
      "If you cannot or do not want to play, tap the face-down pile to draw one card. If it fits you may play it at once; otherwise, or if you pass, it is the other side's turn.",
      TOGETHER
    ]]]
  },
  rami: {
    title: "Rami",
    intro: "The French family rummy: be the first with no cards left. Two packs and four jokers; 13 cards each.",
    sections: [["A turn", [
      "Draw one card: from the face-down pile, or the top card of the discard pile.",
      "Then lay down melds, and once you have opened add cards to any meld on the table, yours or the other side's.",
      "End by discarding one card. You cannot throw back the card you just took from the discard pile.",
      "You win as soon as your last card is laid down or discarded."
    ]], ["Melds", [
      "A set: 3 or 4 cards of the same rank, all of different suits.",
      "A run: 3 or more following cards of one suit. The ace goes below the 2 (A-2-3) or above the king (Q-K-A), not both.",
      "A joker stands for any card, at most one per meld. Once you have opened, you may swap a joker on the table for the card it stands for and take the joker.",
      "Opening: your first melds, laid down together, must be worth 51 points or more. Cards 2 to 10 count their value, jack, queen and king 10, the ace 11 (1 in A-2-3); a joker counts as the card it stands for."
    ]], ["On the page", [
      "Tap cards to pick them, then Make a meld; repeat, then Lay down. To add to the table, pick cards and tap the meld.",
      "If the face-down pile runs out three times, or after 300 turns, the game ends in a draw.",
      TOGETHER
    ]]]
  },
  solitaire: {
    title: "Solitaire",
    intro: "Bring all 52 cards home: four piles at the top right, one per suit, from ace to king.",
    sections: [["Playing", [
      "On the table, build down in alternate colours: a red 6 goes on a black 7. Cards in order move together. Only a king goes to an empty pile.",
      "Tap the face-down cards at the top left to turn over one or three. When they run out, tap again to start over, as often as you like.",
      "Tap a card, then the place where it goes (outlined). Tap the same card twice to send it to the best place.",
      "Undo takes back up to 60 moves. Not every deal can be won."
    ]]]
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
