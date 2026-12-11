// Ludo rules, shared by the server (which rolls and decides) and the browser.
// Four colours sit at the four sides of the table; 2-4 of them play.
// A token's progress p: -1 = in its yard, 0..50 = on the 52-square loop (counted from its
// own start square), 51..55 = its home column, 56 = home (finished).
// Rules: a 6 brings a token out; 6, a capture or getting a token home earns another
// roll; landing on an opponent sends it back to its yard, except on the 8 safe squares
// (the four start squares and the four stars); you need the exact number to get home;
// the first to bring all four tokens home wins.

export const LUDO_COLORS = [
  { id: 'red', hex: '#d64541' }, { id: 'green', hex: '#3e9a5b' },
  { id: 'yellow', hex: '#e8b923' }, { id: 'blue', hex: '#3a72c4' },
];
export const START = [0, 13, 26, 39];          // each colour's start square on the loop
export const SAFE = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
export const HOME = 56;

/** Loop square of colour c's token at progress p (or null if not on the loop). */
export const loopSquare = (c, p) => (p >= 0 && p <= 50 ? (START[c] + p) % 52 : null);

export function newLudo() {
  return { status: 'lobby', players: [], turn: null, dice: null, rolled: false, tokens: [[-1, -1, -1, -1], [-1, -1, -1, -1], [-1, -1, -1, -1], [-1, -1, -1, -1]], winner: null, last: '', rollNo: 0 };
}

/** Start a game for the colours (sides) seated at the table. */
export function ludoStart(sides) {
  const players = [...new Set(sides)].filter((s) => s >= 0 && s < 4).sort();
  if (players.length < 2) return null;
  return { ...newLudo(), status: 'play', players, turn: players[0], last: `${LUDO_COLORS[players[0]].id} to roll` };
}

/** Which of colour c's tokens can move by `roll`. */
export function movable(st, c, roll) {
  const out = [];
  st.tokens[c].forEach((p, i) => {
    if (p === -1) { if (roll === 6) out.push(i); }
    else if (p < HOME && p + roll <= HOME) out.push(i);
  });
  return out;
}

function nextTurn(st, again) {
  if (again) return st.turn;
  const i = st.players.indexOf(st.turn);
  return st.players[(i + 1) % st.players.length];
}

/** Roll the die for the colour whose turn it is. rand() returns 0..1. */
export function ludoRoll(st, rand = Math.random) {
  if (st.status !== 'play' || st.rolled) return null;
  const dice = 1 + Math.floor(rand() * 6);
  const can = movable(st, st.turn, dice);
  const name = LUDO_COLORS[st.turn].id;
  if (!can.length) {
    const turn = nextTurn(st, false);
    return { ...st, dice, roller: st.turn, again: false, rolled: false, rollNo: st.rollNo + 1, turn, last: `${name} rolled ${dice} - no move` };
  }
  return { ...st, dice, roller: st.turn, rolled: true, rollNo: st.rollNo + 1, last: `${name} rolled ${dice}` };
}

/** Move token i of the colour to play by the rolled number. */
export function ludoMove(st, i) {
  if (st.status !== 'play' || !st.rolled) return null;
  const c = st.turn, roll = st.dice;
  if (!movable(st, c, roll).includes(i)) return null;
  const tokens = st.tokens.map((t) => t.slice());
  const p = tokens[c][i] === -1 ? 0 : tokens[c][i] + roll;
  tokens[c][i] = p;
  const name = LUDO_COLORS[c].id;
  let captured = false, last = `${name} moved`;
  const sq = loopSquare(c, p);
  if (sq != null && !SAFE.has(sq)) {
    for (const o of st.players) {
      if (o === c) continue;
      tokens[o] = tokens[o].map((q) => { if (loopSquare(o, q) === sq) { captured = true; return -1; } return q; });
    }
    if (captured) last = `${name} captured a token!`;
  }
  const home = p === HOME;
  if (home) last = `${name} brought a token home`;
  const won = tokens[c].every((q) => q === HOME);
  if (won) return { ...st, tokens, status: 'won', winner: c, rolled: false, last: `${name} wins!` };
  const again = roll === 6 || captured || home;
  return { ...st, tokens, rolled: false, again, turn: nextTurn({ ...st }, again), last: again ? `${last} - roll again` : last };
}

/** A player left mid-game: drop their colour; with fewer than 2 left the game ends. */
export function ludoLeave(st, c) {
  if (st.status !== 'play' || !st.players.includes(c)) return st;
  const players = st.players.filter((x) => x !== c);
  if (players.length < 2) return { ...st, players, status: 'won', winner: players[0] ?? null, rolled: false, last: players.length ? `${LUDO_COLORS[players[0]].id} wins - everyone else left` : 'Game over' };
  const tokens = st.tokens.map((t, i) => (i === c ? [-1, -1, -1, -1] : t));
  let turn = st.turn, rolled = st.rolled;
  if (turn === c) { const i = st.players.indexOf(c); turn = st.players[(i + 1) % st.players.length]; if (turn === c) turn = players[0]; rolled = false; }
  return { ...st, players, tokens, turn, rolled, last: `${LUDO_COLORS[c].id} left the table` };
}

// ---- Board geometry (15 x 15 grid), for drawing and clicking.
// The loop, square 0 = red's start, going clockwise.
export const LOOP = (() => {
  const P = [];
  const seg = (cells) => P.push(...cells);
  const range = (a, b) => (a <= b ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : Array.from({ length: a - b + 1 }, (_, i) => a - i));
  seg(range(1, 5).map((x) => [x, 6]));
  seg(range(5, 0).map((y) => [6, y]));
  seg([[7, 0]]);
  seg(range(0, 5).map((y) => [8, y]));
  seg(range(9, 14).map((x) => [x, 6]));
  seg([[14, 7]]);
  seg(range(14, 9).map((x) => [x, 8]));
  seg(range(9, 14).map((y) => [8, y]));
  seg([[7, 14]]);
  seg(range(14, 9).map((y) => [6, y]));
  seg(range(5, 0).map((x) => [x, 8]));
  seg([[0, 7], [0, 6]]);
  return P; // 52 cells
})();
/** Home column cells (progress 51..55) per colour. */
export const HOME_COLS = [
  [1, 2, 3, 4, 5].map((x) => [x, 7]),
  [1, 2, 3, 4, 5].map((y) => [7, y]),
  [13, 12, 11, 10, 9].map((x) => [x, 7]),
  [13, 12, 11, 10, 9].map((y) => [7, y]),
];
/** Yard (base) corners: top-left of each colour's 6x6 yard. */
export const YARDS = [[0, 0], [9, 0], [9, 9], [0, 9]];

/** Grid cell (x, y, fractional) of colour c's token i at progress p. */
export function tokenCell(c, i, p) {
  if (p === -1) { const [x, y] = YARDS[c]; return [x + 2 + (i % 2) * 2, y + 2 + Math.floor(i / 2) * 2]; } // centred in the yard's 4 x 4 square
  if (p === HOME) { const o = [[-0.6, 0], [0, -0.6], [0.6, 0], [0, 0.6]][c]; return [7 + 0.5 + o[0] + (i - 1.5) * 0.18, 7 + 0.5 + o[1] + (i - 1.5) * 0.18]; }
  const [x, y] = p <= 50 ? LOOP[loopSquare(c, p)] : HOME_COLS[c][p - 51];
  return [x + 0.5, y + 0.5];
}
