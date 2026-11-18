// The board you play on while seated at the chess or ludo table: click a piece, then
// where it goes (chess), or Roll then click a highlighted token (ludo). The server
// checks every move; this panel only offers what the rules allow.
import { legalMoves } from '../../../shared/chess.js';
import { LUDO_COLORS, movable } from '../../../shared/ludo.js';
import { drawChess, chessSquareAt, drawLudo, ludoTokenAt } from '../games/draw.js';

const $ = (id) => document.getElementById(id);
const SIZE = 480;

/** The starter's name, without our own "(you)" tag. */
const hostName = (seats, side) => (seats[side] || 'The last person to sit down').replace(/ \(you\)$/, '');

export function createGamePanel({ send, onLeave, names }) {
  const el = document.createElement('div');
  el.id = 'game-panel'; el.className = 'game-panel'; el.hidden = true;
  el.innerHTML = `
    <header><b id="gp-title"></b><span id="gp-you" class="gp-you"></span><button type="button" id="gp-leave" class="gp-leave">Leave table</button></header>
    <canvas id="gp-board" width="${SIZE}" height="${SIZE}"></canvas>
    <p id="gp-status" class="gp-status"></p>
    <div id="gp-promo" class="gp-row" hidden></div>
    <div id="gp-actions" class="gp-row"></div>
    <p id="gp-seats" class="gp-seats"></p>`;
  $('hud').append(el);
  const canvas = $('gp-board'), g = canvas.getContext('2d');
  let game = null, side = null, st = null, sel = -1;
  $('gp-leave').onclick = () => onLeave();

  const button = (label, fn, { primary = false, disabled = false } = {}) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.disabled = disabled;
    if (primary) b.className = 'primary'; b.onclick = fn; return b;
  };

  function render() {
    if (!game || !st) return;
    const seats = names(game); // side -> name
    if (game === 'chess') {
      const colour = side === 0 ? 'w' : 'b', mine = st.turn === colour && st.status === 'play';
      const targets = sel >= 0 ? legalMoves(st).filter((m) => m.from === sel).map((m) => m.to) : [];
      drawChess(g, SIZE, st, { flip: side === 1, sel, targets: [...new Set(targets)] });
      $('gp-title').textContent = 'Chess';
      $('gp-you').textContent = `You play ${side === 0 ? 'White' : 'Black'}`;
      const other = seats[1 - side];
      $('gp-status').textContent =
        st.status === 'mate' ? `Checkmate - ${st.winner === 'w' ? 'White' : 'Black'} wins${st.winner === colour ? ' (you!)' : ''}.`
        : st.status === 'stalemate' ? 'Stalemate - a draw.' : st.status === 'draw' ? 'Draw.'
        : !other ? 'Waiting for someone to sit opposite you.'
        : mine ? `Your move${st.check ? ' - you are in check!' : '.'}` : `${other} is thinking…`;
      $('gp-actions').replaceChildren(button(st.status === 'play' ? 'Reset the board' : 'New game', () => {
        if (st.status === 'play' && st.moveNo > 1 && !confirm('Start a new game? The current one ends for both of you.')) return;
        send({ g: 'chess', a: 'new' });
      }, { primary: st.status !== 'play' }));
      $('gp-seats').textContent = `White: ${seats[0] || '-'} · Black: ${seats[1] || '-'}`;
    } else {
      const mineTurn = st.status === 'play' && st.turn === side;
      const can = mineTurn && st.rolled ? movable(st, side, st.dice) : [];
      drawLudo(g, SIZE, st, { highlight: can });
      const me = LUDO_COLORS[side].id;
      $('gp-title').textContent = 'Ludo';
      $('gp-you').innerHTML = ''; const dot = document.createElement('span'); dot.className = 'gp-dot'; dot.style.background = LUDO_COLORS[side].hex;
      $('gp-you').append(dot, `You are ${me}`);
      const seated = Object.keys(seats).length;
      const playing = st.status === 'play' && st.players.includes(side);
      $('gp-status').textContent =
        st.status === 'lobby' || (st.status === 'won' && !playing) ? (seated < 2 ? 'Waiting for at least one more player to sit down.'
          : st.host === side ? `${seated} players seated - you can start the game.`
          : `${seated} players seated - ${hostName(seats, st.host)} can start the game.`)
        : st.status === 'won' ? `${st.winner == null ? 'Game over.' : `${LUDO_COLORS[st.winner].id[0].toUpperCase() + LUDO_COLORS[st.winner].id.slice(1)} wins!${st.winner === side ? ' (you!)' : ''}`} ${seated < 2 ? '' : st.host === side ? 'You can start the next game.' : `${hostName(seats, st.host)} can start the next game.`}`
        : !playing ? 'A game is on - you can join the next one.'
        : mineTurn ? (st.rolled ? `You rolled ${st.dice} - click a highlighted token.` : `Your turn - roll the die.${st.last ? ` (${st.last})` : ''}`)
        : `${seats[st.turn] || LUDO_COLORS[st.turn].id}'s turn. ${st.last || ''}`;
      const acts = [];
      if (st.status !== 'play' && st.host === side) acts.push(button(st.status === 'won' ? 'Play again' : 'Start the game', () => send({ g: 'ludo', a: 'start' }), { primary: true, disabled: seated < 2 }));
      else if (playing) acts.push(button(st.again && !st.rolled && mineTurn ? 'Roll again' : 'Roll the die', () => send({ g: 'ludo', a: 'roll' }), { primary: true, disabled: !mineTurn || st.rolled }));
      $('gp-actions').replaceChildren(...acts);
      $('gp-seats').replaceChildren(...[0, 1, 2, 3].map((i) => {
        const s = document.createElement('span'); s.className = 'gp-seat';
        const d = document.createElement('span'); d.className = 'gp-dot'; d.style.background = LUDO_COLORS[i].hex;
        s.append(d, seats[i] || '-'); return s;
      }));
    }
  }

  canvas.onclick = (e) => {
    if (!st) return;
    const r = canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * SIZE, y = ((e.clientY - r.top) / r.height) * SIZE;
    if (game === 'chess') {
      const colour = side === 0 ? 'w' : 'b';
      if (st.turn !== colour || st.status !== 'play') return;
      const sq = chessSquareAt(SIZE, x, y, side === 1); if (sq < 0) return;
      const p = st.board[sq];
      if (sel >= 0) {
        const ms = legalMoves(st).filter((m) => m.from === sel && m.to === sq);
        if (ms.length) {
          if (ms.some((m) => m.promo)) return askPromo(sel, sq);
          send({ g: 'chess', a: 'move', from: sel, to: sq }); sel = -1; render(); return;
        }
      }
      sel = p && (p === p.toUpperCase() ? 'w' : 'b') === colour && sq !== sel ? sq : -1;
      render();
    } else {
      if (st.status !== 'play' || st.turn !== side || !st.rolled) return;
      const i = ludoTokenAt(SIZE, st, x, y, movable(st, side, st.dice));
      if (i >= 0) send({ g: 'ludo', a: 'move', i });
    }
  };

  function askPromo(from, to) {
    const row = $('gp-promo'); row.hidden = false;
    row.replaceChildren(document.createTextNode('Promote to: '), ...[['Q', 'Queen'], ['R', 'Rook'], ['B', 'Bishop'], ['N', 'Knight']].map(([p, n]) =>
      button(n, () => { row.hidden = true; send({ g: 'chess', a: 'move', from, to, promo: p }); sel = -1; render(); })));
  }

  return {
    get open() { return !el.hidden; },
    get game() { return game; },
    show(g, s, state) { game = g; side = s; st = state; sel = -1; $('gp-promo').hidden = true; el.hidden = false; render(); },
    hide() { el.hidden = true; game = null; side = null; },
    update(g, state) { if (g !== game) return; st = state; if (sel >= 0 && !legalMoves(st).some((m) => m.from === sel)) sel = -1; render(); },
    refresh: render,
  };
}
