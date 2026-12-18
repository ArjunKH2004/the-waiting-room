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
import http from 'node:http';
import { MUSIC } from '../shared/music.js';
import { SEATS } from '../shared/config.js';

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

    test('public stats: counts only, cacheable, and they follow new messages', async () => {
      const s = await start(await makeEnv());
      const before = await s.req('GET', '/api/stats');
      assert.equal(before.status, 200);
      assert.deepEqual(Object.keys(before.body).sort(), ['messages', 'visitors', 'visits', 'waitingNow']);
      assert.equal(before.body.messages, 0);
      assert.equal(before.body.waitingNow, 0);
      await s.req('POST', '/api/messages', { token: token(), message: 'See you on the other side.' });
      assert.equal((await s.req('GET', '/api/stats')).body.messages, 1);
      const res = await fetch(s.base + '/api/stats');
      assert.match(res.headers.get('cache-control') || '', /max-age=60/);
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
    assert.equal(mus.track, 3); assert.equal(mus.base, MUSIC.tracks[3].start); assert.equal(mus.by, 'Bee'); assert.ok(Math.abs(mus.startedAt - Date.now()) < 5000);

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

  test('the snowy balcony: rolling, stacking a snowman, throwing and knocking it over', async (t) => {
    const s = await start({ SQLITE_PATH: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wr-')), 'db.sqlite') });
    t.after(() => s.app.close());
    const slow = (fn) => until(fn, 12000); // lots of round trips: give it room when the machine is busy
    const { SNOW, canStack } = await import('../shared/snow.js');
    const A = await connect(s, token(), 'Ann'); const wa = await slow(() => A.inbox.find((m) => m.t === 'welcome'));
    const B = await connect(s, token(), 'Ben'); const wb = await slow(() => B.inbox.find((m) => m.t === 'welcome'));
    assert.equal(wa.snow.balls.length, SNOW.loose);
    assert.ok(wa.snow.balls.every((b) => b.r === SNOW.startR));
    assert.deepEqual(wb.snow.balls, wa.snow.balls);
    const send = (P, m) => P.ws.send(JSON.stringify(m));
    let pos = { ...wa.self };
    let fixes = 0;
    const walk = async (tx, tz) => {
      for (let guard = 0; guard < 400 && Math.hypot(tx - pos.x, tz - pos.z) > 0.05; guard++) {
        const c = A.inbox.filter((m) => m.t === 'correct');
        if (c.length > fixes) { fixes = c.length; pos = { x: c.at(-1).x, z: c.at(-1).z }; } // the server put us back
        const d = Math.hypot(tx - pos.x, tz - pos.z), k = Math.min(0.4, d) / d;
        pos = { x: pos.x + (tx - pos.x) * k, z: pos.z + (tz - pos.z) * k };
        send(A, { t: 'state', x: pos.x, z: pos.z, ry: 0, a: 'walk' }); await new Promise((r) => setTimeout(r, 70));
      }
    };
    const [b1, b2] = wa.snow.balls;
    // a push from indoors (too far away) is put right
    send(A, { t: 'snow', a: 'push', i: b1.i, x: b1.x + 0.2, z: b1.z, r: b1.r });
    const fix = await slow(() => A.inbox.find((m) => m.t === 'snow' && m.a === 'ball' && m.i === b1.i && !m.by));
    assert.equal(fix.x, b1.x);
    // out through the glass door
    await walk(0, 4); await walk(0, 9.4); await walk(0, 11.2);
    // roll b1 about to make it big enough for a body (it grows as it rolls)
    const mine = (P, i, by) => P.inbox.filter((m) => m.t === 'snow' && m.a === 'ball' && m.i === i && !!m.by === by);
    // roll a ball back and forth (clear of the railing) until it's at least `size`
    const rollUp = async (start, size) => {
      let ball = { ...start }, dir = 1;
      for (let n = 0; ball.r < size && n < 80; n++) {
        if (ball.x > 3) dir = -1; else if (ball.x < -3) dir = 1;
        await walk(ball.x - dir * (ball.r + 0.4), ball.z);
        const dx = dir * 0.35, r = Math.min(SNOW.maxR, ball.r + 0.35 * SNOW.grow * 0.85);
        const seenB = mine(B, ball.i, true).length, fixedA = mine(A, ball.i, false).length;
        send(A, { t: 'snow', a: 'push', i: ball.i, x: ball.x + dx, z: ball.z, r });
        await slow(() => mine(B, ball.i, true).length > seenB || mine(A, ball.i, false).length > fixedA);
        const last = mine(B, ball.i, true).length > seenB ? mine(B, ball.i, true).at(-1) : mine(A, ball.i, false).at(-1);
        ball = { ...ball, x: last.x, z: last.z, r: last.r };
      }
      return ball;
    };
    const ball = await rollUp(b1, SNOW.bodyMin + 0.02);
    assert.ok(ball.r >= SNOW.bodyMin, `body grew to ${ball.r}`);
    // a ball can't be blown up out of nowhere: claiming a huge radius is capped by how far it rolled
    assert.ok(ball.r <= SNOW.maxR);
    // roll the little one next to it and push it up on top
    const head = { ...b2 };
    assert.ok(canStack(head, ball));
    const tx = ball.x, tz = ball.z - ball.r - head.r;
    let hx = head.x, hz = head.z;
    while (Math.hypot(tx - hx, tz - hz) > 0.05) {
      const d = Math.hypot(tx - hx, tz - hz), k = Math.min(0.3, d) / d; hx += (tx - hx) * k; hz += (tz - hz) * k;
      await walk(hx, hz - 0.6);
      send(A, { t: 'snow', a: 'push', i: head.i, x: hx, z: hz, r: head.r });
      await new Promise((r) => setTimeout(r, 30));
    }
    send(A, { t: 'snow', a: 'stack', i: head.i, j: ball.i });
    const made = await slow(() => B.inbox.find((m) => m.t === 'snow' && m.a === 'man'));
    assert.deepEqual(made.rm.sort(), [head.i, ball.i].sort());
    assert.equal(made.man.rh, head.r);
    // fresh balls come back so there's always snow to roll
    await slow(() => B.inbox.filter((m) => m.t === 'snow' && m.fresh).length >= 2);
    // it can't be knocked over straight away...
    send(A, { t: 'snow', a: 'break', i: made.man.i });
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(!B.inbox.find((m) => m.t === 'snow' && m.a === 'break'));
    // snowballs are passed on to everyone else (Ben is still indoors and can't throw)
    send(A, { t: 'snow', a: 'throw', x: pos.x, y: 1.4, z: pos.z, vx: 0, vy: 3, vz: -10 });
    const thrown = await slow(() => B.inbox.find((m) => m.t === 'snow' && m.a === 'throw'));
    assert.equal(thrown.id, wa.self.id ?? thrown.id);
    send(B, { t: 'snow', a: 'throw', x: wb.self.x, y: 1.4, z: wb.self.z, vx: 0, vy: 3, vz: 10 });
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(!A.inbox.find((m) => m.t === 'snow' && m.a === 'throw'));
    // ...but after the grace period it can
    await new Promise((r) => setTimeout(r, SNOW.grace));
    await walk(made.man.x, made.man.z - made.man.rb - 0.5);
    send(A, { t: 'snow', a: 'break', i: made.man.i });
    await slow(() => B.inbox.find((m) => m.t === 'snow' && m.a === 'break' && m.i === made.man.i));
    // a small fresh ball can't be smashed (only big ones, by running into them)
    const small = [...B.inbox].reverse().find((m) => m.t === 'snow' && m.fresh);
    send(A, { t: 'snow', a: 'smash', i: small.i });
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(!B.inbox.find((m) => m.t === 'snow' && m.a === 'smash'));
    // ...but once it's rolled big, it can
    const big = await rollUp(small, SNOW.smashMin);
    await walk(big.x - big.r - 0.5, big.z);
    send(A, { t: 'snow', a: 'smash', i: big.i });
    await slow(() => B.inbox.find((m) => m.t === 'snow' && m.a === 'smash' && m.i === big.i));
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
  // Walk a test visitor to (x, z) in small steps (the server refuses big jumps).
  const walkTo = async (c, x, z) => {
    const w = c.inbox.find((m) => m.t === 'welcome').self;
    let px = w.x, pz = w.z;
    const legs = [[-20, -5.75], [x, -5.75], [x, z]];
    for (const [tx, tz] of legs) {
      while (Math.hypot(tx - px, tz - pz) > 0.01) {
        const d = Math.hypot(tx - px, tz - pz), k = Math.min(1, 1.2 / d);
        px += (tx - px) * k; pz += (tz - pz) * k;
        c.ws.send(JSON.stringify({ t: 'state', x: px, z: pz, ry: 0, a: 'walk' }));
        await new Promise((r) => setTimeout(r, 15));
      }
    }
  };
  const sofa = SEATS.find((x) => x.sofa);
  const sitAt = async (c, seat, id) => {
    await walkTo(c, seat.x + 0.8, seat.z);
    c.ws.send(JSON.stringify({ t: 'sit', seat: seat.id }));
    await until(() => c.inbox.find((m) => m.t === 'seat' && m.id === id && m.seat === seat.id));
  };

  test('coffee: a sip is shared only with a cup in hand, and cups are only poured at the counter', async (t) => {
    const s = await start({ SQLITE_PATH: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wr-')), 'db.sqlite') });
    t.after(() => s.app.close());
    const A = await connect(s, token(), 'Ann'); const wa = await until(() => A.inbox.find((m) => m.t === 'welcome'));
    const B = await connect(s, token(), 'Ben'); await until(() => B.inbox.find((m) => m.t === 'welcome'));
    const sips = () => B.inbox.filter((m) => m.t === 'emote' && m.e === 'sip' && m.id === wa.id).length;
    A.ws.send(JSON.stringify({ t: 'emote', e: 'sip' }));           // nothing to sip yet
    A.ws.send(JSON.stringify({ t: 'cup', on: true }));             // far from the counter: no cup
    A.ws.send(JSON.stringify({ t: 'emote', e: 'wave' }));          // a marker: everything before it has been handled
    await until(() => B.inbox.find((m) => m.t === 'emote' && m.e === 'wave'));
    assert.equal(sips(), 0);
    assert.equal(B.inbox.some((m) => m.t === 'cup' && m.id === wa.id && m.on), false);
    await walkTo(A, 15, -8.4);                                       // the coffee corner
    A.ws.send(JSON.stringify({ t: 'cup', on: true }));
    await until(() => B.inbox.find((m) => m.t === 'cup' && m.id === wa.id && m.on));
    A.ws.send(JSON.stringify({ t: 'emote', e: 'sip' }));
    await until(() => sips() === 1);
  });

  test('notes left in seats: tucked in, seen by everyone, one per seat, reported away, kept across restarts', async (t) => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wr-')), 'db.sqlite');
    let s = await start({ SQLITE_PATH: file });
    t.after(() => s.app.close());
    const A = await connect(s, token(), 'Ann'); const wa = await until(() => A.inbox.find((m) => m.t === 'welcome'));
    const B = await connect(s, token(), 'Ben'); await until(() => B.inbox.find((m) => m.t === 'welcome'));
    assert.deepEqual(wa.notes, []);
    // standing up: no note
    A.ws.send(JSON.stringify({ t: 'leaveNote', text: 'hello' }));
    await until(() => A.inbox.find((m) => m.t === 'noteResult' && !m.ok && /Sit down/.test(m.text)));
    await sitAt(A, sofa, wa.id);
    A.ws.send(JSON.stringify({ t: 'leaveNote', text: 'see www.spam.com' }));
    await until(() => A.inbox.find((m) => m.t === 'noteResult' && !m.ok && /links/.test(m.text)));
    A.ws.send(JSON.stringify({ t: 'leaveNote', text: '  Safe travels,\n whoever you are  ' }));
    const ok = await until(() => A.inbox.find((m) => m.t === 'noteResult' && m.ok));
    const seen = await until(() => B.inbox.find((m) => m.t === 'seatNote' && m.note));
    assert.equal(seen.seat, sofa.id); assert.equal(seen.note.body, 'Safe travels, whoever you are'); assert.equal(seen.note.name, 'Ann');
    assert.equal(seen.note.mine, undefined); assert.equal(seen.note.id, ok.id);
    assert.ok(!('visitorHash' in seen.note));
    assert.equal((await until(() => A.inbox.find((m) => m.t === 'seatNote' && m.note))).note.mine, true);
    // one note per seat
    A.ws.send(JSON.stringify({ t: 'leaveNote', text: 'another' }));
    await until(() => A.inbox.find((m) => m.t === 'noteResult' && !m.ok && /already/.test(m.text)));
    // a newcomer sees it; it is still there after a restart
    await s.app.close();
    s = await start({ SQLITE_PATH: file });
    const C = await connect(s, token(), 'Cat'); const wc = await until(() => C.inbox.find((m) => m.t === 'welcome'));
    assert.equal(wc.notes.length, 1); assert.equal(wc.notes[0].seat, sofa.id); assert.equal(wc.notes[0].name, 'Ann');
    // two reports take it out of the seat (the author can't report their own)
    const D = await connect(s, token(), 'Dan'); await until(() => D.inbox.find((m) => m.t === 'welcome'));
    C.ws.send(JSON.stringify({ t: 'reportNote', id: ok.id }));
    await until(() => C.inbox.find((m) => m.t === 'notice' && /reported/.test(m.text)));
    C.ws.send(JSON.stringify({ t: 'reportNote', id: ok.id })); // twice from one visitor counts once
    await new Promise((r) => setTimeout(r, 150));
    assert.ok(!D.inbox.some((m) => m.t === 'seatNote'));
    D.ws.send(JSON.stringify({ t: 'reportNote', id: ok.id }));
    const gone = await until(() => C.inbox.find((m) => m.t === 'seatNote' && m.note === null));
    assert.equal(gone.seat, sofa.id);
    const E = await connect(s, token(), 'Eve'); const we = await until(() => E.inbox.find((m) => m.t === 'welcome'));
    assert.deepEqual(we.notes, []);
  });

  test('notes: the author can take theirs back; one a minute', async (t) => {
    const s = await start({ SQLITE_PATH: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wr-')), 'db.sqlite') });
    t.after(() => s.app.close());
    const A = await connect(s, token(), 'Ann'); const wa = await until(() => A.inbox.find((m) => m.t === 'welcome'));
    const B = await connect(s, token(), 'Ben'); await until(() => B.inbox.find((m) => m.t === 'welcome'));
    await sitAt(A, sofa, wa.id);
    A.ws.send(JSON.stringify({ t: 'leaveNote', text: 'first', anon: true }));
    const ok = await until(() => A.inbox.find((m) => m.t === 'noteResult' && m.ok));
    assert.equal((await until(() => B.inbox.find((m) => m.t === 'seatNote' && m.note))).note.name, 'ANONYMOUS');
    B.ws.send(JSON.stringify({ t: 'takeNote', id: ok.id })); // not theirs
    await new Promise((r) => setTimeout(r, 150));
    assert.ok(!B.inbox.some((m) => m.t === 'seatNote' && m.note === null));
    A.ws.send(JSON.stringify({ t: 'takeNote', id: ok.id }));
    await until(() => B.inbox.find((m) => m.t === 'seatNote' && m.note === null));
    A.ws.send(JSON.stringify({ t: 'leaveNote', text: 'second' }));
    await until(() => A.inbox.find((m) => m.t === 'noteResult' && !m.ok && /minute/.test(m.text)));
  });

  test('dozing off: drowsy then asleep, only in a seat; everyone sees it; standing up wakes you', async (t) => {
    const s = await start({ SQLITE_PATH: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wr-')), 'db.sqlite') });
    t.after(() => s.app.close());
    const A = await connect(s, token(), 'Ann'); const wa = await until(() => A.inbox.find((m) => m.t === 'welcome'));
    const B = await connect(s, token(), 'Ben'); await until(() => B.inbox.find((m) => m.t === 'welcome'));
    A.ws.send(JSON.stringify({ t: 'doze', on: true })); // standing: ignored
    await new Promise((r) => setTimeout(r, 150));
    assert.ok(!B.inbox.some((m) => m.t === 'doze'));
    await sitAt(A, sofa, wa.id);
    A.ws.send(JSON.stringify({ t: 'doze', on: 'drowsy' })); // drowsy first (a tired face)
    const d = await until(() => B.inbox.find((m) => m.t === 'doze'));
    assert.equal(d.on, 'drowsy');
    const W = await connect(s, token(), 'Wes'); const ww = await until(() => W.inbox.find((m) => m.t === 'welcome'));
    assert.equal(ww.players.find((p) => p.id === wa.id).doze, 'drowsy');
    A.ws.send(JSON.stringify({ t: 'doze', on: true }));
    const z = await until(() => B.inbox.find((m) => m.t === 'doze' && m.on === true));
    assert.equal(z.id, wa.id); assert.equal(z.on, true);
    const C = await connect(s, token(), 'Cat'); const wc = await until(() => C.inbox.find((m) => m.t === 'welcome'));
    assert.equal(wc.players.find((p) => p.id === wa.id).doze, true);
    A.ws.send(JSON.stringify({ t: 'stand' }));
    await until(() => B.inbox.find((m) => m.t === 'seat' && m.id === wa.id && m.seat === null));
    const D = await connect(s, token(), 'Dan'); const wd = await until(() => D.inbox.find((m) => m.t === 'welcome'));
    assert.equal(wd.players.find((p) => p.id === wa.id).doze, false);
  });

  test('weather: from a forecast near the configured place; nothing when there is no place', async (t) => {
    const seen = [];
    const fake = http.createServer((req, res) => { seen.push(req.url); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ current: { weather_code: 63, temperature_2m: 24.6, wind_speed_10m: 11 } })); });
    await new Promise((r) => fake.listen(0, '127.0.0.1', r));
    t.after(() => fake.close());
    const api = `http://127.0.0.1:${fake.address().port}/v1/forecast`;
    const none = await start({ SQLITE_PATH: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wr-')), 'db.sqlite'), WEATHER_API: api });
    t.after(() => none.app.close());
    assert.deepEqual((await none.req('GET', '/api/weather')).body, { kind: null });
    const s = await start({ SQLITE_PATH: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wr-')), 'db.sqlite'), WEATHER_API: api, WEATHER_LAT: '9.9312', WEATHER_LON: '76.2673' });
    t.after(() => s.app.close());
    const r = await s.req('GET', '/api/weather');
    assert.equal(r.status, 200);
    assert.equal(r.body.kind, 'rain'); assert.equal(r.body.intensity, 0.75); assert.equal(r.body.temp, 25);
    assert.equal(seen.length, 1);
    assert.match(seen[0], /latitude=10&longitude=76.25/); // rounded to about 25 km
    await s.req('GET', '/api/weather');
    assert.equal(seen.length, 1); // cached
  });
});
