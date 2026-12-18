// The platform-neutral core of the server: configuration, the HTTP API and
// WebSocket connections. Both the Node server (server/index.js) and the
// Cloudflare Worker (worker/index.js) wrap this, so every rule lives in one place.
import crypto from 'node:crypto';
import { World } from './room.js';
import { RateLimiter } from './ratelimit.js';
import { validateSubmission, holdReason, makeFormatter, publicMessage, cleanText } from './messages.js';
import { LIMITS } from '../shared/config.js';
import { DEFAULT_CLOCK, announcementForSlot, currentAnnouncementSlot } from '../shared/timeline.js';
import { createAnnouncer } from './announcer.js';
import { weatherFromCode } from '../shared/weather.js';

/** env: plain object of settings (strings). db: storage. secret: HMAC secret for visitor tokens.
 *  announcerStore: cache for voiced announcements ({ get(key), put(key, bytes), any() }). */
export function createCore({ env, db, secret, log = console, announcerStore }) {
  const config = {
    timeZone: env.TIMEZONE || 'Asia/Kolkata',
    adminToken: env.ADMIN_TOKEN || '',
    premoderate: env.PREMODERATE === '1',
    reportThreshold: Number(env.REPORT_THRESHOLD || 3),
    trustProxy: env.TRUST_PROXY === '1',
    allowedOrigins: (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
    clock: {
      ...DEFAULT_CLOCK,
      ...(env.DAY_LENGTH_MINUTES ? { dayLengthMs: Number(env.DAY_LENGTH_MINUTES) * 60_000 } : {}),
      ...(env.DAY_PHASE_OFFSET ? { phaseOffset: Number(env.DAY_PHASE_OFFSET) } : {}),
    },
  };
  const fmt = makeFormatter(config.timeZone);
  const world = new World({ db, log, fmt });
  const announcer = createAnnouncer({ env, log, store: announcerStore });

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
  const sweepLimits = () => Object.values(limits).forEach((l) => l.sweep());

  // Weather outside the window, roughly where the visitor is. The location comes from the
  // platform (on Cloudflare, the visitor's connection; otherwise WEATHER_LAT/WEATHER_LON),
  // is rounded to about 25 km before it leaves the server, and is never stored or logged.
  const weatherCache = new Map(); // "lat,lon" -> { at, data }
  const WEATHER_TTL = 15 * 60_000;
  const weatherApi = env.WEATHER_API || 'https://api.open-meteo.com/v1/forecast';
  async function weatherAt(lat, lon) {
    const rl = Math.round(lat * 4) / 4, ro = Math.round(lon * 4) / 4, key = `${rl},${ro}`;
    const hit = weatherCache.get(key);
    if (hit && Date.now() - hit.at < WEATHER_TTL) return hit.data;
    const u = `${weatherApi}?latitude=${rl}&longitude=${ro}&current=weather_code,temperature_2m,is_day,wind_speed_10m`;
    const res = await fetch(u, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`weather ${res.status}`);
    const cur = (await res.json())?.current || {};
    const w = weatherFromCode(cur.weather_code);
    if (!w) throw new Error('weather: no code');
    const data = { ...w, temp: Number.isFinite(cur.temperature_2m) ? Math.round(cur.temperature_2m) : null, wind: Number.isFinite(cur.wind_speed_10m) ? Math.round(cur.wind_speed_10m) : null };
    if (weatherCache.size > 2000) weatherCache.clear();
    weatherCache.set(key, { at: Date.now(), data });
    return data;
  }
  const fallbackGeo = Number.isFinite(parseFloat(env.WEATHER_LAT)) && Number.isFinite(parseFloat(env.WEATHER_LON)) ? { lat: parseFloat(env.WEATHER_LAT), lon: parseFloat(env.WEATHER_LON) } : null;

  const J = (status, body, headers = {}) => ({
    status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
    body: JSON.stringify(body),
  });
  const isAdmin = (r) => {
    if (!config.adminToken) return false;
    const h = r.header('authorization') || '';
    const given = Buffer.from(h.startsWith('Bearer ') ? h.slice(7) : '');
    const want = Buffer.from(config.adminToken);
    return given.length === want.length && crypto.timingSafeEqual(given, want);
  };
  /** CORS headers for a request from another origin (client hosted elsewhere). */
  const corsHeaders = (origin) => (origin && config.allowedOrigins.includes(origin)
    ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' }
    : {});

  /**
   * r = { method, url: URL, header(name), json(maxBytes) -> Promise<object>, ip }
   * Returns { status, headers, body } with body a string, bytes or null.
   */
  async function handleApi(r) {
    const url = r.url;
    const p = url.pathname;
    const m = r.method;
    let mm;
    if (m === 'OPTIONS') return { status: 204, headers: {}, body: null };

    if (p === '/api/config' && m === 'GET') {
      const stats = await db.stats();
      return J(200, { voice: await announcer.available(), timeZone: config.timeZone, tz: fmt(new Date().toISOString()).tz, clock: config.clock, limits: LIMITS, serverTime: Date.now(), stats, counts: world.counts(), updates: await commitCount() });
    }
    // Announcement audio for a timeline slot (ElevenLabs, cached). Only the current
    // and next slot can be requested, which bounds generation to what is actually played.
    mm = p.match(/^\/api\/announcements\/(\d{1,12})\.mp3$/);
    if (mm && (m === 'GET' || m === 'HEAD')) {
      const slot = Number(mm[1]);
      const cur = currentAnnouncementSlot(Date.now(), config.clock);
      if (slot < cur - 1 || slot > cur + 1) return J(400, { error: 'Not a current announcement.' });
      const ann = announcementForSlot(slot, config.clock);
      if (!ann) return J(404, { error: 'No announcement in this slot.' });
      let audio = null;
      try { audio = await announcer.audioFor(ann.text); }
      catch (e) { log.warn?.(`announcement voice failed: ${e.message}`); return J(502, { error: 'Voice unavailable.' }); }
      if (!audio) return J(404, { error: 'Voice not configured.' });
      return { status: 200, headers: { 'Content-Type': 'audio/mpeg', 'Content-Length': String(audio.length), 'Cache-Control': 'public, max-age=600', 'X-Content-Type-Options': 'nosniff' }, body: m === 'HEAD' ? null : audio };
    }
    if (p === '/api/weather' && m === 'GET') {
      if (limits.reads.take(r.ip)) return J(429, { error: 'Too many requests.' });
      const g = r.geo && Number.isFinite(r.geo.lat) && Number.isFinite(r.geo.lon) ? r.geo : fallbackGeo;
      if (!g) return J(200, { kind: null });
      try { return J(200, { ...(await weatherAt(g.lat, g.lon)), source: r.geo ? 'local' : 'server' }, { 'Cache-Control': 'private, max-age=600' }); }
      catch (e) { log.warn?.(`weather unavailable: ${e.message}`); return J(200, { kind: null }); }
    }
    if (p === '/api/visits' && m === 'GET') return J(200, { visits: world.publicVisits() });
    // Public totals, for the maker's portfolio (kharjun.com) to show on the project card.
    // Counts only: no names or anything else about any visitor.
    if (p === '/api/stats' && m === 'GET') {
      if (limits.reads.take(r.ip)) return J(429, { error: 'Too many requests.' });
      let visits = world.visitStats;
      if (!visits) {
        try { visits = await db.visitStats?.(); if (visits) world.visitStats = visits; } catch (e) { log.warn?.(`visit stats unavailable: ${e.message}`); }
      }
      const messages = await db.stats();
      return J(200, {
        visitors: visits?.people ?? null, // different people (browsers) who have come in
        visits: visits?.visits ?? null, // times anyone came in
        messages: messages.total, // messages left on the board
        waitingNow: world.counts().total, // in the lounge right now
      }, { 'Cache-Control': 'public, max-age=60' });
    }
    if (p === '/api/time' && m === 'GET') return J(200, { serverTime: Date.now() });

    // -- messages
    if (p === '/api/messages' && m === 'GET') {
      if (limits.reads.take(r.ip)) return J(429, { error: 'Too many requests.' });
      const before = Number(url.searchParams.get('before')) || undefined;
      const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit')) || 20));
      const rows = await db.listMessages({ before, limit });
      return J(200, { messages: rows.map((r) => publicMessage(r, fmt)), stats: await db.stats() });
    }
    if (p === '/api/messages/board' && m === 'GET') {
      // Everything the three message boards need: rotation for the big board,
      // the 8 latest, and the 8 most helpful.
      const [rows, latest, helpful] = await Promise.all([db.boardMessages(30), db.latestVisible(8), db.mostHelpful(8)]);
      const pub = (list) => list.map((r) => publicMessage(r, fmt));
      return J(200, { messages: pub(rows), latest: pub(latest), helpful: pub(helpful) });
    }
    if (p === '/api/messages/helpful' && m === 'GET') {
      const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit')) || 25));
      return J(200, { messages: (await db.mostHelpful(limit)).map((r) => publicMessage(r, fmt)) });
    }
    if (p === '/api/messages/voted' && m === 'POST') {
      // Which of these messages has this visitor marked helpful? (Token stays out of URLs.)
      const body = await r.json(8_000);
      if (!validToken(body.token) || !Array.isArray(body.serials)) return J(400, { error: 'Invalid request.' });
      const serials = body.serials.map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 200);
      return J(200, { voted: await db.votedBy(visitorHash(body.token), serials) });
    }
    mm = p.match(/^\/api\/messages\/(\d{1,12})$/);
    if (mm && m === 'GET') {
      const row = await db.getMessage(Number(mm[1]));
      return row ? J(200, { message: publicMessage(row, fmt) }) : J(404, { error: 'No message with that number.' });
    }
    if (p === '/api/messages' && m === 'POST') {
      const body = await r.json(8_000);
      if (!validToken(body.token)) return J(400, { error: 'Invalid request.' });
      const v = validateSubmission(body);
      if (!v.ok) return J(400, { error: v.error });
      const vh = visitorHash(body.token);
      const ip = r.ip;
      const wait = limits.msgVisitor.take(vh) || limits.msgIp.take(ip) || limits.msgDay.take(vh);
      if (wait) return J(429, { error: `Please wait ${Math.ceil(wait / 60000)} minute(s) before leaving another message.` });
      const recent = await db.visitorActivity(vh, new Date(Date.now() - 24 * 3600_000).toISOString());
      if (recent.some((b) => b.toLowerCase() === v.body.toLowerCase())) return J(409, { error: 'You already left this message today.' });
      const reason = holdReason(v.body, v.name === 'ANONYMOUS' ? '' : v.name, { premoderate: config.premoderate });
      const row = await db.insertMessage({ name: v.name, body: v.body, status: reason ? 'pending' : 'visible', holdReason: reason, visitorHash: vh });
      const pub = publicMessage(row, fmt);
      // Held messages are broadcast too, as a numbered "awaiting review" entry without content.
      // fresh: the message has just become visible, so boards show it live.
      world.broadcastAll({ t: 'message', message: pub, fresh: pub.status === 'visible' });
      log.info?.(`message ${row.serial} recorded (${row.status}${reason ? ': ' + reason : ''})`);
      // The author sees their own words in the receipt even if held.
      return J(201, { message: { ...pub, name: row.name, body: row.body }, held: !!reason });
    }
    mm = p.match(/^\/api\/messages\/(\d{1,12})\/helpful$/);
    if (mm && m === 'POST') {
      const body = await r.json(2_000);
      if (!validToken(body.token)) return J(400, { error: 'Invalid request.' });
      const vh = visitorHash(body.token);
      if (limits.votes.take(vh) || limits.votesIp.take(r.ip)) return J(429, { error: 'Too many votes - try again in a little while.' });
      const row = await db.getMessage(Number(mm[1]));
      if (!row || row.status !== 'visible') return J(404, { error: 'No message with that number.' });
      if (row.visitorHash === vh) return J(403, { error: "You can't upvote your own message." });
      const on = body.on !== false;
      const count = await db.setHelpful(row.serial, vh, on);
      world.broadcastAll({ t: 'helpful', serial: row.serial, count });
      return J(200, { serial: row.serial, helpful: count, on });
    }
    mm = p.match(/^\/api\/messages\/(\d{1,12})\/report$/);
    if (mm && m === 'POST') {
      const body = await r.json(4_000);
      if (!validToken(body.token)) return J(400, { error: 'Invalid request.' });
      const vh = visitorHash(body.token);
      if (limits.reports.take(vh)) return J(429, { error: 'Too many reports. Please try later.' });
      const serial = Number(mm[1]);
      const row = await db.getMessage(serial);
      if (!row) return J(404, { error: 'No message with that number.' });
      const count = await db.addReport({ kind: 'message', target: serial, visitorHash: vh, reason: cleanText(body.reason, 300) });
      if (count != null && count >= config.reportThreshold && row.status === 'visible') {
        const updated = await db.setMessageStatus(serial, 'pending', `auto: ${count} reports`);
        world.broadcastAll({ t: 'message', message: publicMessage(updated, fmt) });
      }
      return J(200, { ok: true });
    }

    // -- moderation (requires ADMIN_TOKEN)
    if (p.startsWith('/api/admin/')) {
      if (!config.adminToken) return J(503, { error: 'Moderation is disabled: set ADMIN_TOKEN on the server.' });
      if (!isAdmin(r)) return J(401, { error: 'Unauthorised.' });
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
        return J(200, { messages: out });
      }
      mm = p.match(/^\/api\/admin\/messages\/(\d{1,12})$/);
      if (mm && m === 'POST') {
        const body = await r.json(4_000);
        if (!['visible', 'pending', 'hidden'].includes(body.status)) return J(400, { error: 'status must be visible, pending or hidden' });
        const row = await db.getMessage(Number(mm[1]));
        if (!row) return J(404, { error: 'Not found' });
        const updated = await db.setMessageStatus(row.serial, body.status, cleanText(body.note, 300) || 'moderator');
        world.broadcastAll({ t: 'message', message: publicMessage(updated, fmt), fresh: row.status !== 'visible' && updated.status === 'visible' });
        return J(200, { message: publicMessage(updated, fmt) });
      }
    }
    return J(404, { error: 'Not found' });
  }


  /** A new WebSocket. Returns handlers the platform adapter calls. */
  function connection(ws) {
    let player = null;
    const helloTimer = setTimeout(() => { if (!player) try { ws.close(4000, 'no hello'); } catch {} }, 10_000);
    return {
      async message(data) {
        let msg;
        try { msg = JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data)); } catch { return; }
        if (!msg || typeof msg.t !== 'string') return;
        try {
          if (!player) {
            if (msg.t !== 'hello' || !validToken(msg.token)) return ws.close(4000, 'bad hello');
            clearTimeout(helloTimer);
            player = world.attach(ws, { visitorHash: visitorHash(msg.token), name: cleanText(msg.name, LIMITS.nameMax), look: msg.look, build: typeof msg.build === 'string' ? msg.build.slice(0, 40) : null, at: msg.at });
            return;
          }
          if (player.ws !== ws) return;
          player.lastSeen = Date.now();
          await world.handle(player, msg);
        } catch (err) { log.error?.(err); }
      },
      close() { clearTimeout(helloTimer); if (player) world.detach(player, ws); },
    };
  }

  /**
   * How many times the site has been updated: the number of commits on the GitHub repo's main
   * branch (each "Upload files" is one). Asked of GitHub's API at most every 15 minutes, in the
   * background so /api/config never waits for it; the last answer is kept in the settings table
   * for when GitHub can't be reached. GITHUB_REPO (owner/name) picks the repo; a private repo
   * needs GITHUB_TOKEN (read-only).
   */
  const repo = env.GITHUB_REPO || 'ArjunKH2004/the-waiting-room';
  const commits = { n: null, at: 0, busy: false, error: null, wait: 15 * 60_000 };
  const storedCommits = Promise.resolve(db.getSetting?.('commits'))
    .then((v) => { if (commits.n === null && Number(v) > 0) commits.n = Number(v); }).catch(() => {});
  /** The count for /api/config. Just after a (cold) start it may not be known yet: wait for the
   *  stored number, then for GitHub, but never more than 3 s in all. */
  async function commitCount() {
    refreshCommits();
    if (commits.n !== null) return commits.n;
    const until = new Promise((r) => setTimeout(r, 3000));
    await Promise.race([storedCommits, until]);
    if (commits.n === null && commits.p) await Promise.race([commits.p, until]);
    return commits.n;
  }
  function refreshCommits() {
    if (commits.busy || Date.now() - commits.at < commits.wait || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return;
    commits.busy = true; commits.at = Date.now();
    const headers = { 'User-Agent': 'the-waiting-room', Accept: 'application/vnd.github+json' };
    if (env.GITHUB_TOKEN) headers.Authorization = `Bearer ${env.GITHUB_TOKEN}`;
    commits.p = fetch(`https://api.github.com/repos/${repo}/commits?sha=main&per_page=1`, { headers })
      .then(async (r) => {
        if (!r.ok) throw new Error(`GitHub ${r.status}${r.status === 403 || r.status === 429 ? ' (rate limit: set GITHUB_TOKEN)' : r.status === 404 ? ' (no such public repo: check GITHUB_REPO, or set GITHUB_TOKEN)' : ''}`);
        // one commit a page, so the last page's number is the count
        const last = (r.headers.get('link') || '').match(/[?&]page=(\d+)>; rel="last"/);
        const n = last ? Number(last[1]) : (await r.json()).length;
        if (n > 0) { commits.n = n; await db.setSetting?.('commits', String(n)); }
        commits.error = null; commits.wait = 15 * 60_000;
      })
      .catch((e) => { commits.error = e.message; commits.wait = 2 * 60_000; log.warn?.(`commit count: ${e.message}`); })
      .finally(() => { commits.busy = false; });
  }
  refreshCommits();

  return {
    config, world, db, fmt, corsHeaders, sweepLimits, connection,
    commitStatus: () => ({ commits: commits.n, commitsError: commits.error }),
    async handleApi(r) {
      try { return await handleApi(r); }
      catch (err) {
        if (err.status) return J(err.status, { error: err.status === 413 ? 'Too large.' : 'Bad request.' });
        log.error?.(err);
        return J(500, { error: 'Something went wrong.' });
      }
    },
    stop() { world.stop(); },
  };
}
