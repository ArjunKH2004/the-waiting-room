// The Waiting Room on Cloudflare.
//  - Static files (client/dist) are served by Workers Static Assets.
//  - /api/*, /ws and /healthz go to one Durable Object, which holds every lounge
//    (presence, seats, chat, music) and runs the same core as the Node server.
//  - Messages, votes, visits and voiced announcements are stored in D1.
import { DurableObject } from 'cloudflare:workers';
import { createCore } from '../server/core.js';
import { D1Store } from './d1store.js';

export class WaitingRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.env = env;
    this.ready = ctx.blockConcurrencyWhile(async () => {
      const db = new D1Store(env.DB);
      let secret = env.HASH_SECRET;
      if (!secret) {
        // No secret configured: generate one once and keep it in D1.
        secret = await db.getSetting('hash_secret');
        if (!secret) {
          const b = crypto.getRandomValues(new Uint8Array(32));
          secret = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
          await db.setSetting('hash_secret', secret);
        }
      }
      this.core = createCore({ env: { TRUST_PROXY: '1', ...env }, db, secret, log: console, announcerStore: db.announcementStore() });
      // this deploy's build id, from the static assets (counts the updates: see noteBuild)
      try {
        const v = await env.ASSETS.fetch(new Request('https://assets.local/version.json'));
        if (v.ok) await this.core.noteBuild((await v.json()).build);
      } catch (e) { console.warn('version.json:', e.message); }
    });
  }

  async fetch(request) {
    await this.ready;
    const url = new URL(request.url);
    if (url.pathname === '/ws') {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
      const { 0: client, 1: server } = new WebSocketPair();
      server.accept();
      const conn = this.core.connection(server);
      server.addEventListener('message', (e) => conn.message(e.data));
      server.addEventListener('close', () => conn.close());
      server.addEventListener('error', () => conn.close());
      return new Response(null, { status: 101, webSocket: client });
    }
    if (url.pathname === '/healthz') {
      return Response.json({ ok: true, db: 'd1', ...this.core.world.counts() });
    }
    const out = await this.core.handleApi({
      method: request.method,
      url,
      header: (n) => request.headers.get(n),
      json: async (max) => {
        const text = await request.text();
        if (text.length > max) throw Object.assign(new Error('too large'), { status: 413 });
        try { return JSON.parse(text || '{}'); } catch { throw Object.assign(new Error('bad json'), { status: 400 }); }
      },
      ip: request.headers.get('cf-connecting-ip') || '?',
      geo: parseGeo(request.headers.get('x-wr-geo')),
    });
    return new Response(out.body, { status: out.status, headers: { ...out.headers, ...this.core.corsHeaders(request.headers.get('Origin')) } });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/') || url.pathname === '/ws' || url.pathname === '/healthz') {
      // One Durable Object for the whole site: every lounge lives in it.
      const stub = env.WAITING_ROOM.get(env.WAITING_ROOM.idFromName('lounge'));
      // Only this Worker may say where a visitor is (for the weather): drop the header if a
      // browser sent it, and add the rough location Cloudflare gives for the connection.
      if (url.pathname === '/api/weather') {
        const headers = new Headers(request.headers);
        headers.delete('x-wr-geo');
        const lat = Number(request.cf?.latitude), lon = Number(request.cf?.longitude);
        if (Number.isFinite(lat) && Number.isFinite(lon)) headers.set('x-wr-geo', `${lat},${lon}`);
        return stub.fetch(new Request(request, { headers }));
      }
      return stub.fetch(request);
    }
    const res = await env.ASSETS.fetch(request);
    return withRange(request, res);
  },
};

/** "lat,lon" (set by the Worker above) -> { lat, lon } or null. */
function parseGeo(h) {
  const m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(h || '');
  if (!m) return null;
  const lat = Number(m[1]), lon = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

/** Serve byte ranges for media (needed to stream and loop video/audio, especially in
 *  Safari) if the asset layer returned the whole file. */
async function withRange(request, res) {
  const range = request.headers.get('Range');
  const m = range && /^bytes=(\d*)-(\d*)$/.exec(range);
  const type = res.headers.get('Content-Type') || '';
  if (res.status !== 200 || !/^(video|audio)\//.test(type)) return res;
  const headers = new Headers(res.headers);
  headers.set('Accept-Ranges', 'bytes');
  if (!m) return new Response(res.body, { status: 200, headers });
  const buf = await res.arrayBuffer();
  const size = buf.byteLength;
  let start = m[1] === '' ? size - Number(m[2]) : Number(m[1]);
  let end = m[1] !== '' && m[2] !== '' ? Number(m[2]) : size - 1;
  if (!(start >= 0 && start < size && end >= start)) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  end = Math.min(end, size - 1);
  headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  headers.set('Content-Length', String(end - start + 1));
  return new Response(buf.slice(start, end + 1), { status: 206, headers });
}
