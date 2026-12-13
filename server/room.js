// Multiplayer lounges. Each lounge is an instance holding up to
// LIMITS.roomCapacity real visitors. When one is full, another opens.
// All lounges share the same clock, so the day-night cycle, aircraft and
// boards are identical everywhere.

import { LIMITS, ROOM, SEATS, POINTS, EMOTES, PIANO, COOP, COOP_RANGE, NOTE, noteSeat, dozeSeat, dozeState, clampWalk } from '../shared/config.js';
import { cleanText, holdReason } from './messages.js';
import { RateLimiter } from './ratelimit.js';
import { validateLook } from '../shared/avatar.js';
import { MUSIC, musicPosition } from '../shared/music.js';
import { newChess, chessMove } from '../shared/chess.js';
import { parseYouTube } from '../shared/youtube.js';
import { newLudo, ludoStart, ludoRoll, ludoMove, ludoLeave } from '../shared/ludo.js';
import { SNOW, newSnow, topUpSnow, clampBall, canStack, grownRadius, onBalcony } from '../shared/snow.js';

const GRACE_MS = 12_000;          // keep a dropped visitor in place this long
const SILENT_MS = 40_000;
const LEGACY_IDLE_MS = 5 * 60_000;  // an out-of-date page that hasn't moved for this long is let go
const OLD_PAGE = 'The lounge has been updated - please refresh this page (Ctrl + Shift + R) to keep everything working.';         // no message (clients ping every 15 s) for this long = gone
const TICK_MS = 100;              // state broadcast rate
const MAX_SPEED = 6;              // m/s allowed (client walks at ~2.4)
const ANIMS = new Set(['idle', 'walk', 'sit']);

let nextId = 1;

class Lounge {
  constructor(id) { this.id = id; this.players = new Map(); this.seats = new Map(); this.music = null; this.lightsOff = false; this.tv = null; this.tvOff = false; this.games = { chess: newChess(), ludo: newLudo() }; this.snow = newSnow(); }
  get size() { return this.players.size; }
  send(msg, exceptId) {
    const data = JSON.stringify(msg);
    for (const p of this.players.values()) if (p.id !== exceptId && p.ws && p.ws.readyState === 1) p.ws.send(data);
  }
}

/**
 * The visiting-history board, newest first: back-to-back visits from the same browser (the
 * visitor id it keeps, whatever name they gave) become one row - under their latest name, in at
 * the first arrival, out at the last departure (or still waiting) - so someone popping in and
 * out doesn't fill the board with their name.
 */
export function mergeRepeatVisits(rows) {
  const out = [];
  for (const v of rows) {
    const prev = out[out.length - 1]; // the newer neighbour
    if (prev && prev.visitorHash && prev.visitorHash === v.visitorHash) {
      prev.arrivedAt = v.arrivedAt;   // older arrival; prev keeps its own (newest) departure
      continue;
    }
    out.push({ ...v });
  }
  return out;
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
    this.loadMusic();
    this.byVisitor = new Map();   // visitorHash -> player
    this.chatLimiter = new RateLimiter({ windowMs: 10_000, max: 5 });
    this.emoteLimiter = new RateLimiter({ windowMs: 3_000, max: 6 });
    this.musicLimiter = new RateLimiter({ windowMs: 10_000, max: 3 });
    this.typingLimiter = new RateLimiter({ windowMs: 2_000, max: 24 });
    this.gameLimiter = new RateLimiter({ windowMs: 2_000, max: 16 });
    this.lightsLimiter = new RateLimiter({ windowMs: 5_000, max: 1 });
    this.tvLimiter = new RateLimiter({ windowMs: 10_000, max: 1 });
    this.noteLimiter = new RateLimiter({ windowMs: 2_000, max: 90 }); // key down + key up, fast playing
    // Notes left in seats (shared by every lounge): seat id -> note
    this.seatNotes = new Map();
    this.leaveNoteLimiter = new RateLimiter({ windowMs: 60_000, max: 1 });
    this.noteDayLimiter = new RateLimiter({ windowMs: 24 * 3600_000, max: 6 });
    this.noteReportLimiter = new RateLimiter({ windowMs: 3600_000, max: 10 });
    this.notesReady = this.loadNotes();
    this.timer = null; this.sweeper = null;
  }

  // Timers run only while someone is connected, so an empty lounge costs nothing
  // (a Cloudflare Durable Object can go to sleep).
  startTimers() {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.sweeper = setInterval(() => {
      this.expireNotes();
      this.leaveNoteLimiter.sweep(); this.noteDayLimiter.sweep(); this.noteReportLimiter.sweep();
      this.chatLimiter.sweep(); this.emoteLimiter.sweep(); this.musicLimiter.sweep(); this.typingLimiter.sweep(); this.gameLimiter.sweep(); this.lightsLimiter.sweep(); this.tvLimiter.sweep(); this.noteLimiter.sweep();
      // Drop connections that have gone silent (clients ping every 15 s), and clear out
      // anyone whose grace period somehow never ended (a backstop for lost timers).
      const now = Date.now();
      for (const l of this.lounges) for (const p of [...l.players.values()]) {
        if (p.connected && p.ws && now - (p.lastSeen || now) > SILENT_MS) { try { p.ws.close(4002, 'timeout'); } catch {} this.detach(p, p.ws); }
        else if (!p.connected && p.awaySince && now - p.awaySince > GRACE_MS + 8_000) this.remove(p);
        else if (p.legacy && p.connected && p.ws) {
          // an out-of-date page: remind every couple of minutes; let it go once it has been idle a while
          if (now - (p.lastMoveAt || now) > LEGACY_IDLE_MS) {
            try { p.ws.send(JSON.stringify({ t: 'notice', text: 'You were away for a while on an old version of the lounge - refresh the page to come back in.' })); p.ws.send(JSON.stringify({ t: 'replaced' })); p.ws.close(4003, 'outdated'); } catch {}
            this.detach(p, p.ws, { immediate: true });
          } else if (now - (p.remindedAt || 0) > 120_000) { p.remindedAt = now; try { p.ws.send(JSON.stringify({ t: 'notice', text: OLD_PAGE })); } catch {} }
        }
      }
      // Tell every lounge who is really there, so a browser that missed a 'leave' can tidy up.
      for (const l of this.lounges) l.send({ t: 'roster', ids: [...l.players.keys()] });
    }, 15_000);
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
    return { id: p.id, name: p.name, since: p.since, look: p.look, x: p.x, z: p.z, ry: p.ry, a: p.anim, seat: p.seat, cup: p.cup, away: !p.connected, doze: p.doze || false };
  }

  // -------------------------------------------------- connection lifecycle
  attach(ws, { visitorHash, name, look, build = null, at = null }) {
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
      p.awaySince = null;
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
        x: ROOM.spawn.x + (Math.random() - 0.5) * 1.2, z: ROOM.spawn.z + (Math.random() - 0.5) * 2, ry: Math.PI / 2,
        anim: 'idle', seat: null, cup: false, connected: true, dirty: true, lastMoveAt: Date.now(), since: Date.now(), lastSeen: Date.now(),
      };
      // Coming back after the server lost track of us (a deploy, a long drop): carry on from
      // where the page says we were, instead of starting over at the spawn point.
      if (at && [at.x, at.z].every(Number.isFinite)) {
        const w = clampWalk(at.x, at.z);
        if (Math.hypot(w.x - at.x, w.z - at.z) < 0.5) { p.x = w.x; p.z = w.z; if (Number.isFinite(at.ry)) p.ry = at.ry; }
      }
      lounge.players.set(p.id, p);
      this.recordArrival(p);
      this.byVisitor.set(visitorHash, p);
      lounge.send({ t: 'join', player: this.publicPlayer(p) }, p.id);
    }
    // Pages from before auto-refresh existed don't say which build they are. They can't reload
    // themselves, so ask the person to refresh; if nobody is there, the sweeper lets them go.
    p.legacy = !build;
    if (p.legacy) ws.send(JSON.stringify({ t: 'notice', text: OLD_PAGE }));
    const lounge = p.lounge;
    ws.send(JSON.stringify({
      t: 'welcome', id: p.id, lounge: lounge.id, capacity: LIMITS.roomCapacity, serverTime: Date.now(),
      self: this.publicPlayer(p),
      players: [...lounge.players.values()].filter((o) => o.id !== p.id).map((o) => this.publicPlayer(o)),
      counts: this.counts(),
      visits: this.publicVisits(),
      stats: this.visitStats || null,
      music: lounge.music,
      games: lounge.games,
      snow: this.publicSnow(lounge),
      lightsOff: lounge.lightsOff,
      tv: lounge.tv,
      tvOff: lounge.tvOff,
      notes: this.publicNotes(p),
    }));
    this.broadcastCounts();
    return p;
  }

  detach(p, ws, { immediate = false } = {}) {
    if (p.ws !== ws) return; // an older socket that was replaced
    p.connected = false;
    p.ws = null;
    p.awaySince = Date.now();
    if (immediate) return this.remove(p);
    p.lounge.send({ t: 'away', id: p.id, away: true });
    p.graceTimer = setTimeout(() => this.remove(p), GRACE_MS);
  }

  remove(p) {
    if (p.graceTimer) clearTimeout(p.graceTimer);
    p.graceTimer = null;
    const lounge = p.lounge;
    if (!lounge.players.has(p.id)) return; // already gone
    // The visitor always leaves, even if tidying up after them fails.
    try { if (p.visitId) this.db.endVisit(p.visitId).then(() => this.refreshVisits()).catch((e) => this.log.error?.(e)); } catch (e) { this.log.error?.(e); }
    if (p.seat != null) { const was = p.seat; lounge.seats.delete(was); try { this.leftGameSeat(lounge, was); } catch (e) { this.log.error?.(e); } }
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
    // Read back through the history until the board has 12 rows and the 12th row's run of
    // visits has ended (a streak of any length is one row), or the history runs out.
    let rows = [], before = Number.MAX_SAFE_INTEGER;
    for (let page = 0; page < 50; page++) {
      const more = await this.db.recentVisits(100, before);
      rows = rows.concat(more);
      if (more.length < 100) break;
      before = more[more.length - 1].id;
      const merged = mergeRepeatVisits(rows);
      if (merged.length > 12) break; // a 13th row means the 12th row's streak is complete
    }
    this.visitsCache = mergeRepeatVisits(rows).slice(0, 12);
    try { this.visitStats = await this.db.visitStats?.() || this.visitStats; } catch (e) { this.log.error?.(e); }
    this.broadcastAll({ t: 'visits', visits: this.publicVisits(), stats: this.visitStats });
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
      case 'coop': return this.onCoop(p, msg);
      case 'coopReply': return this.onCoopReply(p, msg);
      case 'doze': return this.onDoze(p, msg);
      case 'leaveNote': return this.onLeaveNote(p, msg);
      case 'takeNote': return this.onTakeNote(p, msg);
      case 'reportNote': return this.onReportNote(p, msg);
      case 'chat': return this.onChat(p, msg);
      case 'typing': return this.onTyping(p, msg);
      case 'note': return this.onNote(p, msg);
      case 'game': return this.onGame(p, msg);
      case 'lights': return this.onLights(p, msg);
      case 'tv': return this.onTv(p, msg);
      case 'cup': return this.onCup(p, msg);
      case 'profile': return this.onProfile(p, msg);
      case 'music': return this.onMusic(p, msg);
      case 'snow': return this.onSnow(p, msg);
      case 'ping': return p.ws?.send(JSON.stringify({ t: 'pong', c: msg.c, s: Date.now() }));
      case 'leave': return this.detach(p, p.ws, { immediate: true });
      default: return undefined;
    }
  }

  onState(p, { x, z, ry, a, y }) {
    if (![x, z, ry].every(Number.isFinite)) return;
    if (p.seat != null) return; // seated visitors don't move
    const now = Date.now();
    const dt = Math.min(2, (now - p.lastMoveAt) / 1000);
    const { x: nx, z: nz } = clampWalk(x, z);
    const dist = Math.hypot(nx - p.x, nz - p.z);
    if (dist > MAX_SPEED * dt + 1.5) {
      // Too far, too fast: tell the client where the server thinks it is.
      p.ws?.send(JSON.stringify({ t: 'correct', x: p.x, z: p.z }));
      p.lastMoveAt = now;
      return;
    }
    p.x = nx; p.z = nz; p.ry = ry % (Math.PI * 2);
    p.y = Number.isFinite(y) ? Math.min(1.2, Math.max(0, y)) : 0; // standing on low furniture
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
    const was = p.seat;
    if (was != null) p.lounge.seats.delete(was);
    p.lounge.seats.set(s.id, p.id);
    p.seat = s.id; p.x = s.x; p.z = s.z; p.ry = s.yaw; p.anim = 'sit'; p.y = 0; p.doze = false;
    p.lounge.send({ t: 'seat', id: p.id, seat: s.id });
    if (was != null && was !== s.id) this.leftGameSeat(p.lounge, was); // moved straight from a game chair
    if (s.game === 'ludo') this.setLudoHost(p.lounge, s.side);
  }

  onStand(p) {
    if (p.seat == null) return;
    const s = SEATS[p.seat];
    p.lounge.seats.delete(p.seat);
    p.seat = null; p.anim = 'idle'; p.doze = false;
    this.leftGameSeat(p.lounge, s.id);
    // Step out in front of the seat (or to its own way out, like the piano bench).
    const out = s.out || { x: s.x + Math.sin(s.yaw) * 0.8, z: s.z + Math.cos(s.yaw) * 0.8 };
    ({ x: p.x, z: p.z } = clampWalk(out.x, out.z));
    p.lastMoveAt = Date.now();
    p.lounge.send({ t: 'seat', id: p.id, seat: null, x: p.x, z: p.z });
  }

  onEmote(p, { e }) {
    if (!EMOTES.includes(e)) return;
    if (e === 'sip' && !p.cup) return; // nothing to sip
    if (e === 'angel' && (p.seat != null || !onBalcony(p.x, p.z) || p.z < ROOM.windowZ + 0.3)) return; // snow angels: out in the snow
    if (this.emoteLimiter.take(p.visitorHash)) return;
    p.lounge.send({ t: 'emote', id: p.id, e });
  }

  // Two-person actions (handshake, high five...): an offer, then the other visitor's answer.
  onCoop(p, { to, k }) {
    if (!Object.hasOwn(COOP, k) || typeof to !== 'string' || to === p.id) return;
    if (this.emoteLimiter.take(p.visitorHash)) return;
    const q = p.lounge.players.get(to);
    if (!q || p.seat != null || q.seat != null || Math.hypot(q.x - p.x, q.z - p.z) > COOP_RANGE) return;
    p.coopOffer = { to, k, at: Date.now() };
    q.ws?.send(JSON.stringify({ t: 'coopAsk', from: p.id, k }));
  }
  onCoopReply(p, { from, ok }) {
    const q = typeof from === 'string' && p.lounge.players.get(from);
    const offer = q?.coopOffer;
    if (!offer || offer.to !== p.id || Date.now() - offer.at > 20_000) return;
    q.coopOffer = null;
    if (!ok) return q.ws?.send(JSON.stringify({ t: 'coopNo', id: p.id, k: offer.k }));
    if (p.seat != null || q.seat != null || Math.hypot(q.x - p.x, q.z - p.z) > COOP_RANGE + 1) return q.ws?.send(JSON.stringify({ t: 'coopNo', id: p.id, k: offer.k, far: true }));
    // Meet halfway, facing each other. Everyone in the lounge sees it.
    const x = (q.x + p.x) / 2, z = (q.z + p.z) / 2, dir = Math.atan2(p.x - q.x, p.z - q.z);
    p.lounge.send({ t: 'coop', k: offer.k, a: q.id, b: p.id, x: +x.toFixed(2), z: +z.toFixed(2), dir: +dir.toFixed(3) });
  }

  // ---------------------------------------------- dozing off
  /** Sitting still for a while (or the tab in the background), a seated visitor gets drowsy, then dozes off. */
  onDoze(p, { on }) {
    const doze = dozeState(on);
    if (doze && !dozeSeat(SEATS[p.seat])) return;
    if (doze === (p.doze || false)) return;
    if (this.emoteLimiter.take(p.visitorHash)) return;
    p.doze = doze;
    p.lounge.send({ t: 'doze', id: p.id, on: doze });
  }

  // ---------------------------------------------- notes left behind
  async loadNotes() {
    try {
      const since = new Date(Date.now() - NOTE.days * 24 * 3600_000).toISOString();
      const rows = (await this.db.activeNotes?.(since)) || [];
      for (const r of rows) if (noteSeat(SEATS[r.seat])) this.seatNotes.set(r.seat, r); // later notes win
    } catch (e) { this.log.error?.(e); }
  }
  publicNote(n, p) {
    const f = this.fmt ? this.fmt(n.createdAt) : { date: n.createdAt.slice(0, 10) };
    const out = { id: n.id, seat: n.seat, name: n.name, body: n.body, date: f.date };
    if (p && n.visitorHash === p.visitorHash) out.mine = true;
    return out;
  }
  publicNotes(p) { return [...this.seatNotes.values()].map((n) => this.publicNote(n, p)); }
  /** Tell every lounge what is in a seat now (null: nothing). The author is told it's theirs. */
  broadcastNote(seat, n) {
    for (const l of this.lounges) for (const q of l.players.values()) {
      if (q.ws?.readyState === 1) q.ws.send(JSON.stringify({ t: 'seatNote', seat, note: n ? this.publicNote(n, q) : null }));
    }
  }
  expireNotes(now = Date.now()) {
    for (const [seat, n] of [...this.seatNotes]) {
      if (now - Date.parse(n.createdAt) > NOTE.days * 24 * 3600_000) { this.seatNotes.delete(seat); this.broadcastNote(seat, null); }
    }
  }
  async onLeaveNote(p, { text, anon }) {
    await this.notesReady;
    const reply = (m) => p.ws?.send(JSON.stringify({ t: 'noteResult', ...m }));
    const seat = p.seat != null ? SEATS[p.seat] : null;
    if (!noteSeat(seat)) return reply({ ok: false, text: 'Sit down somewhere first - the note is tucked into your seat.' });
    if (this.seatNotes.has(seat.id)) return reply({ ok: false, text: 'There is already a note in this seat. Try another one.' });
    const body = cleanText(text, NOTE.max);
    if (!body || !/[\p{L}\p{N}]/u.test(body)) return reply({ ok: false, text: 'Write something first.' });
    const name = anon ? 'ANONYMOUS' : (p.name || 'Visitor');
    if (holdReason(body, anon ? '' : name)) return reply({ ok: false, text: "Notes can't have links, email addresses, handles, phone numbers or rude words." });
    const wait = this.leaveNoteLimiter.take(p.visitorHash) || this.noteDayLimiter.take(p.visitorHash);
    if (wait) return reply({ ok: false, text: wait > 120_000 ? "You've left plenty of notes today - come back tomorrow." : 'One note a minute - try again in a moment.' });
    let row;
    try { row = await this.db.insertNote({ seat: seat.id, name, body, visitorHash: p.visitorHash }); }
    catch (e) { this.log.error?.(e); return reply({ ok: false, text: "The note couldn't be saved - try again later." }); }
    if (this.seatNotes.has(seat.id)) { this.db.setNoteStatus(row.id, 'hidden', 'seat already had a note').catch(() => {}); return reply({ ok: false, text: 'Someone just left a note in this seat.' }); }
    this.seatNotes.set(seat.id, row);
    this.log.info?.(`note ${row.id} left in seat ${seat.id}`);
    reply({ ok: true, id: row.id, seat: seat.id });
    this.broadcastNote(seat.id, row);
  }
  /** The author takes their own note back out of the seat. */
  async onTakeNote(p, { id }) {
    const n = [...this.seatNotes.values()].find((x) => x.id === id);
    if (!n || n.visitorHash !== p.visitorHash) return;
    this.seatNotes.delete(n.seat);
    this.broadcastNote(n.seat, null);
    try { await this.db.setNoteStatus(n.id, 'hidden', 'taken back by its author'); } catch (e) { this.log.error?.(e); }
  }
  /** Someone reports a note: after a couple of reports it is taken out of its seat. */
  async onReportNote(p, { id }) {
    const n = [...this.seatNotes.values()].find((x) => x.id === id);
    if (!n || n.visitorHash === p.visitorHash) return;
    if (this.noteReportLimiter.take(p.visitorHash)) return;
    let count = null;
    try { count = await this.db.reportNote(n.id, p.visitorHash); } catch (e) { this.log.error?.(e); }
    p.ws?.send(JSON.stringify({ t: 'notice', text: 'Thanks - the note has been reported.' }));
    if (count != null && count >= NOTE.reportsToHide && this.seatNotes.get(n.seat) === n) {
      this.seatNotes.delete(n.seat);
      this.broadcastNote(n.seat, null);
      try { await this.db.setNoteStatus(n.id, 'hidden', `auto: ${count} reports`); } catch (e) { this.log.error?.(e); }
    }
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

  /** Someone asks LeanBean to turn the lounge lights off (or back on): for everyone here. */
  onLights(p, { off }) {
    const L = p.lounge;
    if (!!off === L.lightsOff) return;
    if (this.lightsLimiter.take(p.visitorHash)) return p.ws?.send(JSON.stringify({ t: 'notice', text: 'LeanBean just flipped the switch - give it a moment.' }));
    L.lightsOff = !!off;
    L.send({ t: 'lights', off: L.lightsOff, by: p.name || 'Someone' });
  }

  /** The lounge TV: anyone can put a YouTube video on (or switch it off); everyone in
   *  the lounge sees the same video at the same point. */
  onTv(p, { url, off, power, ended }) {
    const L = p.lounge, by = p.name || 'Someone';
    // someone's player reports the video finished: back to the usual picture (only if it is
    // still that video - a late report can't cut off a newer one)
    if (ended !== undefined) {
      if (!L.tv || L.tv.startedAt !== ended) return;
      L.tv = null; L.send({ t: 'tv', tv: null, tvOff: L.tvOff, by, ended: true }); return;
    }
    // the remote on the teapoy: switch the set off / on (on = back to whatever it was showing)
    if (typeof power === 'boolean') {
      if (L.tvOff === !power) return;
      if (this.tvLimiter.take(p.visitorHash)) return;
      L.tvOff = !power; L.send({ t: 'tv', tv: L.tv, tvOff: L.tvOff, by, power: true }); return;
    }
    // stop what someone put on: back to the default (muted, looping) picture
    if (off) {
      if (!L.tv) return;
      L.tv = null; L.send({ t: 'tv', tv: null, tvOff: L.tvOff, by }); return;
    }
    const v = parseYouTube(url);
    if (!v) return p.ws?.send(JSON.stringify({ t: 'notice', text: "That doesn't look like a YouTube link." }));
    if (this.tvLimiter.take(p.visitorHash)) return p.ws?.send(JSON.stringify({ t: 'notice', text: 'The TV is still changing channel - try again in a moment.' }));
    L.tv = { id: v.id, start: v.start, startedAt: Date.now(), by };
    L.tvOff = false;
    L.send({ t: 'tv', tv: L.tv, tvOff: false, by });
  }

  // ---------------------------------------------- board games
  /** Moves at the chess / ludo tables. Only players seated at that table act, and only
   *  on their own turn; the server checks every move and broadcasts the new state. */
  onGame(p, { g, a, from, to, promo, i }) {
    const seat = p.seat != null ? SEATS[p.seat] : null;
    if (!seat || seat.game !== g) return;
    if (this.gameLimiter.take(p.visitorHash)) return;
    const L = p.lounge, st = L.games[g];
    let next = null;
    if (g === 'chess') {
      const colour = seat.side === 0 ? 'w' : 'b';
      if (a === 'move' && st.turn === colour && Number.isInteger(from) && Number.isInteger(to)) next = chessMove(st, { from, to, promo: typeof promo === 'string' ? promo.toUpperCase() : undefined });
      else if (a === 'new') next = newChess();
    } else if (g === 'ludo') {
      // The last person to sit down at the table starts the game.
      if (a === 'start' && st.status !== 'play' && L.ludoHost === seat.side) next = { ...ludoStart(this.gameSides(L, 'ludo')), host: L.ludoHost };
      else if (a === 'roll' && st.turn === seat.side) next = ludoRoll(st);
      else if (a === 'move' && st.turn === seat.side && Number.isInteger(i)) next = ludoMove(st, i);
    }
    if (!next) return;
    L.games[g] = next;
    L.send({ t: 'game', g, s: next, by: p.id });
  }

  /** Whoever sat down at the ludo table last is the one who starts the next game. */
  setLudoHost(L, side) {
    L.ludoHost = side;
    L.ludoOrder = [...(L.ludoOrder || []).filter((x) => x !== side), side];
    const st = L.games.ludo;
    if (st.status !== 'play') { L.games.ludo = { ...st, host: side }; L.send({ t: 'game', g: 'ludo', s: L.games.ludo }); }
  }

  gameSides(L, game) { return [...L.seats.keys()].map((id) => SEATS[id]).filter((s) => s?.game === game).map((s) => s.side); }

  /** Someone left a game chair: an empty chess table resets; ludo drops their colour. */
  leftGameSeat(L, seatId) {
    const seat = SEATS[seatId]; if (!seat?.game) return;
    const g = seat.game, sides = this.gameSides(L, g);
    let next = null;
    if (!sides.length) { next = g === 'chess' ? newChess() : newLudo(); if (g === 'ludo') L.ludoHost = null; }
    else if (g === 'ludo' && !sides.includes(seat.side)) {
      next = ludoLeave(L.games.ludo, seat.side);
      // The starter left: the latest of those still seated takes over.
      if (L.ludoHost === seat.side) {
        const order = (L.ludoOrder || []).filter((x) => sides.includes(x));
        L.ludoHost = order.length ? order[order.length - 1] : sides[sides.length - 1];
      }
      next = { ...next, host: L.ludoHost };
    }
    if (next && next !== L.games[g]) { L.games[g] = next; L.send({ t: 'game', g, s: next }); }
  }

  /** A visitor asks LeanBean for a song: everyone in the lounge switches to it. */
  onMusic(p, { track, action }) {
    const L = p.lounge, now = Date.now();
    const valid = (Number.isInteger(track) && MUSIC.tracks[track]) || action === 'pause' || action === 'resume';
    if (!valid) return;
    const wait = this.musicLimiter.take(p.visitorHash);
    if (wait) return p.ws?.send(JSON.stringify({ t: 'notice', text: `LeanBean is still changing the record - try again in ${Math.ceil(wait / 1000)} s.` }));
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
    if (L.id === 1) this.saveMusic(L.music);
  }

  // The main lounge's music survives a server restart (a deploy, or the host moving it): without
  // this everyone reconnects to the default playlist clock, and the song changes mid-song.
  saveMusic(m) {
    const v = JSON.stringify({ base: m.base, startedAt: m.startedAt, paused: !!m.paused });
    this.db.setSetting?.('music', v)?.catch?.((e) => this.log.error?.(e));
  }
  async loadMusic() {
    try {
      const m = JSON.parse((await this.db.getSetting?.('music')) || 'null');
      if (!m || !Number.isFinite(m.base) || !Number.isFinite(m.startedAt)) return;
      const L = this.lounges.find((l) => l.id === 1);
      if (!L || L.music) return; // someone already chose a song since we started
      L.music = { base: m.base, startedAt: m.startedAt, paused: !!m.paused };
      L.send({ t: 'music', ...L.music }); // anyone who reconnected before it loaded
    } catch (e) { this.log.error?.(e); }
  }

  // ------------------------------------------------------------------ the snowy balcony
  // Each browser rolls the balls its visitor pushes and reports where they went; the server
  // checks that's believable, keeps the lounge's copy and passes it on. Snowmen are made (and
  // knocked over) here, so everyone agrees on them. Thrown snowballs are only passed on: each
  // browser flies them itself and works out what they hit.
  publicSnow(L) {
    const s = L.snow;
    return { balls: s.balls.map(({ i, x, z, r }) => ({ i, x, z, r })), men: s.men.map(({ i, x, z, rb, rh, ry, at }) => ({ i, x, z, rb, rh, ry, at })) };
  }
  onSnow(p, msg) {
    const L = p.lounge;
    if (!L || p.seat != null || !msg || typeof msg !== 'object') return;
    const st = L.snow, now = Date.now();
    const num = (...v) => v.every(Number.isFinite);
    const ball = (i) => st.balls.find((b) => b.i === i);
    const near = (x, z, reach) => Math.hypot(p.x - x, p.z - z) <= reach;
    const tell = (b) => p.ws?.send(JSON.stringify({ t: 'snow', a: 'ball', i: b.i, x: b.x, z: b.z, r: b.r })); // put them right
    switch (msg.a) {
      case 'push': {
        const b = ball(msg.i);
        if (!b || !num(msg.x, msg.z, msg.r)) return;
        if (b.owner && b.owner !== p.id && now < b.ownedUntil) return tell(b); // someone else is rolling it
        const moved = Math.hypot(msg.x - b.x, msg.z - b.z);
        const at = clampBall(msg.x, msg.z, b.r);
        if (moved > 4 || !near(at.x, at.z, b.r + 1.8)) return tell(b);
        const r = Math.max(b.r, Math.min(msg.r, grownRadius(b.r, moved) + 0.01));
        Object.assign(b, clampBall(at.x, at.z, r), { r: +r.toFixed(3), owner: p.id, ownedUntil: now + 800 });
        b.x = +b.x.toFixed(2); b.z = +b.z.toFixed(2);
        L.send({ t: 'snow', a: 'ball', i: b.i, x: b.x, z: b.z, r: b.r, by: p.id }, p.id);
        return;
      }
      case 'stack': { // msg.i (the head) pushed up onto msg.j (the body)
        const head = ball(msg.i), body = ball(msg.j);
        if (!head || !body || head === body || !canStack(head, body)) return;
        if (Math.hypot(head.x - body.x, head.z - body.z) > head.r + body.r + 0.5 || !near(body.x, body.z, body.r + 2.2)) return;
        st.balls = st.balls.filter((b) => b !== head && b !== body);
        // it faces whoever built it
        const man = { i: st.next++, x: body.x, z: body.z, rb: body.r, rh: head.r, ry: +Math.atan2(p.x - body.x, p.z - body.z).toFixed(2), at: now, by: p.id };
        st.men.push(man);
        const melted = st.men.length > SNOW.maxMen ? st.men.shift().i : null;
        L.send({ t: 'snow', a: 'man', man: { ...man }, rm: [head.i, body.i], melted, by: p.id });
        for (const b of topUpSnow(st)) L.send({ t: 'snow', a: 'ball', i: b.i, x: b.x, z: b.z, r: b.r, fresh: true });
        return;
      }
      case 'smash': { // ran into a big ball: it bursts
        const b = ball(msg.i);
        if (!b || b.r < SNOW.smashMin || !near(b.x, b.z, b.r + 1.4)) return;
        if (b.owner && b.owner !== p.id && now < b.ownedUntil) return; // someone else is rolling it
        st.balls = st.balls.filter((x) => x !== b);
        L.send({ t: 'snow', a: 'smash', i: b.i, by: p.id });
        for (const nb of topUpSnow(st)) L.send({ t: 'snow', a: 'ball', i: nb.i, x: nb.x, z: nb.z, r: nb.r, fresh: true });
        return;
      }
      case 'break': {
        const man = st.men.find((m) => m.i === msg.i);
        if (!man || now - man.at < SNOW.grace || !near(man.x, man.z, man.rb + 1.4)) return;
        st.men = st.men.filter((m) => m !== man);
        L.send({ t: 'snow', a: 'break', i: man.i, by: p.id });
        for (const b of topUpSnow(st)) L.send({ t: 'snow', a: 'ball', i: b.i, x: b.x, z: b.z, r: b.r, fresh: true });
        return;
      }
      case 'throw': {
        if (!num(msg.x, msg.y, msg.z, msg.vx, msg.vy, msg.vz) || !onBalcony(p.x, p.z)) return;
        if (now - (p.lastThrow || 0) < SNOW.throwGap * 0.8) return;
        if (!near(msg.x, msg.z, 1.6) || msg.y < 0 || msg.y > 3.5 || Math.hypot(msg.vx, msg.vy, msg.vz) > SNOW.throwSpeed * 1.3) return;
        p.lastThrow = now;
        const r2 = (v) => +v.toFixed(2);
        L.send({ t: 'snow', a: 'throw', id: p.id, x: r2(msg.x), y: r2(msg.y), z: r2(msg.z), vx: r2(msg.vx), vy: r2(msg.vy), vz: r2(msg.vz) }, p.id);
        return;
      }
      default:
    }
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
        states.push([p.id, +p.x.toFixed(2), +p.z.toFixed(2), +p.ry.toFixed(3), p.anim, +(p.y || 0).toFixed(2)]);
      }
      if (states.length) l.send({ t: 'states', s: states });
    }
  }
}
