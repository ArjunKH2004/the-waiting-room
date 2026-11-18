// Chess rules, shared by the server (which decides) and the browser (which shows
// legal moves). Squares are 0..63: index = rank * 8 + file, rank 0 is White's back rank.
// Pieces: 'PNBRQK' White, 'pnbrqk' Black, '' empty.

const BACK = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];
export const FILES = 'abcdefgh';
export const sqName = (s) => FILES[s % 8] + (Math.floor(s / 8) + 1);

export function newChess() {
  const board = Array(64).fill('');
  for (let f = 0; f < 8; f++) {
    board[f] = BACK[f]; board[8 + f] = 'P';
    board[48 + f] = 'p'; board[56 + f] = BACK[f].toLowerCase();
  }
  return { board, turn: 'w', castle: 'KQkq', ep: -1, half: 0, status: 'play', winner: null, last: null, check: false, moveNo: 1 };
}

const colorOf = (p) => (!p ? null : p === p.toUpperCase() ? 'w' : 'b');
const on = (r, f) => r >= 0 && r < 8 && f >= 0 && f < 8;
const KN = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const KG = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const ROOK = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const BISHOP = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

/** Is square s attacked by colour `by`? */
export function attacked(board, s, by) {
  const r = Math.floor(s / 8), f = s % 8;
  const is = (rr, ff, types) => { if (!on(rr, ff)) return false; const p = board[rr * 8 + ff]; return p && colorOf(p) === by && types.includes(p.toUpperCase()); };
  const dir = by === 'w' ? -1 : 1; // a white pawn attacks upwards, so it sits one rank below
  if (is(r + dir, f - 1, 'P') || is(r + dir, f + 1, 'P')) return true;
  for (const [dr, df] of KN) if (is(r + dr, f + df, 'N')) return true;
  for (const [dr, df] of KG) if (is(r + dr, f + df, 'K')) return true;
  for (const [dirs, types] of [[ROOK, 'RQ'], [BISHOP, 'BQ']]) {
    for (const [dr, df] of dirs) {
      let rr = r + dr, ff = f + df;
      while (on(rr, ff)) {
        const p = board[rr * 8 + ff];
        if (p) { if (colorOf(p) === by && types.includes(p.toUpperCase())) return true; break; }
        rr += dr; ff += df;
      }
    }
  }
  return false;
}

const kingSq = (board, c) => board.indexOf(c === 'w' ? 'K' : 'k');
export const inCheck = (st, c = st.turn) => attacked(st.board, kingSq(st.board, c), c === 'w' ? 'b' : 'w');

function pseudo(st) {
  const { board, turn: c } = st, out = [];
  const enemy = c === 'w' ? 'b' : 'w';
  for (let s = 0; s < 64; s++) {
    const p = board[s]; if (!p || colorOf(p) !== c) continue;
    const r = Math.floor(s / 8), f = s % 8, t = p.toUpperCase();
    const add = (to, extra = {}) => out.push({ from: s, to, ...extra });
    if (t === 'P') {
      const d = c === 'w' ? 1 : -1, start = c === 'w' ? 1 : 6, last = c === 'w' ? 7 : 0;
      const push = (to) => (Math.floor(to / 8) === last ? ['Q', 'R', 'B', 'N'].forEach((q) => add(to, { promo: q })) : add(to));
      if (on(r + d, f) && !board[(r + d) * 8 + f]) {
        push((r + d) * 8 + f);
        if (r === start && !board[(r + 2 * d) * 8 + f]) add((r + 2 * d) * 8 + f);
      }
      for (const df of [-1, 1]) {
        if (!on(r + d, f + df)) continue;
        const to = (r + d) * 8 + f + df;
        if (board[to] && colorOf(board[to]) === enemy) push(to);
        else if (to === st.ep) add(to, { ep: true });
      }
    } else if (t === 'N' || t === 'K') {
      for (const [dr, df] of t === 'N' ? KN : KG) {
        if (!on(r + dr, f + df)) continue;
        const to = (r + dr) * 8 + f + df;
        if (colorOf(board[to]) !== c) add(to);
      }
      if (t === 'K') {
        const home = c === 'w' ? 4 : 60, rights = c === 'w' ? ['K', 'Q'] : ['k', 'q'];
        if (s === home && !attacked(board, s, enemy)) {
          if (st.castle.includes(rights[0]) && !board[s + 1] && !board[s + 2] && !attacked(board, s + 1, enemy) && !attacked(board, s + 2, enemy)) add(s + 2, { castle: 'k' });
          if (st.castle.includes(rights[1]) && !board[s - 1] && !board[s - 2] && !board[s - 3] && !attacked(board, s - 1, enemy) && !attacked(board, s - 2, enemy)) add(s - 2, { castle: 'q' });
        }
      }
    } else {
      const dirs = t === 'R' ? ROOK : t === 'B' ? BISHOP : [...ROOK, ...BISHOP];
      for (const [dr, df] of dirs) {
        let rr = r + dr, ff = f + df;
        while (on(rr, ff)) {
          const to = rr * 8 + ff;
          if (board[to]) { if (colorOf(board[to]) === enemy) add(to); break; }
          add(to); rr += dr; ff += df;
        }
      }
    }
  }
  return out;
}

/** Board after a move (no legality check). */
function play(st, m) {
  const board = st.board.slice();
  const p = board[m.from], c = colorOf(p), t = p.toUpperCase();
  const captured = board[m.to] || (m.ep ? (c === 'w' ? 'p' : 'P') : '');
  board[m.to] = m.promo ? (c === 'w' ? m.promo : m.promo.toLowerCase()) : p;
  board[m.from] = '';
  if (m.ep) board[m.to + (c === 'w' ? -8 : 8)] = '';
  if (m.castle === 'k') { board[m.from + 1] = board[m.from + 3]; board[m.from + 3] = ''; }
  if (m.castle === 'q') { board[m.from - 1] = board[m.from - 4]; board[m.from - 4] = ''; }
  let castle = st.castle;
  const strip = (ch) => { castle = castle.replace(ch, ''); };
  if (t === 'K') { strip(c === 'w' ? 'K' : 'k'); strip(c === 'w' ? 'Q' : 'q'); }
  for (const [sq, ch] of [[0, 'Q'], [7, 'K'], [56, 'q'], [63, 'k']]) if (m.from === sq || m.to === sq) strip(ch);
  const ep = t === 'P' && Math.abs(m.to - m.from) === 16 ? (m.from + m.to) / 2 : -1;
  return {
    ...st, board, castle, ep, turn: c === 'w' ? 'b' : 'w',
    half: t === 'P' || captured ? 0 : st.half + 1,
    moveNo: st.moveNo + (c === 'b' ? 1 : 0),
    last: { from: m.from, to: m.to, captured: captured || null },
  };
}

/** All legal moves for the side to move. */
export function legalMoves(st) {
  if (st.status !== 'play') return [];
  return pseudo(st).filter((m) => !inCheck(play(st, m), st.turn));
}

function insufficient(board) {
  const rest = board.filter((p) => p && p.toUpperCase() !== 'K');
  return rest.length === 0 || (rest.length === 1 && 'BN'.includes(rest[0].toUpperCase()));
}

/** Apply {from, to, promo?} if legal; returns the new state, or null. */
export function chessMove(st, { from, to, promo }) {
  const m = legalMoves(st).find((x) => x.from === from && x.to === to && (!x.promo || x.promo === (promo || 'Q')));
  if (!m) return null;
  const next = play(st, m);
  next.check = inCheck(next);
  if (!legalMoves({ ...next, status: 'play' }).length) {
    next.status = next.check ? 'mate' : 'stalemate';
    next.winner = next.check ? st.turn : null;
  } else if (next.half >= 100 || insufficient(next.board)) next.status = 'draw';
  return next;
}
