// When the New Year fireworks go off: the midnight show on 1 January 2027, then only on
// in-world nights until the end of 5 January (real days, in the lounge's time zone).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fireworksRate, newYearAt } from '../client/src/scene/fireworks.js';
import { DEFAULT_CLOCK, dayPhase } from '../shared/timeline.js';

const NY = newYearAt(2027, 'Asia/Kolkata');
const hourOf = (ms) => dayPhase(ms, DEFAULT_CLOCK) * 24;
/** The first moment at or after ms whose in-world hour passes test. */
const find = (ms, ok) => { while (!ok(hourOf(ms))) ms += 30e3; return ms; };

test('midnight is 1 January 2027, 00:00 IST', () => {
  assert.equal(new Date(NY).toISOString(), '2026-12-31T18:30:00.000Z');
});

test('nothing before midnight, a show at midnight whatever the in-world time', () => {
  assert.equal(fireworksRate(NY - 1000, NY), 0);
  assert.ok(fireworksRate(NY, NY) > 3);
  const day = find(NY + 60e3, (h) => h > 11 && h < 15);
  if (day < NY + 10 * 60e3) assert.ok(fireworksRate(day, NY) > 0);
  assert.ok(fireworksRate(NY + 9.5 * 60e3, NY) >= 4); // the finale
});

test('1-5 January: every in-world night, never by day', () => {
  for (let d = 1; d <= 4; d++) {
    const start = NY + d * 86400e3;
    assert.equal(fireworksRate(find(start, (h) => h > 12 && h < 15), NY), 0, `day ${d}, in-world afternoon`);
    assert.ok(fireworksRate(find(start, (h) => h > 22 && h < 23), NY) > 0, `day ${d}, in-world night`);
  }
});

test('over after 5 January', () => {
  const after = NY + 5 * 86400e3;
  assert.equal(fireworksRate(find(after, (h) => h > 22 && h < 23), NY), 0);
});
