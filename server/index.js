// The Waiting Room server for Node.js: static files, the HTTP API and the
// multiplayer WebSocket. The rules themselves live in ./core.js, which the
// Cloudflare Worker (worker/index.js) shares.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { WebSocketServer } from 'ws';
import { openDatabase } from './db.js';
import { createCore } from './core.js';
import { setBlocklist } from './messages.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Announcement audio cache on disk. */
function fileStore(dir) {
  return {
    async get(key) { try { return fs.readFileSync(path.join(dir, `${key}.mp3`)); } catch { return null; } },
    async put(key, buf) { fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, `${key}.mp3`); fs.writeFileSync(f + '.tmp', buf); fs.renameSync(f + '.tmp', f); },
    async any() { try { return fs.readdirSync(dir).some((f) => f.endsWith('.mp3')); } catch { return false; } },
  };
}

export async function createServer(opts = {}) {
  const env = { ...process.env, ...opts.env };
  const log = opts.log || console;
  if (env.BLOCKLIST_FILE) {
    try { setBlocklist(fs.readFileSync(env.BLOCKLIST_FILE, 'utf8').split('\n')); } catch (e) { log.warn?.(`Could not read BLOCKLIST_FILE: ${e.message}`); }
  }
  const db = opts.db || await openDatabase({ databaseUrl: env.DATABASE_URL, sqlitePath: env.SQLITE_PATH });
  const secret = env.HASH_SECRET || loadOrCreateSecret(path.join(path.dirname(env.SQLITE_PATH || path.join(ROOT, 'data/x')), '.hash-secret'), log);
  const core = createCore({ env, db, secret, log, announcerStore: fileStore(path.resolve(env.ANNOUNCEMENT_CACHE_DIR || 'data/announcements')) });
  const { config, world } = core;
  config.port = Number(env.PORT || 8787);
  config.host = env.HOST || '0.0.0.0';
  config.staticDir = env.STATIC_DIR || path.join(ROOT, 'client/dist');
  try { core.noteBuild(JSON.parse(fs.readFileSync(path.join(config.staticDir, 'version.json'), 'utf8')).build); } catch {} // no build yet (npm run dev)
  const sweeper = setInterval(core.sweepLimits, 60_000);

  const clientIp = (req) => (config.trustProxy && (req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for']?.split(',')[0].trim())) || req.socket.remoteAddress || '?';
  function readJson(req, max) {
    return new Promise((resolve, reject) => {
      let size = 0; const chunks = [];
      req.on('data', (c) => { size += c.length; if (size > max) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
      req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(Object.assign(new Error('bad json'), { status: 400 })); } });
      req.on('error', reject);
    });
  }
  const send = (res, out) => { res.writeHead(out.status, out.headers); res.end(out.body ?? undefined); };

  // ------------------------------------------------------------ static files
  const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
    '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json',
    '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.webm': 'video/webm', '.ogg': 'audio/ogg', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain' };
  const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws: wss:; media-src 'self' blob:; frame-src https://www.youtube-nocookie.com https://www.youtube.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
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
    if (url.pathname === '/healthz') return send(res, { status: 200, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ok: true, db: db.kind, ...world.counts() }) });
    if (url.pathname.startsWith('/api/')) {
      const out = await core.handleApi({ method: req.method, url, header: (n) => req.headers[n.toLowerCase()], json: (max) => readJson(req, max), ip: clientIp(req) });
      return send(res, { ...out, headers: { ...out.headers, ...core.corsHeaders(req.headers.origin) } });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    try { return serveStatic(req, res, url); } catch (err) { log.error?.(err); if (!res.headersSent) { res.writeHead(500); res.end(); } }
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
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    const conn = core.connection(ws);
    ws.on('message', (data) => conn.message(data.toString()));
    ws.on('close', () => conn.close());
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
      clearInterval(heartbeat); clearInterval(sweeper); core.stop();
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
