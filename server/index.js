// The Waiting Room server: static files, message archive API,
// moderation endpoints and the multiplayer WebSocket.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { WebSocketServer } from 'ws';
import { openDatabase } from './db.js';
import { World } from './room.js';
import { RateLimiter } from './ratelimit.js';
import { validateSubmission, holdReason, makeFormatter, publicMessage, cleanText } from './messages.js';
import { LIMITS } from '../shared/config.js';
import { DEFAULT_CLOCK, announcementForSlot, currentAnnouncementSlot } from '../shared/timeline.js';
import { createAnnouncer } from './announcer.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function createServer(opts = {}) {
  const env = { ...process.env, ...opts.env };
  const config = {
    port: Number(env.PORT || 8787),
    host: env.HOST || '0.0.0.0',
    timeZone: env.TIMEZONE || 'Asia/Kolkata',
    adminToken: env.ADMIN_TOKEN || '',
    premoderate: env.PREMODERATE === '1',
    reportThreshold: Number(env.REPORT_THRESHOLD || 3),
    trustProxy: env.TRUST_PROXY === '1',
    allowedOrigins: (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
    staticDir: env.STATIC_DIR || path.join(ROOT, 'client/dist'),
    clock: {
      ...DEFAULT_CLOCK,
      ...(env.DAY_LENGTH_MINUTES ? { dayLengthMs: Number(env.DAY_LENGTH_MINUTES) * 60_000 } : {}),
      ...(env.DAY_PHASE_OFFSET ? { phaseOffset: Number(env.DAY_PHASE_OFFSET) } : {}),
    },
  };
  const log = opts.log || console;
  const db = opts.db || await openDatabase({ databaseUrl: env.DATABASE_URL, sqlitePath: env.SQLITE_PATH });
  const secret = env.HASH_SECRET || loadOrCreateSecret(path.join(path.dirname(env.SQLITE_PATH || path.join(ROOT, 'data/x')), '.hash-secret'), log);
  const fmt = makeFormatter(config.timeZone);
  const world = new World({ db, log, fmt });
  const announcer = createAnnouncer({ env, log });

  const visitorHash = (token) => crypto.createHmac('sha256', secret).update(String(token)).digest('hex').slice(0, 40);
  const validToken = (t) => typeof t === 'string' && /^[a-f0-9]{32,64}$/.test(t);

  const limits = {
    msgVisitor: new RateLimiter({ windowMs: 60_000, max: 1 }),
    msgIp: new RateLimiter({ windowMs: 10 * 60_000, max: 4 }),
    msgDay: new RateLimiter({ windowMs: 24 * 3600_000, max: 12 }),
    reports: new RateLimiter({ windowMs: 60 * 60_000, max: 20 }),
    votes: new RateLimiter({ windowMs: 10 * 60_000, max: 40 }),
    votesIp: new RateLimiter({ windowMs: 10 * 60_000, max: 120 }),
    reads: new RateLimiter({ windowMs: 10_000, max: 60 }),
  };
  const sweeper = setInterval(() => Object.values(limits).forEach((l) => l.sweep()), 60_000);

  // ------------------------------------------------------------ helpers
  const clientIp = (req) => (config.trustProxy && req.headers['x-forwarded-for']?.split(',')[0].trim()) || req.socket.remoteAddress || '?';

  function cors(req, res) {
    const origin = req.headers.origin;
    if (origin && config.allowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    }
  }
  function json(res, status, body, headers = {}) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
    res.end(JSON.stringify(body));
  }
  function readJson(req, max) {
    return new Promise((resolve, reject) => {
      let size = 0; const chunks = [];
      req.on('data', (c) => { size += c.length; if (size > max) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
      req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(Object.assign(new Error('bad json'), { status: 400 })); } });
      req.on('error', reject);
    });
  }
  const isAdmin = (req) => {
    if (!config.adminToken) return false;
    const h = req.headers.authorization || '';
    const given = Buffer.from(h.startsWith('Bearer ') ? h.slice(7) : '');
    const want = Buffer.from(config.adminToken);
    return given.length === want.length && crypto.timingSafeEqual(given, want);
  };

  // ------------------------------------------------------------ API routes
  async function api(req, res, url) {
    const p = url.pathname;
    const m = req.method;
    let mm;
    if (m === 'OPTIONS') { res.writeHead(204); return res.end(); }

    if (p === '/api/config' && m === 'GET') {
      const stats = await db.stats();
      return json(res, 200, { voice: announcer.hasKey || fs.existsSync(announcer.cacheDir), timeZone: config.timeZone, tz: fmt(new Date().toISOString()).tz, clock: config.clock, limits: LIMITS, serverTime: Date.now(), stats, counts: world.counts() });
    }
    // Announcement audio for a timeline slot (ElevenLabs, cached). Only the current
    // and next slot can be requested, which bounds generation to what is actually played.
    mm = p.match(/^\/api\/announcements\/(\d{1,12})\.mp3$/);
    if (mm && (m === 'GET' || m === 'HEAD')) {
      const slot = Number(mm[1]);
      const cur = currentAnnouncementSlot(Date.now(), config.clock);
      if (slot < cur - 1 || slot > cur + 1) return json(res, 400, { error: 'Not a current announcement.' });
      const ann = announcementForSlot(slot, config.clock);
      if (!ann) return json(res, 404, { error: 'No announcement in this slot.' });
      let audio = null;
      try { audio = await announcer.audioFor(ann.text); }
      catch (e) { log.warn?.(`announcement voice failed: ${e.message}`); return json(res, 502, { error: 'Voice unavailable.' }); }
      if (!audio) return json(res, 404, { error: 'Voice not configured.' });
      res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': audio.length, 'Cache-Control': 'public, max-age=600', 'X-Content-Type-Options': 'nosniff' });
      return res.end(m === 'HEAD' ? undefined : audio);
    }
    if (p === '/api/visits' && m === 'GET') return json(res, 200, { visits: world.publicVisits() });
    if (p === '/api/time' && m === 'GET') return json(res, 200, { serverTime: Date.now() });

    // -- messages
    if (p === '/api/messages' && m === 'GET') {
      if (limits.reads.take(clientIp(req))) return json(res, 429, { error: 'Too many requests.' });
      const before = Number(url.searchParams.get('before')) || undefined;
      const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit')) || 20));
      const rows = await db.listMessages({ before, limit });
      return json(res, 200, { messages: rows.map((r) => publicMessage(r, fmt)), stats: await db.stats() });
    }
    if (p === '/api/messages/board' && m === 'GET') {
      // Everything the three message boards need: rotation for the big board,
      // the 8 latest, and the 8 most helpful.
      const [rows, latest, helpful] = await Promise.all([db.boardMessages(30), db.latestVisible(8), db.mostHelpful(8)]);
      const pub = (list) => list.map((r) => publicMessage(r, fmt));
      return json(res, 200, { messages: pub(rows), latest: pub(latest), helpful: pub(helpful) });
    }
    if (p === '/api/messages/helpful' && m === 'GET') {
      const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit')) || 25));
      return json(res, 200, { messages: (await db.mostHelpful(limit)).map((r) => publicMessage(r, fmt)) });
    }
    if (p === '/api/messages/voted' && m === 'POST') {
      // Which of these messages has this visitor marked helpful? (Token stays out of URLs.)
      const body = await readJson(req, 8_000);
      if (!validToken(body.token) || !Array.isArray(body.serials)) return json(res, 400, { error: 'Invalid request.' });
      const serials = body.serials.map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 200);
      return json(res, 200, { voted: await db.votedBy(visitorHash(body.token), serials) });
    }
    mm = p.match(/^\/api\/messages\/(\d{1,12})$/);
    if (mm && m === 'GET') {
      const row = await db.getMessage(Number(mm[1]));
      return row ? json(res, 200, { message: publicMessage(row, fmt) }) : json(res, 404, { error: 'No message with that number.' });
    }
    if (p === '/api/messages' && m === 'POST') {
      const body = await readJson(req, 8_000);
      if (!validToken(body.token)) return json(res, 400, { error: 'Invalid request.' });
      const v = validateSubmission(body);
      if (!v.ok) return json(res, 400, { error: v.error });
      const vh = visitorHash(body.token);
      const ip = clientIp(req);
      const wait = limits.msgVisitor.take(vh) || limits.msgIp.take(ip) || limits.msgDay.take(vh);
      if (wait) return json(res, 429, { error: `Please wait ${Math.ceil(wait / 60000)} minute(s) before leaving another message.` });
      const recent = await db.visitorActivity(vh, new Date(Date.now() - 24 * 3600_000).toISOString());
      if (recent.some((b) => b.toLowerCase() === v.body.toLowerCase())) return json(res, 409, { error: 'You already left this message today.' });
      const reason = holdReason(v.body, v.name === 'ANONYMOUS' ? '' : v.name, { premoderate: config.premoderate });
      const row = await db.insertMessage({ name: v.name, body: v.body, status: reason ? 'pending' : 'visible', holdReason: reason, visitorHash: vh });
      const pub = publicMessage(row, fmt);
      // Held messages are broadcast too, as a numbered "awaiting review" entry without content.
      // fresh: the message has just become visible, so boards show it live.
      world.broadcastAll({ t: 'message', message: pub, fresh: pub.status === 'visible' });
      log.info?.(`message ${row.serial} recorded (${row.status}${reason ? ': ' + reason : ''})`);
      // The author sees their own words in the receipt even if held.
      return json(res, 201, { message: { ...pub, name: row.name, body: row.body }, held: !!reason });
    }
    mm = p.match(/^\/api\/messages\/(\d{1,12})\/helpful$/);
    if (mm && m === 'POST') {
      const body = await readJson(req, 2_000);
      if (!validToken(body.token)) return json(res, 400, { error: 'Invalid request.' });
      const vh = visitorHash(body.token);
      if (limits.votes.take(vh) || limits.votesIp.take(clientIp(req))) return json(res, 429, { error: 'Too many votes - try again in a little while.' });
      const row = await db.getMessage(Number(mm[1]));
      if (!row || row.status !== 'visible') return json(res, 404, { error: 'No message with that number.' });
      if (row.visitorHash === vh) return json(res, 403, { error: "You can't mark your own message as helpful." });
      const on = body.on !== false;
      const count = await db.setHelpful(row.serial, vh, on);
      world.broadcastAll({ t: 'helpful', serial: row.serial, count });
      return json(res, 200, { serial: row.serial, helpful: count, on });
    }
    mm = p.match(/^\/api\/messages\/(\d{1,12})\/report$/);
    if (mm && m === 'POST') {
      const body = await readJson(req, 4_000);
      if (!validToken(body.token)) return json(res, 400, { error: 'Invalid request.' });
      const vh = visitorHash(body.token);
      if (limits.reports.take(vh)) return json(res, 429, { error: 'Too many reports. Please try later.' });
      const serial = Number(mm[1]);
      const row = await db.getMessage(serial);
      if (!row) return json(res, 404, { error: 'No message with that number.' });
      const count = await db.addReport({ kind: 'message', target: serial, visitorHash: vh, reason: cleanText(body.reason, 300) });
      if (count != null && count >= config.reportThreshold && row.status === 'visible') {
        const updated = await db.setMessageStatus(serial, 'pending', `auto: ${count} reports`);
        world.broadcastAll({ t: 'message', message: publicMessage(updated, fmt) });
      }
      return json(res, 200, { ok: true });
    }

    // -- moderation (requires ADMIN_TOKEN)
    if (p.startsWith('/api/admin/')) {
      if (!config.adminToken) return json(res, 503, { error: 'Moderation is disabled: set ADMIN_TOKEN on the server.' });
      if (!isAdmin(req)) return json(res, 401, { error: 'Unauthorised.' });
      if (p === '/api/admin/messages' && m === 'GET') {
        const filter = url.searchParams.get('filter') || 'pending';
        const before = Number(url.searchParams.get('before')) || undefined;
        let rows;
        if (filter === 'all') rows = await db.listMessages({ before, limit: 100 });
        else if (filter === 'reported') rows = await db.moderationQueue({ reported: true });
        else rows = await db.moderationQueue({ status: filter });
        const out = [];
        for (const r of rows) {
          const { visitorHash: _vh, ...rest } = r;
          out.push({ ...rest, ...fmt(r.createdAt), reports: r.reportCount ? await db.reportsFor('message', r.serial) : [] });
        }
        return json(res, 200, { messages: out });
      }
      mm = p.match(/^\/api\/admin\/messages\/(\d{1,12})$/);
      if (mm && m === 'POST') {
        const body = await readJson(req, 4_000);
        if (!['visible', 'pending', 'hidden'].includes(body.status)) return json(res, 400, { error: 'status must be visible, pending or hidden' });
        const row = await db.getMessage(Number(mm[1]));
        if (!row) return json(res, 404, { error: 'Not found' });
        const updated = await db.setMessageStatus(row.serial, body.status, cleanText(body.note, 300) || 'moderator');
        world.broadcastAll({ t: 'message', message: publicMessage(updated, fmt), fresh: row.status !== 'visible' && updated.status === 'visible' });
        return json(res, 200, { message: publicMessage(updated, fmt) });
      }
    }
    return json(res, 404, { error: 'Not found' });
  }

  // ------------------------------------------------------------ static files
  const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
    '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json',
    '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.webm': 'video/webm', '.ogg': 'audio/ogg', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain' };
  const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws: wss:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
  const gzCache = new Map();
  function serveStatic(req, res, url) {
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/admin') rel = '/admin.html';
    let file = path.normalize(path.join(config.staticDir, rel));
    if (!file.startsWith(config.staticDir)) { res.writeHead(403); return res.end(); }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      // Missing files with an extension are real 404s; anything else is the app.
      if (path.extname(rel)) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
      file = path.join(config.staticDir, 'index.html');
    }
    if (!fs.existsSync(file)) {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('The Waiting Room server is running. Build the client with `npm run build`, or use `npm run dev`.');
    }
    const ext = path.extname(file);
    // Compress text and model files once and keep them in memory (the character kit is ~6.5 MB raw, ~2 MB gzipped).
    const gzipOk = /\bgzip\b/.test(req.headers['accept-encoding'] || '') && ['.html', '.js', '.css', '.json', '.svg', '.glb', '.txt'].includes(ext);
    if (gzipOk) {
      const st = fs.statSync(file);
      let entry = gzCache.get(file);
      if (!entry || entry.mtime !== st.mtimeMs) { entry = { mtime: st.mtimeMs, body: zlib.gzipSync(fs.readFileSync(file), { level: 9 }) }; gzCache.set(file, entry); }
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream', 'Content-Encoding': 'gzip', 'Vary': 'Accept-Encoding',
        'Cache-Control': file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
        'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
        ...(ext === '.html' ? { 'Content-Security-Policy': CSP } : {}),
      });
      return res.end(req.method === 'HEAD' ? undefined : entry.body);
    }
    const range = req.headers.range && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if (['.mp4', '.webm', '.ogg', '.mp3'].includes(ext)) {
      // Video/audio need byte ranges for streaming and looping (Safari requires them).
      const size = fs.statSync(file).size;
      const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' };
      if (range) {
        let start = range[1] === '' ? size - Number(range[2]) : Number(range[1]);
        let end = range[1] !== '' && range[2] !== '' ? Number(range[2]) : size - 1;
        if (start < 0 || start >= size || end < start) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
        end = Math.min(end, size - 1);
        res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
        if (req.method === 'HEAD') return res.end();
        return fs.createReadStream(file, { start, end }).pipe(res);
      }
      res.writeHead(200, { ...headers, 'Content-Length': size });
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(file).pipe(res);
    }
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      ...(ext === '.html' ? { 'Content-Security-Policy': CSP } : {}),
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  }

  // ------------------------------------------------------------ http server
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://local');
    try {
      if (url.pathname === '/healthz') return json(res, 200, { ok: true, db: db.kind, ...world.counts() });
      if (url.pathname.startsWith('/api/')) { cors(req, res); return await api(req, res, url); }
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
      return serveStatic(req, res, url);
    } catch (err) {
      if (err.status) return json(res, err.status, { error: err.status === 413 ? 'Too large.' : 'Bad request.' });
      log.error?.(err);
      if (!res.headersSent) json(res, 500, { error: 'Something went wrong.' });
    }
  });

  // ------------------------------------------------------------ websocket
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://local');
    if (url.pathname !== '/ws') return socket.destroy();
    const origin = req.headers.origin;
    if (origin && config.allowedOrigins.length && !config.allowedOrigins.includes(origin) && new URL(origin).host !== req.headers.host) return socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });
  wss.on('connection', (ws) => {
    let player = null;
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    const helloTimer = setTimeout(() => { if (!player) ws.close(4000, 'no hello'); }, 10_000);
    ws.on('message', async (data) => {
      let msg;
      try { msg = JSON.parse(data.toString()); } catch { return; }
      if (!msg || typeof msg.t !== 'string') return;
      try {
        if (!player) {
          if (msg.t !== 'hello' || !validToken(msg.token)) return ws.close(4000, 'bad hello');
          clearTimeout(helloTimer);
          player = world.attach(ws, { visitorHash: visitorHash(msg.token), name: cleanText(msg.name, LIMITS.nameMax), look: msg.look });
          return;
        }
        if (player.ws !== ws) return;
        await world.handle(player, msg);
      } catch (err) { log.error?.(err); }
    });
    ws.on('close', () => { clearTimeout(helloTimer); if (player) world.detach(player, ws); });
    ws.on('error', () => {});
  });
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false; ws.ping();
    }
  }, 20_000);

  return {
    server, world, db, config,
    listen: () => new Promise((resolve) => server.listen(config.port, config.host, () => resolve(server.address()))),
    async close() {
      clearInterval(heartbeat); clearInterval(sweeper); world.stop();
      for (const ws of wss.clients) ws.terminate();
      await new Promise((r) => server.close(r));
      await db.close();
    },
  };
}

function loadOrCreateSecret(file, log) {
  try { return fs.readFileSync(file, 'utf8').trim(); } catch {}
  const s = crypto.randomBytes(32).toString('hex');
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, s, { mode: 0o600 }); }
  catch { log.warn?.('Could not persist HASH_SECRET; rate-limit identities will reset on restart. Set HASH_SECRET.'); }
  return s;
}

// Run directly: `node server/index.js`
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const app = await createServer();
  const addr = await app.listen();
  console.log(`The Waiting Room is open on http://localhost:${addr.port}  (storage: ${app.db.kind}, timezone: ${app.config.timeZone}, moderation: ${app.config.adminToken ? 'on' : 'off - set ADMIN_TOKEN'}, announcer voice: ${process.env.ELEVENLABS_API_KEY ? 'ElevenLabs' : 'browser speech (set ELEVENLABS_API_KEY)'})`);
  const shutdown = async () => { await app.close(); process.exit(0); };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
