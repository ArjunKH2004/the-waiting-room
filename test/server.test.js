// End-to-end tests against a real server and database.
// SQLite always runs; PostgreSQL runs too when TEST_DATABASE_URL is set.
import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import WebSocket from 'ws';
import pg from 'pg';
import { createServer } from '../server/index.js';

const quiet = { info() {}, warn() {}, error() {} };
const token = () => crypto.randomBytes(24).toString('hex');
let ipCounter = 1;

const running = new Set();
async function start(env) {
  const app = await createServer({ env: { PORT: '0', HOST: '127.0.0.1', ADMIN_TOKEN: 'admin-test', TRUST_PROXY: '1', HASH_SECRET: 'test-secret', ...env }, log: quiet });
  const { port } = await app.listen();
  running.add(app);
  const close = app.close.bind(app);
  app.close = async () => { if (!running.delete(app)) return; await close(); };
  const base = `http://127.0.0.1:${port}`;
  const req = async (method, p, body, headers = {}) => {
    const res = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.0.0.${ipCounter++}`, ...headers }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  return { app, base, port, req };
}

function backends() {
  const list = [['sqlite', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-test-'));
    return { SQLITE_PATH: path.join(dir, 'db.sqlite') };
  }]];
  if (process.env.TEST_DATABASE_URL) list.push(['postgres', async () => {
    const c = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
    await c.connect(); await c.query('DROP TABLE IF EXISTS messages, reports, faces, moderation_log, helpful_votes, visits'); await c.end();
    return { DATABASE_URL: process.env.TEST_DATABASE_URL };
  }]);
  return list;
}

afterEach(async () => { for (const app of [...running]) await app.close(); });

for (const [name, makeEnv] of backends()) {
  describe(`messages archive (${name})`, () => {
    test('serials are sequential, permanent across restarts, and never reused after moderation', async () => {
      const env = await makeEnv();
      let s = await start(env);
      const a = await s.req('POST', '/api/messages', { token: token(), name: 'Mira', message: 'I hope I figure things out.' });
      const b = await s.req('POST', '/api/messages', { token: token(), anonymous: true, message: 'Maybe I am not as late as I think.' });
      assert.equal(a.status, 201); assert.equal(b.status, 201);
      assert.equal(a.body.message.serial, 1); assert.equal(b.body.message.serial, 2);
      assert.equal(b.body.message.name, 'ANONYMOUS');
      assert.match(a.body.message.date, /^\d{2} [A-Z]{3} \d{4}$/);
      assert.match(a.body.message.time, /^\d{2}:\d{2}$/);
      assert.equal(a.body.message.tz, 'IST');

      // Moderator hides #1: it stays numbered in the archive, content withheld.
      const unauth = await s.req('POST', '/api/admin/messages/1', { status: 'hidden' });
      assert.equal(unauth.status, 401);
      const hid = await s.req('POST', '/api/admin/messages/1', { status: 'hidden' }, { Authorization: 'Bearer admin-test' });
      assert.equal(hid.status, 200);
      await s.app.close();

      // Restart on the same database.
      s = await start(env);
      const list = await s.req('GET', '/api/messages');
      assert.deepEqual(list.body.messages.map((m) => [m.serial, m.status]), [[2, 'visible'], [1, 'withheld']]);
      assert.equal(list.body.messages[1].body, undefined);
      const c = await s.req('POST', '/api/messages', { token: token(), message: 'I don’t know where I’m going, but I’m going.' });
      assert.equal(c.body.message.serial, 3);
      const board = await s.req('GET', '/api/messages/board');
      assert.deepEqual(board.body.messages.map((m) => m.serial).sort(), [2, 3]);
      const one = await s.req('GET', '/api/messages/1');
      assert.equal(one.body.message.status, 'withheld');
      await s.app.close();
    });

    test('personal information is held for review but still gets a serial', async () => {
      const s = await start(await makeEnv());
      const r = await s.req('POST', '/api/messages', { token: token(), message: 'call me 98470 12345' });
      assert.equal(r.status, 201); assert.equal(r.body.held, true); assert.equal(r.body.message.serial, 1);
      const pub = await s.req('GET', '/api/messages/1');
      assert.equal(pub.body.message.status, 'pending'); assert.equal(pub.body.message.body, undefined);
      const queue = await s.req('GET', '/api/admin/messages?filter=pending', null, { Authorization: 'Bearer admin-test' });
      assert.equal(queue.body.messages[0].holdReason, 'number');
      assert.equal(queue.body.messages[0].visitorHash, undefined);
      await s.app.close();
    });

    test('helpful votes: one per visitor, can be undone, not on your own message, ranked', async () => {
      const s = await start(await makeEnv());
      const author = token(), a = token(), b = token();
      const m1 = (await s.req('POST', '/api/messages', { token: author, message: 'To whoever reads this, you are not late.' })).body.message;
      const m2 = (await s.req('POST', '/api/messages', { token: token(), message: 'I hope I figure things out.' })).body.message;
      assert.equal(m1.helpful, 0);
      assert.equal((await s.req('POST', `/api/messages/${m1.serial}/helpful`, { token: author })).status, 403);
      assert.equal((await s.req('POST', `/api/messages/${m1.serial}/helpful`, { token: a })).body.helpful, 1);
      assert.equal((await s.req('POST', `/api/messages/${m1.serial}/helpful`, { token: a })).body.helpful, 1); // no double votes
      assert.equal((await s.req('POST', `/api/messages/${m1.serial}/helpful`, { token: b })).body.helpful, 2);
      assert.equal((await s.req('POST', `/api/messages/${m2.serial}/helpful`, { token: b })).body.helpful, 1);
      assert.equal((await s.req('POST', `/api/messages/${m2.serial}/helpful`, { token: b, on: false })).body.helpful, 0);
      assert.deepEqual((await s.req('POST', '/api/messages/voted', { token: b, serials: [m1.serial, m2.serial] })).body.voted, [m1.serial]);
      const board = (await s.req('GET', '/api/messages/board')).body;
      assert.deepEqual(board.latest.map((m) => m.serial), [m2.serial, m1.serial]);
      assert.deepEqual(board.helpful.map((m) => [m.serial, m.helpful]), [[m1.serial, 2]]);
      // hidden messages leave the lists and cannot be voted on
      await s.req('POST', `/api/admin/messages/${m1.serial}`, { status: 'hidden' }, { Authorization: 'Bearer admin-test' });
      assert.equal((await s.req('POST', `/api/messages/${m1.serial}/helpful`, { token: token() })).status, 404);
      assert.deepEqual((await s.req('GET', '/api/messages/helpful')).body.messages, []);
      await s.app.close();
    });

    test('rate limits, duplicates, validation and reports', async () => {
      const s = await start(await makeEnv());
      const t = token();
      assert.equal((await s.req('POST', '/api/messages', { token: t, message: 'first' })).status, 201);
      assert.equal((await s.req('POST', '/api/messages', { token: t, message: 'second' })).status, 429);
      assert.equal((await s.req('POST', '/api/messages', { token: 'nope', message: 'x' })).status, 400);
      assert.equal((await s.req('POST', '/api/messages', { token: token(), message: '' })).status, 400);
      // three different visitors report message 1 -> it goes back to review
      for (let i = 0; i < 3; i++) assert.equal((await s.req('POST', '/api/messages/1/report', { token: token(), reason: 'test' })).status, 200);
      assert.equal((await s.req('GET', '/api/messages/1')).body.message.status, 'pending');
      await s.app.close();
    });
  });
}

describe('multiplayer', () => {
  const connect = (s, tok, name) => new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${s.port}/ws`);
    const inbox = [];
    ws.on('message', (d) => inbox.push(JSON.parse(d)));
    ws.on('open', () => { ws.send(JSON.stringify({ t: 'hello', token: tok, name, look: { skin: 'ink', hair: 'bun', hat: '<img onerror=x>', extras: ['scarf', 'bogus'] } })); resolve({ ws, inbox }); });
  });
  const until = async (fn, ms = 4000, what = fn.toString()) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 20)); } throw new Error(`timed out waiting for ${what}`); };

  test('presence, movement, seats, chat and reconnection', async (t) => {
    const s = await start({ SQLITE_PATH: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wr-')), 'db.sqlite') });
    t.after(() => s.app.close()); // always shut down, even when an assertion fails
    const ta = token(), tb = token();
    const A = await connect(s, ta, 'A');
    const wa = await until(() => A.inbox.find((m) => m.t === 'welcome'));
    const B = await connect(s, tb, 'B');
    const wb = await until(() => B.inbox.find((m) => m.t === 'welcome'));
    assert.deepEqual(wb.players.map((p) => p.name), ['A']);
    // looks are validated against the shared option lists
    assert.equal(wb.players[0].look.skin, 'ink');
    assert.equal(wb.players[0].look.hair, 'bun');
    assert.equal(wb.players[0].look.hat, 'none');
    assert.deepEqual(wb.players[0].look.extras, ['scarf']);
    B.ws.send(JSON.stringify({ t: 'profile', name: 'Bee', look: { outfit: 'suit', outfitColor: 'navy' } }));
    const prof = await until(() => A.inbox.find((m) => m.t === 'profile'));
    assert.equal(prof.look.outfit, 'suit'); assert.equal(prof.name, 'Bee');
    await until(() => A.inbox.find((m) => m.t === 'join' && m.player.name === 'B'));

    // movement is relayed; impossible jumps are corrected
    B.ws.send(JSON.stringify({ t: 'state', x: wb.self.x + 0.2, z: wb.self.z, ry: 0, a: 'walk' }));
    await until(() => A.inbox.find((m) => m.t === 'states' && m.s.some((r) => r[0] === wb.id)));
    B.ws.send(JSON.stringify({ t: 'state', x: 15, z: 5, ry: 0, a: 'walk' }));
    await until(() => B.inbox.find((m) => m.t === 'correct'));

    // seats: first come, first served
    const { SEATS: ALL } = await import('../shared/config.js');
    const SOFA_SEAT = ALL.find((x) => x.sofa).id;
    { let { x, z } = wa.self; const tx = ALL[SOFA_SEAT].x - 0.8, tz = ALL[SOFA_SEAT].z; // walk A over in small steps
      while (Math.hypot(tx - x, tz - z) > 0.2) { const d = Math.hypot(tx - x, tz - z), k = Math.min(0.4, d) / d; x += (tx - x) * k; z += (tz - z) * k; A.ws.send(JSON.stringify({ t: 'state', x, z, ry: 0, a: 'walk' })); await new Promise((r) => setTimeout(r, 70)); } }
    A.ws.send(JSON.stringify({ t: 'sit', seat: SOFA_SEAT }));
    await until(() => B.inbox.find((m) => m.t === 'seat' && m.id === wa.id && m.seat === SOFA_SEAT));
    B.ws.send(JSON.stringify({ t: 'sit', seat: SOFA_SEAT }));
    await until(() => B.inbox.find((m) => m.t === 'seat-taken'));

    // piano notes are only relayed from the piano bench
    A.ws.send(JSON.stringify({ t: 'note', n: 60, on: 1 }));

    // chat, with HTML kept as text
    A.ws.send(JSON.stringify({ t: 'chat', text: '<b>hello</b>' }));
    const chat = await until(() => B.inbox.find((m) => m.t === 'chat'));
    assert.equal(chat.text, '<b>hello</b>');
    assert.ok(!B.inbox.some((m) => m.t === 'note'), 'notes from someone not at the piano are dropped');

    // A drops and comes back within the grace period: same id, still seated
    A.ws.terminate();
    await until(() => B.inbox.find((m) => m.t === 'away' && m.id === wa.id));
    const A2 = await connect(s, ta, 'A');
    const wa2 = await until(() => A2.inbox.find((m) => m.t === 'welcome'));
    assert.equal(wa2.id, wa.id);
    assert.equal(wa2.self.seat, SOFA_SEAT);
    assert.ok(!B.inbox.some((m) => m.t === 'leave' && m.id === wa.id));

    // a new message is broadcast live (fresh) and helpful votes are broadcast with the new count
    const posted = await s.req('POST', '/api/messages', { token: token(), message: 'Maybe I am not as late as I think.' });
    const live = await until(() => A2.inbox.find((m) => m.t === 'message' && m.message.serial === posted.body.message.serial));
    assert.equal(live.fresh, true);
    await s.req('POST', `/api/messages/${posted.body.message.serial}/helpful`, { token: token() });
    const hv = await until(() => B.inbox.find((m) => m.t === 'helpful'));
    assert.equal(hv.count, 1);

    // a song request switches the lounge's music for everyone; bogus tracks are ignored
    B.ws.send(JSON.stringify({ t: 'music', track: 99 }));
    B.ws.send(JSON.stringify({ t: 'music', track: 3 }));
    const mus = await until(() => A2.inbox.find((m) => m.t === 'music'));
    assert.equal(mus.track, 3); assert.equal(mus.base, 606); assert.equal(mus.by, 'Bee'); assert.ok(Math.abs(mus.startedAt - Date.now()) < 5000);

    // explicit leave removes immediately and is recorded in the visiting history
    A2.ws.send(JSON.stringify({ t: 'leave' }));
    await until(() => B.inbox.find((m) => m.t === 'leave' && m.id === wa.id));
    const hist = await until(() => [...B.inbox].reverse().find((m) => m.t === 'visits' && m.visits.some((v) => v.name === 'A' && v.left)));
    const names = hist.visits.map((v) => [v.name, !!v.left]);
    assert.deepEqual(names.find((n) => n[0] === 'A'), ['A', true]);
    assert.deepEqual(names.find((n) => n[0] === 'Bee'), ['Bee', false]); // renamed via profile, still here
    assert.match(hist.visits[0].arrived, /^\d{2}:\d{2}$/);
    const count = await until(() => [...B.inbox].reverse().find((m) => m.t === 'count' && m.lounge === 1)); // wait for the post-leave count
    assert.equal(count.lounge, 1);
    B.ws.close();
  });

  test('ludo: the last person to sit down starts; whoever gets up leaves the game', async (t) => {
    const s = await start({ SQLITE_PATH: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wr-')), 'db.sqlite') });
    t.after(() => s.app.close());
    const { SEATS } = await import('../shared/config.js');
    const ludoSeats = SEATS.filter((x) => x.game === 'ludo');
    const people = [];
    for (const name of ['Ann', 'Ben', 'Cy']) {
      const P = await connect(s, token(), name);
      P.welcome = await until(() => P.inbox.find((m) => m.t === 'welcome'));
      people.push(P);
    }
    // walk each one up to the table in small steps (the server refuses jumps)
    const walk = async (P, tx, tz) => {
      let { x, z } = P.welcome.self;
      while (Math.hypot(tx - x, tz - z) > 0.2) {
        const d = Math.hypot(tx - x, tz - z), k = Math.min(0.4, d) / d; x += (tx - x) * k; z += (tz - z) * k;
        P.ws.send(JSON.stringify({ t: 'state', x, z, ry: 0, a: 'walk' })); await new Promise((r) => setTimeout(r, 70));
      }
    };
    await Promise.all(people.map((P, i) => walk(P, ludoSeats[i].x - 0.4, ludoSeats[i].z - 0.4)));
    const ludo = (P) => [...P.inbox].reverse().find((m) => m.t === 'game' && m.g === 'ludo')?.s;
    for (let i = 0; i < 3; i++) {
      people[i].ws.send(JSON.stringify({ t: 'sit', seat: ludoSeats[i].id }));
      await until(() => people[0].inbox.find((m) => m.t === 'seat' && m.seat === ludoSeats[i].id));
    }
    await until(() => ludo(people[0])?.host === ludoSeats[2].side);
    people[1].ws.send(JSON.stringify({ t: 'game', g: 'ludo', a: 'start' }));   // not the last one: ignored
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(ludo(people[0]).status, 'lobby');
    people[2].ws.send(JSON.stringify({ t: 'game', g: 'ludo', a: 'start' }));   // the last one: starts
    const st = await until(() => ludo(people[0])?.status === 'play' && ludo(people[0]));
    assert.deepEqual(st.players, [0, 1, 2]);
    // Cy (the starter) gets up mid-game: drops out, the game goes on, and Ben (seated before Cy) becomes the starter
    people[2].ws.send(JSON.stringify({ t: 'stand' }));
    const left = await until(() => { const l = ludo(people[0]); return l && l.players.length === 2 && l; });
    assert.deepEqual(left.players, [0, 1]); assert.equal(left.host, 1);
  });

  test('a visitor who drops out vanishes for everyone; the roster lists who is really here', async (t) => {
    const s = await start({ SQLITE_PATH: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wr-')), 'db.sqlite') });
    t.after(() => s.app.close());
    const A = await connect(s, token(), 'Ann'); const wa = await until(() => A.inbox.find((m) => m.t === 'welcome'));
    const B = await connect(s, token(), 'Ben'); const wb = await until(() => B.inbox.find((m) => m.t === 'welcome'));
    B.ws.terminate(); // no goodbye
    await until(() => A.inbox.find((m) => m.t === 'away' && m.id === wb.id));
    await until(() => A.inbox.find((m) => m.t === 'leave' && m.id === wb.id), 20_000, 'leave after the grace period');
    const roster = await until(() => [...A.inbox].reverse().find((m) => m.t === 'roster'), 20_000, 'a roster');
    assert.deepEqual(roster.ids, [wa.id]);
  });

  test('pages from before auto-refresh are asked to refresh; current pages are not', async (t) => {
    const s = await start({ SQLITE_PATH: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wr-')), 'db.sqlite') });
    t.after(() => s.app.close());
    const old = await connect(s, token(), 'Old');
    await until(() => old.inbox.find((m) => m.t === 'welcome'));
    assert.ok(old.inbox.some((m) => m.t === 'notice' && /refresh/.test(m.text)));
    const ws = new WebSocket(`ws://127.0.0.1:${s.port}/ws`); const inbox = [];
    ws.on('message', (d) => inbox.push(JSON.parse(d)));
    await new Promise((r) => ws.on('open', r));
    ws.send(JSON.stringify({ t: 'hello', token: token(), name: 'New', look: {}, build: '20261119abcd' }));
    await until(() => inbox.find((m) => m.t === 'welcome'));
    assert.ok(!inbox.some((m) => m.t === 'notice'));
  });

  test('tv: a link plays for everyone; when it ends the usual picture comes back; the remote switches it', async (t) => {
    const s = await start({ SQLITE_PATH: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wr-')), 'db.sqlite') });
    t.after(() => s.app.close());
    const A = await connect(s, token(), 'Ann'); await until(() => A.inbox.find((m) => m.t === 'welcome'));
    const B = await connect(s, token(), 'Ben'); await until(() => B.inbox.find((m) => m.t === 'welcome'));
    A.ws.send(JSON.stringify({ t: 'tv', url: 'https://youtu.be/dQw4w9WgXcQ?t=42' }));
    const on = await until(() => B.inbox.find((m) => m.t === 'tv' && m.tv));
    assert.equal(on.tv.id, 'dQw4w9WgXcQ'); assert.equal(on.tv.start, 42);
    B.ws.send(JSON.stringify({ t: 'tv', ended: on.tv.startedAt - 1 }));      // a stale report: ignored
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(!A.inbox.some((m) => m.t === 'tv' && m.ended));
    B.ws.send(JSON.stringify({ t: 'tv', ended: on.tv.startedAt }));          // it really ended
    const back = await until(() => A.inbox.find((m) => m.t === 'tv' && m.ended));
    assert.equal(back.tv, null);
    B.ws.send(JSON.stringify({ t: 'tv', power: false }));                   // the remote
    const off = await until(() => A.inbox.find((m) => m.t === 'tv' && m.power));
    assert.equal(off.tvOff, true);
    A.ws.send(JSON.stringify({ t: 'tv', url: 'https://evil.example/watch?v=dQw4w9WgXcQ' }));
    await until(() => A.inbox.find((m) => m.t === 'notice' && /YouTube/.test(m.text)));
  });
});
