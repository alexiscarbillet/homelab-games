// Sea battle on two hidden 10x10 grids. Both sides place five ships (they may touch), then fire
// in turn; a hit gives another shot. Squares are 0 to 99, row by row.
// fleets[side]: list of ships, each a list of squares (null until placed); shots[side]: the
// squares that side has fired at, in order.
import { HttpError } from "../http.js";
import { versus } from "../versus.js";

export const SIZE = 10;
export const SHIPS = [5, 4, 3, 3, 2];

export function shipCells(size, cell, down) {
  const r = Math.floor(cell / SIZE);
  const c = cell % SIZE;
  if ((down ? r : c) + size > SIZE) return null;
  return Array.from({ length: size }, (_, k) => cell + k * (down ? SIZE : 1));
}

export function randomFleet(rand = Math.random) {
  const used = new Set();
  return SHIPS.map((size) => {
    for (;;) {
      const cells = shipCells(size, Math.floor(rand() * 100), rand() < 0.5);
      if (!cells || cells.some((i) => used.has(i))) continue;
      cells.forEach((i) => used.add(i));
      return cells;
    }
  });
}

function readFleet(ships) {
  if (!Array.isArray(ships) || ships.length !== SHIPS.length) throw new HttpError(400, "Place all five ships.");
  const used = new Set();
  return ships.map((ship, n) => {
    const ok = Number.isInteger(ship?.cell) && ship.cell >= 0 && ship.cell < 100 && typeof ship.down === "boolean";
    const cells = ok ? shipCells(SHIPS[n], ship.cell, ship.down) : null;
    if (!cells) throw new HttpError(400, "A ship is outside the grid.");
    if (cells.some((i) => used.has(i))) throw new HttpError(400, "Ships cannot overlap.");
    cells.forEach((i) => used.add(i));
    return cells;
  });
}

const sunk = (ship, shots) => ship.every((i) => shots.includes(i));

const match = {
  create: () => ({ state: { fleets: [null, null], shots: [[], []], turn: 0 } }),

  turn({ fleets, turn }) {
    if (!fleets[0] && !fleets[1]) return null;
    if (!fleets[0]) return 0;
    if (!fleets[1]) return 1;
    return turn;
  },

  anytime: (payload) => payload.action === "suggest",

  act(state, side, payload) {
    const { fleets, shots } = state;
    switch (payload.action) {
      case "suggest":
        return { reply: { ships: randomFleet().map((ship) => ({ cell: ship[0], down: ship[1] - ship[0] === SIZE })) } };
      case "place":
        if (fleets[side]) throw new HttpError(409, "Your ships are already placed.");
        fleets[side] = readFleet(payload.ships);
        return {};
      case "fire": {
        const { cell } = payload;
        if (!fleets[0] || !fleets[1]) throw new HttpError(409, "Both fleets must be placed first.");
        if (!Number.isInteger(cell) || cell < 0 || cell > 99) throw new HttpError(400, "cell must be a square from 0 to 99.");
        if (shots[side].includes(cell)) throw new HttpError(400, "You already fired there.");
        shots[side].push(cell);
        const ship = fleets[1 - side].find((s) => s.includes(cell));
        if (!ship) {
          state.turn = 1 - side;
          return { reply: { hit: false, sunk: null } };
        }
        const reply = { hit: true, sunk: sunk(ship, shots[side]) ? ship.length : null };
        return fleets[1 - side].every((s) => sunk(s, shots[side])) ? { reply, over: { winner: side } } : { reply };
      }
      default:
        throw new HttpError(400, "action must be place, fire or suggest.");
    }
  },

  // The other fleet is shown ship by ship once sunk, and whole at the end.
  view({ fleets, shots }, side, over) {
    const theirs = fleets[1 - side] ?? [];
    const hits = new Set(theirs.flat());
    return {
      ships: SHIPS, placed: fleets[side] !== null, ready: fleets[0] !== null && fleets[1] !== null,
      fleet: fleets[side] ?? [],
      incoming: shots[1 - side],
      shots: shots[side].map((cell) => ({ cell, hit: hits.has(cell) })),
      sunk: theirs.filter((ship) => sunk(ship, shots[side])),
      theirFleet: over ? theirs : null
    };
  }
};

// Where the computer fires: the squares that fit the most ways of placing the ships still afloat,
// and while a ship is hit but not sunk, only ways through the hits.
export function aim({ fleets, shots }, side, difficulty, rand = Math.random) {
  const mine = new Set(shots[side]);
  const fleet = fleets[1 - side];
  const free = Array.from({ length: 100 }, (_, i) => i).filter((i) => !mine.has(i));
  const any = (list) => list[Math.floor(rand() * list.length)];
  if (difficulty === "easy" && rand() < 0.6) return any(free);
  const afloat = fleet.filter((ship) => !sunk(ship, shots[side]));
  const open = new Set(afloat.flat().filter((i) => mine.has(i)));   // hits on ships not sunk yet
  if (difficulty !== "hard" && !open.size) return any(free);
  const weight = new Map();
  for (const { length } of afloat) {
    for (let cell = 0; cell < 100; cell += 1) {
      for (const down of [false, true]) {
        const cells = shipCells(length, cell, down);
        if (!cells || cells.some((i) => mine.has(i) && !open.has(i))) continue;
        const through = cells.filter((i) => open.has(i)).length;
        if (open.size && !through) continue;
        for (const i of cells) if (!mine.has(i)) weight.set(i, (weight.get(i) ?? 0) + (through ? 20 ** through : 1));
      }
    }
  }
  if (!weight.size) return any(free);
  const top = Math.max(...weight.values());
  return any([...weight].filter(([, w]) => w === top).map(([i]) => i));
}

export const seabattle = versus({
  id: "seabattle",
  match,
  local: false,
  computer(game, side, difficulty) {
    if (game.fleets[side]) return { action: "fire", cell: aim(game, side, difficulty) };
    return { action: "place", ships: randomFleet().map((ship) => ({ cell: ship[0], down: ship[1] - ship[0] === SIZE })) };
  }
});
