import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeRepeatVisits } from '../server/room.js';

const v = (id, name, hash, arrivedAt, leftAt) => ({ id, name, visitorHash: hash, arrivedAt, leftAt });

test('back-to-back visits by the same person become one row on the history board', () => {
  const rows = [ // newest first, as the database returns them
    v(6, 'Sam', 'a', '18:22', null),
    v(5, 'Sam', 'a', '17:01', '17:06'),
    v(4, 'Sam', 'a', '16:56', '17:00'),
    v(3, 'Ria', 'b', '16:50', '16:55'),
    v(2, 'Sam', 'a', '16:38', '16:47'),
    v(1, 'Sam', 'a', '16:32', '16:32'),
  ];
  assert.deepEqual(mergeRepeatVisits(rows).map((r) => [r.id, r.name, r.arrivedAt, r.leftAt]), [
    [6, 'Sam', '16:56', null],      // still waiting: in at the first of the run
    [3, 'Ria', '16:50', '16:55'],
    [2, 'Sam', '16:32', '16:47'],   // a different visitor in between: a separate row
  ]);
});

test('the same browser under a new name still merges (latest name shown); same name, different person does not', () => {
  const rows = [v(4, 'Sam', 'a', '4', '5'), v(3, 'Sam', 'b', '3', '4'), v(2, 'Samuel', 'b', '2', '3'), v(1, 'S', 'b', '1', '2')];
  assert.deepEqual(mergeRepeatVisits(rows).map((r) => [r.id, r.name, r.arrivedAt, r.leftAt]), [
    [4, 'Sam', '4', '5'],
    [3, 'Sam', '1', '4'],
  ]);
  assert.equal(rows[1].arrivedAt, '3'); // the input isn't changed
});

test('a streak of any length is one row', () => {
  const rows = Array.from({ length: 250 }, (_, k) => v(300 - k, 'Sam', 'a', String(300 - k), String(301 - k)));
  const out = mergeRepeatVisits(rows);
  assert.equal(out.length, 1);
  assert.deepEqual([out[0].arrivedAt, out[0].leftAt], ['51', '301']);
});
