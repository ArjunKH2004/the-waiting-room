// Announcement voice: uses a stand-in for the ElevenLabs API.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/index.js';
import { currentAnnouncementSlot, announcementForSlot, DEFAULT_CLOCK, allAnnouncementTexts } from '../shared/timeline.js';

const quiet = { info() {}, warn() {}, error() {} };
const mp3 = fs.readFileSync(new URL('./fixtures/tone.mp3', import.meta.url));

function fakeElevenLabs() {
  const calls = [];
  const srv = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => { body += c; });
    req.on('end', () => { calls.push({ url: req.url, key: req.headers['xi-api-key'], body: JSON.parse(body) }); res.writeHead(200, { 'Content-Type': 'audio/mpeg' }); res.end(mp3); });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, calls, url: `http://127.0.0.1:${srv.address().port}` })));
}
// The current slot may be silent; find a voiced slot within the allowed window.
function voicedSlot() {
  const cur = currentAnnouncementSlot(Date.now(), DEFAULT_CLOCK);
  return [cur, cur + 1].find((s) => announcementForSlot(s, DEFAULT_CLOCK)); // not cur-1: it can expire mid-test
}

test('the set of announcements is small and finite', () => {
  const texts = allAnnouncementTexts();
  assert.ok(texts.length > 10 && texts.length < 60, `got ${texts.length}`);
});

test('announcements are voiced once, cached, and limited to current slots', async (t) => {
  const el = await fakeElevenLabs();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-ann-'));
  const app = await createServer({ env: { PORT: '0', HOST: '127.0.0.1', SQLITE_PATH: path.join(dir, 'db.sqlite'), HASH_SECRET: 'x', ELEVENLABS_API_KEY: 'test-key', ELEVENLABS_VOICE_ID: 'voice123', ELEVENLABS_API_URL: el.url, ANNOUNCEMENT_CACHE_DIR: path.join(dir, 'ann') }, log: quiet });
  t.after(async () => { await app.close(); el.srv.close(); });
  const { port } = await app.listen();
  const base = `http://127.0.0.1:${port}`;
  const slot = voicedSlot();
  if (slot === undefined) return t.skip('no voiced slot right now');

  const r1 = await fetch(`${base}/api/announcements/${slot}.mp3`);
  assert.equal(r1.status, 200);
  assert.equal(r1.headers.get('content-type'), 'audio/mpeg');
  assert.equal(Buffer.from(await r1.arrayBuffer()).length, mp3.length);
  assert.equal(el.calls.length, 1);
  assert.equal(el.calls[0].key, 'test-key');
  assert.match(el.calls[0].url, /^\/v1\/text-to-speech\/voice123\?/);
  assert.equal(el.calls[0].body.text, announcementForSlot(slot, DEFAULT_CLOCK).text);

  // concurrent + repeated requests reuse the one generation
  await Promise.all([1, 2, 3].map(() => fetch(`${base}/api/announcements/${slot}.mp3`).then((r) => r.arrayBuffer())));
  assert.equal(el.calls.length, 1);

  // far-away slots are refused (no paying for audio nobody will hear)
  assert.equal((await fetch(`${base}/api/announcements/${slot + 50}.mp3`)).status, 400);
  assert.equal((await (await fetch(`${base}/api/config`)).json()).voice, true);
});

test('without a key the endpoint reports no voice and clients fall back', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-ann-'));
  const app = await createServer({ env: { PORT: '0', HOST: '127.0.0.1', SQLITE_PATH: path.join(dir, 'db.sqlite'), HASH_SECRET: 'x', ELEVENLABS_API_KEY: '', ANNOUNCEMENT_CACHE_DIR: path.join(dir, 'none') }, log: quiet });
  t.after(() => app.close());
  const { port } = await app.listen();
  assert.equal((await (await fetch(`http://127.0.0.1:${port}/api/config`)).json()).voice, false);
  const slot = voicedSlot();
  if (slot !== undefined) assert.equal((await fetch(`http://127.0.0.1:${port}/api/announcements/${slot}.mp3`)).status, 404);
});
