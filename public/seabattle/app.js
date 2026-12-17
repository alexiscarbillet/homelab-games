import { $, api, el, toast } from "/common.js";
import { versusPage } from "/versus.js";

let placing = null;      // the game id the ships below are for
let ships = [];          // {cell, down} per ship, or null
let picked = 0;
let down = false;

const cellsOf = (size, { cell, down: d }) => {
  if ((d ? Math.floor(cell / 10) : cell % 10) + size > 10) return null;
  return Array.from({ length: size }, (_, k) => cell + k * (d ? 10 : 1));
};
const squareName = (i) => `${"ABCDEFGHIJ"[Math.floor(i / 10)]}${(i % 10) + 1}`;

function grid(node, classes, { enabled = () => false, onclick } = {}) {
  node.replaceChildren(...Array.from({ length: 100 }, (_, i) => el("button", {
    type: "button", class: `sb-cell ${classes(i)}`, disabled: !enabled(i), "aria-label": `${squareName(i)} ${classes(i)}`.trim(),
    onclick: () => onclick(i)
  })));
}

function drawPlacing(game, act) {
  if (placing !== game.id) {
    placing = game.id;
    ships = game.ships.map(() => null);
    picked = 0;
  }
  const again = () => drawPlacing(game, act);
  const owner = new Map();
  ships.forEach((ship, n) => { if (ship) for (const i of cellsOf(game.ships[n], ship)) owner.set(i, n); });
  $("#ships").replaceChildren(...game.ships.map((size, n) => el("button", {
    type: "button", class: "button", "aria-pressed": String(picked === n), "aria-label": `Ship of ${size}${ships[n] ? ", placed" : ""}`,
    onclick: () => { picked = n; again(); }
  }, `${"■".repeat(size)}${ships[n] ? " ✓" : ""}`)));
  $("#turn").textContent = down ? "Ship goes down ↓" : "Ship goes across →";
  $("#turn").onclick = () => { down = !down; again(); };
  $("#shuffle").onclick = async () => {
    const body = { action: "suggest" };
    try {
      const path = game.kind === "match" ? `api/matches/${game.id}` : `api/plays/${game.id}`;
      ({ reply: { ships } } = await api(path, { method: "POST", body }));
      picked = null;
      again();
    } catch (error) {
      toast(error.message);
    }
  };
  $("#ready").disabled = ships.includes(null);
  $("#ready").onclick = () => act({ action: "place", ships });
  grid($("#yours"), (i) => (owner.has(i) ? `ship ${owner.get(i) === picked ? "picked" : ""}` : ""), {
    enabled: () => true,
    onclick(i) {
      if (owner.has(i)) {
        picked = owner.get(i);
        down = ships[picked].down;
        ships[picked] = null;
        return again();
      }
      if (picked === null) return toast("Tap a ship first.");
      const ship = { cell: i, down };
      const cells = cellsOf(game.ships[picked], ship);
      if (!cells) return toast("It does not fit there.");
      if (cells.some((k) => owner.has(k) && owner.get(k) !== picked)) return toast("Ships cannot overlap.");
      ships[picked] = ship;
      const next = ships.indexOf(null);
      picked = next === -1 ? null : next;
      again();
    }
  });
}

function draw(game, act) {
  const over = game.status !== "playing";
  $("#placing").hidden = game.placed || over;
  $("#theirs-box").hidden = !game.ready;
  if (!game.placed && !over) return drawPlacing(game, act);

  const mine = new Set(game.fleet.flat());
  const incoming = new Set(game.incoming);
  const lastIn = game.incoming.at(-1);
  grid($("#yours"), (i) => `${mine.has(i) ? "ship" : ""} ${incoming.has(i) ? (mine.has(i) ? "hit" : "miss") : ""} ${i === lastIn ? "last" : ""}`.replace(/\s+/g, " ").trim());

  const shots = new Map(game.shots.map((s) => [s.cell, s.hit]));
  const sunk = new Set(game.sunk.flat());
  const shown = new Set((game.theirFleet ?? []).flat());
  const lastOut = game.shots.at(-1)?.cell;
  grid($("#theirs"), (i) => (sunk.has(i) ? "hit sunk" : shots.has(i) ? (shots.get(i) ? "hit" : "miss") : shown.has(i) ? "ship" : "") + (i === lastOut ? " last" : ""), {
    enabled: (i) => game.ready && game.yourTurn && !over && !shots.has(i),
    async onclick(cell) {
      const reply = await act({ action: "fire", cell });
      if (reply?.sunk) toast(`Sunk: a ship of ${reply.sunk}!`);
    }
  });
  const afloat = [...game.ships];
  for (const ship of game.sunk) afloat.splice(afloat.indexOf(ship.length), 1);
  $("#left").textContent = afloat.length ? `Still afloat: ${afloat.map((n) => "■".repeat(n)).join("  ")}` : "All sunk.";
}

function describe(game) {
  if (game.status !== "playing") return null;
  if (!game.placed) return "Place your ships";
  if (!game.ready) return `Waiting for ${game.opponent} to place their ships`;
  return game.yourTurn && game.shots.at(-1)?.hit ? "Your turn: a hit gives another shot" : null;
}

versusPage({ id: "seabattle", draw, describe }).catch((error) => toast(error.message));
