// Multiplayer lounges. Each lounge is an instance holding up to
// LIMITS.roomCapacity real visitors. When one is full, another opens.
// All lounges share the same clock, so the day-night cycle, aircraft and
// boards are identical everywhere.

import { LIMITS, ROOM, SEATS, POINTS, EMOTES, PIANO } from '../shared/config.js';
import { cleanText, holdReason } from './messages.js';
import { RateLimiter } from './ratelimit.js';
import { validateLook } from '../shared/avatar.js';
import { MUSIC, musicPosition } from '../shared/music.js';

const GRACE_MS = 12_000;          // keep a dropped visitor in place this long
const TICK_MS = 100;              // state broadcast rate
const MAX_SPEED = 6;              // m/s allowed (client walks at ~2.4)
const ANIMS = new Set(['idle', 'walk', 'sit']);

let nextId = 1;

class Lounge {
  constructor(id) { this.id = id; this.players = new Map(); this.seats = new Map(); this.music = null; }
  get size() { return this.players.size; }
  send(msg, exceptId) {
    const data = JSON.stringify(msg);
    for (const p of this.players.values()) if (p.id !== exceptId && p.ws && p.ws.readyState === 1) p.ws.send(data);
  }
}

export class World {
  constructor({ db, log = console, fmt = null }) {
    this.db = db;
    this.log = log;
    this.fmt = fmt;
    this.visitsCache = [];
    // Visits still open from a previous run ended when that server stopped.
    db.closeOpenVisits?.().then(() => this.refreshVisits()).catch((e) => log.error?.(e));
    this.lounges = [new Lounge(1)];
    this.byVisitor = new Map();   // visitorHash -> player
    this.chatLimiter = new RateLimiter({ windowMs: 10_000, max: 5 });
    this.emoteLimiter = new RateLimiter({ windowMs: 3_000, max: 6 });
    this.musicLimiter = new RateLimiter({ windowMs: 10_000, max: 1 });
    this.typingLimiter = new RateLimiter({ windowMs: 2_000, max: 24 });
    this.noteLimiter = new RateLimiter({ windowMs: 2_000, max: 90 }); // key down + key up, fast playing
    this.timer = null; this.sweeper = null;
  }

  // Timers run only while someone is connected, so an empty lounge costs nothing
  // (a Cloudflare Durable Object can go to sleep).
  startTimers() {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.sweeper = setInterval(() => {
      this.chatLimiter.sweep(); this.emoteLimiter.sweep(); this.musicLimiter.sweep(); this.typingLimiter.sweep(); this.noteLimiter.sweep();
      // Drop connections that have gone silent (clients ping every 15 s).
      const now = Date.now();
      for (const l of this.lounges) for (const p of l.players.values()) {
        if (p.connected && p.ws && now - (p.lastSeen || now) > 60_000) { try { p.ws.close(4002, 'timeout'); } catch {} this.detach(p, p.ws); }
      }
    }, 20_000);
  }
  stopTimersIfIdle() {
    if (this.counts().total > 0 || [...this.byVisitor.values()].some((p) => p.graceTimer)) return;
    clearInterval(this.timer); clearInterval(this.sweeper); this.timer = this.sweeper = null;
  }
  stop() { clearInterval(this.timer); clearInterval(this.sweeper); this.timer = this.sweeper = null; }

  counts() {
    let total = 0;
    for (const l of this.lounges) total += l.size;
    return { total, lounges: this.lounges.map((l) => ({ id: l.id, visitors: l.size })) };
  }

  broadcastAll(msg) { for (const l of this.lounges) l.send(msg); }

  publicPlayer(p) {
    return { id: p.id, name: p.name, since: p.since, look: p.look, x: p.x, z: p.z, ry: p.ry, a: p.anim, seat: p.seat, cup: p.cup, away: !p.connected };
  }

  // -------------------------------------------------- connection lifecycle
  attach(ws, { visitorHash, name, look }) {
    this.startTimers();
    let p = this.byVisitor.get(visitorHash);
    if (p) {
      // Reconnection (or the same visitor in a second tab): take over.
      if (p.graceTimer) { clearTimeout(p.graceTimer); p.graceTimer = null; }
      if (p.ws && p.ws !== ws && p.ws.readyState <= 1) {
        try { p.ws.send(JSON.stringify({ t: 'replaced' })); p.ws.close(4001, 'replaced'); } catch {}
      }
      p.ws = ws;
      p.connected = true;
      p.lastSeen = Date.now();
      if (name) p.name = name;
      if (look !== undefined) p.look = validateLook(look);
      p.lounge.send({ t: 'join', player: this.publicPlayer(p) }, p.id);
    } else {
      let lounge = this.lounges.find((l) => l.size < LIMITS.roomCapacity);
      if (!lounge) {
        lounge = new Lounge(Math.max(...this.lounges.map((l) => l.id)) + 1);
        this.lounges.push(lounge);
      }
      p = {
        id: `v${(nextId++).toString(36)}`, visitorHash, ws, lounge, name: name || 'Visitor', look: validateLook(look),
        x: ROOM.spawn.x + (Math.random() - 0.5) * 2, z: ROOM.spawn.z + (Math.random() - 0.5) * 3, ry: Math.PI / 2,
        anim: 'idle', seat: null, cup: false, connected: true, dirty: true, lastMoveAt: Date.now(), since: Date.now(), lastSeen: Date.now(),
      };
      lounge.players.set(p.id, p);
      this.recordArrival(p);
      this.byVisitor.set(visitorHash, p);
      lounge.send({ t: 'join', player: this.publicPlayer(p) }, p.id);
    }
    const lounge = p.lounge;
    ws.send(JSON.stringify({
      t: 'welcome', id: p.id, lounge: lounge.id, capacity: LIMITS.roomCapacity, serverTime: Date.now(),
      self: this.publicPlayer(p),
      players: [...lounge.players.values()].filter((o) => o.id !== p.id).map((o) => this.publicPlayer(o)),
      counts: this.counts(),
      visits: this.publicVisits(),
      music: lounge.music,
    }));
    this.broadcastCounts();
    return p;
  }

  detach(p, ws, { immediate = false } = {}) {
    if (p.ws !== ws) return; // an older socket that was replaced
    p.connected = false;
    p.ws = null;
    if (immediate) return this.remove(p);
    p.lounge.send({ t: 'away', id: p.id, away: true });
    p.graceTimer = setTimeout(() => this.remove(p), GRACE_MS);
  }

  remove(p) {
    if (p.graceTimer) clearTimeout(p.graceTimer);
    if (p.visitId) this.db.endVisit(p.visitId).then(() => this.refreshVisits()).catch((e) => this.log.error?.(e));
    const lounge = p.lounge;
    if (p.seat != null) lounge.seats.delete(p.seat);
    lounge.players.delete(p.id);
    if (this.byVisitor.get(p.visitorHash) === p) this.byVisitor.delete(p.visitorHash);
    lounge.send({ t: 'leave', id: p.id });
    if (lounge.size === 0 && this.lounges.length > 1) this.lounges = this.lounges.filter((l) => l !== lounge);
    this.broadcastCounts();
    this.stopTimersIfIdle();
  }

  // ---------------------------------------------- visiting history
  async recordArrival(p) {
    try { p.visitId = await this.db.startVisit(p.name || 'Visitor', p.visitorHash); await this.refreshVisits(); }
    catch (e) { this.log.error?.(e); }
  }
  publicVisits() {
    const f = this.fmt || ((iso) => ({ time: iso.slice(11, 16), date: iso.slice(0, 10) }));
    return this.visitsCache.map((v) => {
      const a = f(v.arrivedAt), l = v.leftAt ? f(v.leftAt) : null;
      return { id: v.id, name: v.name, arrived: a.time, arrivedDate: a.date, left: l ? l.time : null };
    });
  }
  async refreshVisits() {
    this.visitsCache = await this.db.recentVisits(12);
    this.broadcastAll({ t: 'visits', visits: this.publicVisits() });
  }

  broadcastCounts() {
    const c = this.counts();
    for (const l of this.lounges) l.send({ t: 'count', lounge: l.size, total: c.total });
  }

  // -------------------------------------------------- messages from a visitor
  handle(p, msg) {
    switch (msg.t) {
      case 'state': return this.onState(p, msg);
      case 'sit': return this.onSit(p, msg);
      case 'stand': return this.onStand(p);
      case 'emote': return this.onEmote(p, msg);
      case 'chat': return this.onChat(p, msg);
      case 'typing': return this.onTyping(p, msg);
      case 'note': return this.onNote(p, msg);
      case 'cup': return this.onCup(p, msg);
      case 'profile': return this.onProfile(p, msg);
      case 'music': return this.onMusic(p, msg);
      case 'ping': return p.ws?.send(JSON.stringify({ t: 'pong', c: msg.c, s: Date.now() }));
      case 'leave': return this.detach(p, p.ws, { immediate: true });
      default: return undefined;
    }
  }

  onState(p, { x, z, ry, a }) {
    if (![x, z, ry].every(Number.isFinite)) return;
    if (p.seat != null) return; // seated visitors don't move
    const now = Date.now();
    const dt = Math.min(2, (now - p.lastMoveAt) / 1000);
    const nx = Math.min(ROOM.maxX, Math.max(ROOM.minX, x));
    const nz = Math.min(ROOM.maxZ, Math.max(ROOM.minZ, z));
    const dist = Math.hypot(nx - p.x, nz - p.z);
    if (dist > MAX_SPEED * dt + 1.5) {
      // Too far, too fast: tell the client where the server thinks it is.
      p.ws?.send(JSON.stringify({ t: 'correct', x: p.x, z: p.z }));
      p.lastMoveAt = now;
      return;
    }
    p.x = nx; p.z = nz; p.ry = ry % (Math.PI * 2);
    p.anim = ANIMS.has(a) && a !== 'sit' ? a : 'idle';
    p.lastMoveAt = now;
    p.dirty = true;
  }

  onSit(p, { seat }) {
    const s = SEATS[seat];
    if (!s) return;
    const holder = p.lounge.seats.get(s.id);
    if (holder && holder !== p.id) return p.ws?.send(JSON.stringify({ t: 'seat-taken', seat: s.id }));
    if (Math.hypot(s.x - p.x, s.z - p.z) > 3) return;
    if (p.seat != null) p.lounge.seats.delete(p.seat);
    p.lounge.seats.set(s.id, p.id);
    p.seat = s.id; p.x = s.x; p.z = s.z; p.ry = s.yaw; p.anim = 'sit';
    p.lounge.send({ t: 'seat', id: p.id, seat: s.id });
  }

  onStand(p) {
    if (p.seat == null) return;
    const s = SEATS[p.seat];
    p.lounge.seats.delete(p.seat);
    p.seat = null; p.anim = 'idle';
    // Step out in front of the seat (or to its own way out, like the piano bench).
    const out = s.out || { x: s.x + Math.sin(s.yaw) * 0.8, z: s.z + Math.cos(s.yaw) * 0.8 };
    p.x = Math.min(ROOM.maxX, Math.max(ROOM.minX, out.x));
    p.z = Math.min(ROOM.maxZ, Math.max(ROOM.minZ, out.z));
    p.lastMoveAt = Date.now();
    p.lounge.send({ t: 'seat', id: p.id, seat: null, x: p.x, z: p.z });
  }

  onEmote(p, { e }) {
    if (!EMOTES.includes(e)) return;
    if (this.emoteLimiter.take(p.visitorHash)) return;
    p.lounge.send({ t: 'emote', id: p.id, e });
  }

  onChat(p, { text }) {
    let clean = cleanText(text, LIMITS.chatMax);
    if (!clean) return;
    if (this.chatLimiter.take(p.visitorHash)) return p.ws?.send(JSON.stringify({ t: 'notice', text: 'Slow down a little - try again in a moment.' }));
    // Chat is not stored. Lines that trip the language filter are masked.
    if (holdReason(clean, '') === 'language') clean = clean.replace(/\S/g, (c, i) => (i % 3 === 0 ? c : '•'));
    p.lounge.send({ t: 'chat', id: p.id, text: clean, at: Date.now() });
  }

  /** Live speech bubble: what a visitor types appears above their head as they type.
   *  done = finished typing (the bubble lingers, then fades). Empty text clears it.
   *  Not stored and not part of the chat log. */
  onTyping(p, { text, done }) {
    let clean = cleanText(typeof text === 'string' ? text : '', LIMITS.bubbleMax);
    if (this.typingLimiter.take(p.visitorHash)) return; // a later update or the final chat line follows
    if (clean && holdReason(clean, '') === 'language') clean = clean.replace(/\S/g, (c, i) => (i % 3 === 0 ? c : '•'));
    p.lounge.send({ t: 'typing', id: p.id, text: clean, done: !!done }, p.id);
  }

  /** Piano: whoever sits at the piano bench plays notes everyone nearby hears.
   *  n = MIDI note (PIANO.low..high), on = key down (true) / up (false). Not stored. */
  onNote(p, { n, on }) {
    if (p.seat == null || !SEATS[p.seat]?.piano) return;
    if (!Number.isInteger(n) || n < PIANO.low || n > PIANO.high) return;
    if (this.noteLimiter.take(p.visitorHash)) return;
    p.lounge.send({ t: 'note', id: p.id, n, on: on ? 1 : 0 }, p.id);
  }

  /** A visitor asks LeanBean for a song: everyone in the lounge switches to it. */
  onMusic(p, { track, action }) {
    const L = p.lounge, now = Date.now();
    const valid = (Number.isInteger(track) && MUSIC.tracks[track]) || action === 'pause' || action === 'resume';
    if (!valid) return;
    if (this.musicLimiter.take(p.visitorHash)) return p.ws?.send(JSON.stringify({ t: 'notice', text: 'LeanBean is still changing the record - try again in a moment.' }));
    const by = p.name || 'Someone';
    if (action === 'pause') {
      if (L.music?.paused) return;
      L.music = { base: musicPosition(L.music, now), startedAt: now, paused: true, by, action };
    } else if (action === 'resume') {
      if (!L.music?.paused) return;
      L.music = { base: L.music.base, startedAt: now, paused: false, by, action };
    } else {
      L.music = { base: MUSIC.tracks[track].start, startedAt: now, paused: false, track, by, action: 'play' };
    }
    L.send({ t: 'music', ...L.music });
  }

  onCup(p, { on }) {
    if (on && Math.hypot(POINTS.coffee.x - p.x, POINTS.coffee.z - p.z) > 4) return;
    p.cup = !!on;
    p.lounge.send({ t: 'cup', id: p.id, on: p.cup });
  }

  onProfile(p, { name, look }) {
    const before = p.name;
    if (name !== undefined) p.name = cleanText(name, LIMITS.nameMax) || p.name || 'Visitor';
    if (p.name !== before && p.visitId) this.db.renameVisit(p.visitId, p.name).then(() => this.refreshVisits()).catch(() => {});
    if (look !== undefined) p.look = validateLook(look);
    p.lounge.send({ t: 'profile', id: p.id, name: p.name, look: p.look });
  }

  tick() {
    for (const l of this.lounges) {
      const states = [];
      for (const p of l.players.values()) {
        if (!p.dirty) continue;
        p.dirty = false;
        states.push([p.id, +p.x.toFixed(2), +p.z.toFixed(2), +p.ry.toFixed(3), p.anim]);
      }
      if (states.length) l.send({ t: 'states', s: states });
    }
  }
}
