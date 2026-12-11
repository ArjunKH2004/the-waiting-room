// Drawing the chess and ludo boards onto a canvas: used for the table tops in the
// lounge and for the board you play on when seated.
import { LOOP, HOME_COLS, YARDS, LUDO_COLORS, START, SAFE, tokenCell } from '../../../shared/ludo.js';

const GLYPH = { K: '♚', Q: '♛', R: '♜', B: '♝', N: '♞', P: '♟' };

/** Chess. opts: flip (Black at the bottom), pieces (draw them; off for the 3D table),
 *  sel (selected square), targets (legal target squares), labels. */
export function drawChess(g, size, st, { flip = false, pieces = true, sel = -1, targets = [], labels = true } = {}) {
  const c = size / 8;
  const at = (sq) => { const f = sq % 8, r = Math.floor(sq / 8); return flip ? [(7 - f) * c, r * c] : [f * c, (7 - r) * c]; };
  for (let sq = 0; sq < 64; sq++) {
    const [x, y] = at(sq), light = (sq % 8 + Math.floor(sq / 8)) % 2 === 1;
    g.fillStyle = light ? '#e9dcc2' : '#8a6648'; g.fillRect(x, y, c, c);
  }
  if (st.last) for (const sq of [st.last.from, st.last.to]) { const [x, y] = at(sq); g.fillStyle = 'rgba(244,196,48,0.38)'; g.fillRect(x, y, c, c); }
  if (st.check) { const k = st.board.indexOf(st.turn === 'w' ? 'K' : 'k'); if (k >= 0) { const [x, y] = at(k); g.fillStyle = 'rgba(214,69,65,0.55)'; g.fillRect(x, y, c, c); } }
  if (sel >= 0) { const [x, y] = at(sel); g.strokeStyle = '#f4c430'; g.lineWidth = c * 0.07; g.strokeRect(x + c * 0.04, y + c * 0.04, c * 0.92, c * 0.92); }
  for (const t of targets) {
    const [x, y] = at(t); g.fillStyle = 'rgba(20,22,25,0.35)'; g.beginPath();
    if (st.board[t]) { g.lineWidth = c * 0.08; g.strokeStyle = 'rgba(20,22,25,0.45)'; g.arc(x + c / 2, y + c / 2, c * 0.44, 0, Math.PI * 2); g.stroke(); }
    else { g.arc(x + c / 2, y + c / 2, c * 0.15, 0, Math.PI * 2); g.fill(); }
  }
  if (labels) {
    g.font = `600 ${Math.round(c * 0.2)}px sans-serif`;
    for (let i = 0; i < 8; i++) {
      const f = flip ? 7 - i : i, r = flip ? i : 7 - i;
      g.fillStyle = i % 2 ? '#e9dcc2' : '#8a6648'; g.textAlign = 'right'; g.textBaseline = 'bottom';
      g.fillText('abcdefgh'[f], (i + 1) * c - 3, size - 2);
      g.fillStyle = i % 2 ? '#8a6648' : '#e9dcc2'; g.textAlign = 'left'; g.textBaseline = 'top';
      g.fillText(String(r + 1), 3, i * c + 2);
    }
  }
  if (!pieces) return;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `${Math.round(c * 0.82)}px "Segoe UI Symbol", "DejaVu Sans", "Noto Sans Symbols 2", serif`;
  for (let sq = 0; sq < 64; sq++) {
    const p = st.board[sq]; if (!p) continue;
    const [x, y] = at(sq), white = p === p.toUpperCase();
    const ch = GLYPH[p.toUpperCase()];
    g.lineWidth = c * 0.06; g.strokeStyle = white ? '#2a2420' : '#e9e2d4';
    g.strokeText(ch, x + c / 2, y + c * 0.54);
    g.fillStyle = white ? '#fbf7ee' : '#1d1b19'; g.fillText(ch, x + c / 2, y + c * 0.54);
  }
}

/** Chess square at canvas point (x, y). */
export function chessSquareAt(size, x, y, flip) {
  const c = size / 8, f = Math.floor(x / c), rr = Math.floor(y / c);
  if (f < 0 || f > 7 || rr < 0 || rr > 7) return -1;
  return flip ? rr * 8 + (7 - f) : (7 - rr) * 8 + f;
}

/** Ludo. opts: highlight (token indices of the colour to move that can move). */
export function drawLudo(g, size, st, { highlight = [] } = {}) {
  const c = size / 15;
  // Every edge on a whole pixel, so tiles meet cleanly and the grid lines are crisp and even
  // (15 cells rarely divide the canvas exactly).
  const P = (v) => Math.round(v * c);
  const rect = (x, y, w, h, fill) => { g.fillStyle = fill; g.fillRect(P(x), P(y), P(x + w) - P(x), P(y + h) - P(y)); };
  const cells = [];
  const cell = (x, y, fill) => { rect(x, y, 1, 1, fill); cells.push([x, y]); };
  g.fillStyle = '#f2ece0'; g.fillRect(0, 0, size, size);
  // yards
  YARDS.forEach(([x, y], i) => {
    const col = LUDO_COLORS[i].hex;
    rect(x, y, 6, 6, col);
    rect(x + 1, y + 1, 4, 4, '#f7f2e8');
    for (let k = 0; k < 4; k++) { g.fillStyle = col; g.globalAlpha = 0.35; g.beginPath(); g.arc((x + 2 + (k % 2) * 2) * c, (y + 2 + Math.floor(k / 2) * 2) * c, c * 0.62, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1; }
  });
  // track
  LOOP.forEach(([x, y], i) => {
    const s = START.indexOf(i);
    cell(x, y, s >= 0 ? LUDO_COLORS[s].hex : '#fbf8f1');
    if (SAFE.has(i) && s < 0) { g.fillStyle = '#b9ad94'; star(g, (x + 0.5) * c, (y + 0.5) * c, c * 0.32); }
  });
  HOME_COLS.forEach((col, i) => col.forEach(([x, y]) => cell(x, y, LUDO_COLORS[i].hex)));
  // one shared line along every tile edge (not an outline inside each tile, which doubled up)
  g.strokeStyle = 'rgba(60,50,35,0.32)'; g.lineWidth = Math.max(1, Math.round(c / 20)) * 2;
  g.beginPath();
  for (const [x, y] of cells) g.rect(P(x), P(y), P(x + 1) - P(x), P(y + 1) - P(y));
  g.stroke();
  // centre: four triangles
  const m = P(6), n = P(9), mid = (m + n) / 2;
  [[m, m, n, m], [n, m, n, n], [n, n, m, n], [m, n, m, m]].forEach(([x1, y1, x2, y2], i) => {
    g.fillStyle = LUDO_COLORS[[1, 2, 3, 0][i]].hex; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.lineTo(mid, mid); g.closePath(); g.fill();
  });
  // tokens (the colour to move drawn last, so it sits on top)
  const order = [0, 1, 2, 3].sort((a, b) => (a === st.turn) - (b === st.turn));
  for (const col of order) {
    if (st.status !== 'lobby' && !st.players.includes(col)) continue;
    st.tokens[col].forEach((p, i) => {
      const [x, y] = tokenCell(col, i, p);
      const r = c * (p === 56 ? 0.22 : 0.34);
      const glow = col === st.turn && highlight.includes(i);
      if (glow) { g.fillStyle = 'rgba(255,255,255,0.9)'; g.beginPath(); g.arc(x * c, y * c, r + c * 0.12, 0, Math.PI * 2); g.fill(); }
      g.fillStyle = 'rgba(0,0,0,0.3)'; g.beginPath(); g.arc(x * c + 1.5, y * c + 2, r, 0, Math.PI * 2); g.fill();
      g.fillStyle = LUDO_COLORS[col].hex; g.beginPath(); g.arc(x * c, y * c, r, 0, Math.PI * 2); g.fill();
      g.lineWidth = Math.max(1, c * 0.07); g.strokeStyle = '#fff'; g.stroke();
    });
  }
  // the die, in the centre
  const who = st.roller ?? st.turn;
  if (st.dice) drawDie(g, mid, mid, c * 1.25, st.dice, who != null ? LUDO_COLORS[who].hex : '#333');
}

function star(g, x, y, r) {
  g.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  g.closePath(); g.fill();
}

export function drawDie(g, cx, cy, s, n, edge = '#333') {
  g.fillStyle = '#fffdf8'; g.strokeStyle = edge; g.lineWidth = s * 0.08;
  const r = s * 0.18, x = cx - s / 2, y = cy - s / 2;
  g.beginPath(); g.roundRect ? g.roundRect(x, y, s, s, r) : g.rect(x, y, s, s); g.fill(); g.stroke();
  const pip = (px, py) => { g.fillStyle = '#1d1b19'; g.beginPath(); g.arc(x + px * s, y + py * s, s * 0.09, 0, Math.PI * 2); g.fill(); };
  const P = { 1: [[0.5, 0.5]], 2: [[0.28, 0.28], [0.72, 0.72]], 3: [[0.28, 0.28], [0.5, 0.5], [0.72, 0.72]], 4: [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]],
    5: [[0.28, 0.28], [0.72, 0.28], [0.5, 0.5], [0.28, 0.72], [0.72, 0.72]], 6: [[0.28, 0.25], [0.72, 0.25], [0.28, 0.5], [0.72, 0.5], [0.28, 0.75], [0.72, 0.75]] };
  for (const [px, py] of P[n] || []) pip(px, py);
}

/** Which movable token (index) of the colour to move is at canvas point (x, y)? */
export function ludoTokenAt(size, st, x, y, candidates) {
  const c = size / 15;
  let best = -1, bd = c * 0.6;
  for (const i of candidates) {
    const [tx, ty] = tokenCell(st.turn, i, st.tokens[st.turn][i]);
    const d = Math.hypot(tx * c - x, ty * c - y);
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}
