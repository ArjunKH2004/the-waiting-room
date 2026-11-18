import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newChess, legalMoves, chessMove } from '../shared/chess.js';
import { newLudo, ludoStart, ludoRoll, ludoMove, ludoLeave, LOOP, loopSquare, HOME } from '../shared/ludo.js';

const sq = (n) => 'abcdefgh'.indexOf(n[0]) + (Number(n[1]) - 1) * 8;
const play = (st, ...moves) => moves.reduce((s, m) => { const [f, t, promo] = m.split(/[-=]/); const n = chessMove(s, { from: sq(f), to: sq(t), promo }); assert.ok(n, `illegal: ${m}`); return n; }, st);

test('chess: 20 opening moves, illegal moves refused, turns alternate', () => {
  const st = newChess();
  assert.equal(legalMoves(st).length, 20);
  assert.equal(chessMove(st, { from: sq('e2'), to: sq('e5') }), null);
  assert.equal(chessMove(st, { from: sq('e7'), to: sq('e5') }), null, 'not black to move');
  assert.equal(play(st, 'e2-e4').turn, 'b');
});

test("chess: fool's mate is checkmate for black", () => {
  const st = play(newChess(), 'f2-f3', 'e7-e5', 'g2-g4', 'd8-h4');
  assert.equal(st.status, 'mate'); assert.equal(st.winner, 'b'); assert.equal(legalMoves(st).length, 0);
});

test('chess: castling, en passant and promotion', () => {
  let st = play(newChess(), 'e2-e4', 'a7-a6', 'g1-f3', 'a6-a5', 'f1-c4', 'a5-a4', 'e1-g1');
  assert.equal(st.board[sq('g1')], 'K'); assert.equal(st.board[sq('f1')], 'R');
  st = play(newChess(), 'e2-e4', 'a7-a6', 'e4-e5', 'd7-d5', 'e5-d6');
  assert.equal(st.board[sq('d5')], '', 'en passant removed the pawn');
  st = newChess(); st.board = Array(64).fill(''); st.board[sq('e1')] = 'K'; st.board[sq('h8')] = 'k'; st.board[sq('a7')] = 'P';
  st = play(st, 'a7-a8=Q');
  assert.equal(st.board[sq('a8')], 'Q'); assert.equal(st.check, true);
});

test('ludo: board loop, start needs two players, six to leave the yard', () => {
  assert.equal(LOOP.length, 52); assert.equal(new Set(LOOP.map(String)).size, 52);
  assert.equal(ludoStart([1]), null);
  let st = ludoStart([0, 2]);
  assert.deepEqual(st.players, [0, 2]); assert.equal(st.turn, 0);
  const rolled = ludoRoll(st, () => 0.1); // a 1: nothing can leave the yard, turn passes
  assert.equal(rolled.dice, 1); assert.equal(rolled.turn, 2); assert.equal(rolled.rolled, false);
  st = ludoRoll(st, () => 0.99); // a 6
  assert.equal(st.dice, 6); assert.equal(st.rolled, true);
  st = ludoMove(st, 0);
  assert.equal(st.tokens[0][0], 0); assert.equal(st.turn, 0, 'a six rolls again');
});

test('ludo: capture sends home, safe squares protect, exact roll to finish, win', () => {
  let st = ludoStart([0, 1]);
  st.tokens[1][0] = 0;                // green token on loop square 13
  st.tokens[0][0] = 10;               // red token 3 behind it (square 10)
  st = { ...st, dice: 3, rolled: true };
  st = ludoMove(st, 0);
  assert.equal(loopSquare(0, st.tokens[0][0]), 13);
  assert.equal(st.tokens[1][0], 0, "green's start square is safe");
  st = { ...ludoStart([0, 1]), dice: 2, rolled: true };
  st.tokens[1][0] = 1; st.tokens[0][0] = 12;  // green on square 14 (not safe)
  st = ludoMove(st, 0);
  assert.equal(st.tokens[1][0], -1, 'captured'); assert.equal(st.turn, 0, 'capture earns another roll');
  st = { ...ludoStart([0, 1]), dice: 5, rolled: true };
  st.tokens[0] = [HOME, HOME, HOME, 53];
  assert.equal(ludoMove(st, 3), null, 'needs exactly 3');
  st = ludoMove({ ...st, dice: 3 }, 3);
  assert.equal(st.status, 'won'); assert.equal(st.winner, 0);
  const left = ludoLeave(ludoStart([0, 1, 2]), 1);
  assert.deepEqual(left.players, [0, 2]);
  assert.equal(ludoLeave(left, 2).status, 'won');
  assert.equal(newLudo().status, 'lobby');
});

test('ludo: "roll again" only for the player who earned it; the die remembers who rolled', () => {
  let st = ludoStart([0, 1]);
  st = ludoRoll(st, () => 0.1);                 // red rolls a 1: no move, turn passes to green
  assert.equal(st.turn, 1); assert.equal(st.roller, 0); assert.equal(st.again, false);
  st = ludoRoll(st, () => 0.99); st = ludoMove(st, 0); // green: 6, token out, rolls again
  assert.equal(st.turn, 1); assert.equal(st.again, true);
});
