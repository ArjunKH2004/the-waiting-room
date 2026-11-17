import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanText, holdReason, validateSubmission, makeFormatter, publicMessage } from '../server/messages.js';

test('cleanText strips control and bidi characters and collapses whitespace', () => {
  assert.equal(cleanText('  hello‮\n\tthere\u0000  ', 50), 'hello there');
  assert.equal(cleanText('a'.repeat(300), 10), 'a'.repeat(10));
  assert.equal(cleanText(42, 10), '');
});

test('validateSubmission defaults to ANONYMOUS and rejects empty or honeypot', () => {
  assert.deepEqual(validateSubmission({ message: 'I hope I figure things out.', name: '' }), { ok: true, name: 'ANONYMOUS', body: 'I hope I figure things out.' });
  assert.equal(validateSubmission({ message: 'x', name: 'Mira', anonymous: true }).name, 'ANONYMOUS');
  assert.equal(validateSubmission({ message: '   ' }).ok, false);
  assert.equal(validateSubmission({ message: '!!!' }).ok, false);
  assert.equal(validateSubmission({ message: 'hi', website: 'spam' }).ok, false);
  assert.equal(validateSubmission({ message: 'x'.repeat(400) }).ok, false);
});

test('HTML is kept as inert text, never interpreted', () => {
  const v = validateSubmission({ message: '<script>alert(1)</script> hello' });
  assert.equal(v.ok, true);
  assert.equal(v.body, '<script>alert(1)</script> hello'); // stored verbatim; the client only ever uses textContent
});

test('holdReason flags personal information and links', () => {
  assert.equal(holdReason("To whoever reads this, you're not late.", ''), null);
  assert.equal(holdReason('see www.example.com', ''), 'link');
  assert.equal(holdReason('mail me a@b.co', ''), 'email');
  assert.equal(holdReason('call 98470 12345', ''), 'number');
  assert.equal(holdReason('find me @someone', ''), 'handle');
  assert.equal(holdReason('flight 2026 was fine', ''), null);
  assert.equal(holdReason('anything', '', { premoderate: true }), 'premoderation');
});

test('formatter renders IST date and time from server timestamps', () => {
  const fmt = makeFormatter('Asia/Kolkata');
  assert.deepEqual(fmt('2026-01-01T00:00:00Z'), { date: '01 JAN 2026', time: '05:30', tz: 'IST' });
  const hidden = publicMessage({ serial: 7, createdAt: '2026-01-01T00:00:00Z', status: 'hidden', name: 'x', body: 'secret' }, fmt);
  assert.equal(hidden.body, undefined);
  assert.equal(hidden.status, 'withheld');
  assert.equal(hidden.serial, 7);
});

test('validateLook keeps only known options', async () => {
  const { validateLook, DEFAULT_LOOK } = await import('../shared/avatar.js');
  assert.deepEqual(validateLook(null), { ...DEFAULT_LOOK, extras: [] });
  const l = validateLook({ skin: 'deep', eyes: '<b>', extras: ['scarf', 'scarf', 'nope'], other: 1 });
  assert.equal(l.skin, 'deep'); assert.equal(l.eyes, DEFAULT_LOOK.eyes); assert.deepEqual(l.extras, ['scarf']); assert.equal(l.other, undefined);
});
