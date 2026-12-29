// Quick eye's 57 symbols, and where the 8 of a card go. Symbols are told apart by shape as well
// as colour, and are old enough (Unicode 9 or earlier) for every device to have them.
export const SYMBOLS = [
  ["🍎", "apple"], ["🍌", "banana"], ["🍇", "grapes"], ["🍋", "lemon"], ["🍉", "watermelon"], ["🥕", "carrot"],
  ["🍄", "mushroom"], ["🌵", "cactus"], ["🌻", "sunflower"], ["🍀", "clover"], ["🍕", "pizza"], ["🍩", "doughnut"],
  ["🎂", "cake"], ["🍦", "ice cream"], ["☕", "coffee"], ["🐱", "cat"], ["🐶", "dog"], ["🐸", "frog"],
  ["🐧", "penguin"], ["🐙", "octopus"], ["🐠", "fish"], ["🐢", "turtle"], ["🐝", "bee"], ["🦋", "butterfly"],
  ["🐘", "elephant"], ["🐌", "snail"], ["🐞", "ladybird"], ["⚽", "football"], ["🏀", "basketball"], ["🎸", "guitar"],
  ["🎈", "balloon"], ["🎁", "present"], ["🎲", "die"], ["🎨", "palette"], ["🎩", "top hat"], ["👑", "crown"],
  ["👓", "glasses"], ["👟", "shoe"], ["⛄", "snowman"], ["⚡", "lightning"], ["🌈", "rainbow"], ["🌙", "moon"],
  ["⭐", "star"], ["🔥", "fire"], ["❤️", "heart"], ["⚓", "anchor"], ["🚀", "rocket"], ["🚲", "bicycle"],
  ["🚗", "car"], ["⛵", "boat"], ["✈️", "plane"], ["🔑", "key"], ["🔔", "bell"], ["🔨", "hammer"],
  ["✂️", "scissors"], ["💡", "light bulb"], ["👻", "ghost"]
];

// One symbol near the middle and seven around it, in the card's own order. Centre x and y, and
// size, in % of the card; turn in degrees. The same card always looks the same.
export function layout(card) {
  let seed = card.reduce((n, symbol) => (n * 31 + symbol + 1) >>> 0, 7);
  const rand = () => {   // mulberry32
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const offset = rand() * 360;
  return card.map((symbol, i) => {
    const angle = ((offset + (i - 1) * (360 / 7)) * Math.PI) / 180;
    const size = 17 + rand() * 9;
    const away = i === 0 ? 0 : 34;
    return {
      symbol, size, turn: Math.floor(rand() * 360),
      x: 50 + away * Math.cos(angle), y: 50 + away * Math.sin(angle)
    };
  });
}
