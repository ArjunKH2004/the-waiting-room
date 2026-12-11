// Storage on Cloudflare D1. Same interface as the Node stores in server/db.js.
import { nowIso, norm, normVisit, normNote, dedupe } from '../server/rows.js';

export class D1Store {
  constructor(d1) { this.d1 = d1; this.kind = 'd1'; }
  st(sql, ...args) { return this.d1.prepare(sql).bind(...args.map((a) => (a === undefined ? null : a))); }
  async all(sql, ...args) { return (await this.st(sql, ...args).all()).results || []; }
  async first(sql, ...args) { return this.st(sql, ...args).first(); }
  async run(sql, ...args) { const r = await this.st(sql, ...args).run(); return { changes: r.meta?.changes ?? 0, lastId: r.meta?.last_row_id }; }

  async insertMessage({ name, body, status, holdReason, visitorHash }) {
    const r = await this.run(`INSERT INTO messages (created_at,name,body,status,hold_reason,visitor_hash) VALUES (?,?,?,?,?,?)`, nowIso(), name, body, status, holdReason ?? null, visitorHash);
    return this.getMessage(Number(r.lastId));
  }
  async getMessage(serial) { return norm(await this.first(`SELECT * FROM messages WHERE serial = ?`, serial)); }
  async listMessages({ before, limit }) {
    const rows = before
      ? await this.all(`SELECT * FROM messages WHERE serial < ? ORDER BY serial DESC LIMIT ?`, before, limit)
      : await this.all(`SELECT * FROM messages ORDER BY serial DESC LIMIT ?`, limit);
    return rows.map(norm);
  }
  async boardMessages(limit) {
    const [recent, older] = await Promise.all([
      this.all(`SELECT * FROM messages WHERE status='visible' ORDER BY serial DESC LIMIT ?`, limit),
      this.all(`SELECT * FROM messages WHERE status='visible' ORDER BY RANDOM() LIMIT ?`, limit),
    ]);
    return dedupe([...recent, ...older].map(norm));
  }
  async latestVisible(limit) { return (await this.all(`SELECT * FROM messages WHERE status='visible' ORDER BY serial DESC LIMIT ?`, limit)).map(norm); }
  async mostHelpful(limit) { return (await this.all(`SELECT * FROM messages WHERE status='visible' AND helpful_count > 0 ORDER BY helpful_count DESC, serial DESC LIMIT ?`, limit)).map(norm); }
  async stats() {
    const r = await this.first(`SELECT COUNT(*) AS total, MAX(serial) AS last FROM messages`);
    return { total: Number(r?.total || 0), lastSerial: r?.last == null ? 0 : Number(r.last) };
  }
  async visitorActivity(visitorHash, sinceIso) {
    return (await this.all(`SELECT body FROM messages WHERE visitor_hash = ? AND created_at >= ?`, visitorHash, sinceIso)).map((r) => r.body);
  }
  async setHelpful(serial, visitorHash, on) {
    if (on) await this.run(`INSERT OR IGNORE INTO helpful_votes (serial, visitor_hash, created_at) VALUES (?,?,?)`, serial, visitorHash, nowIso());
    else await this.run(`DELETE FROM helpful_votes WHERE serial = ? AND visitor_hash = ?`, serial, visitorHash);
    await this.run(`UPDATE messages SET helpful_count = (SELECT COUNT(*) FROM helpful_votes WHERE serial = ?) WHERE serial = ?`, serial, serial);
    const r = await this.first(`SELECT helpful_count AS n FROM messages WHERE serial = ?`, serial);
    return Number(r?.n || 0);
  }
  async votedBy(visitorHash, serials) {
    if (!serials.length) return [];
    return (await this.all(`SELECT serial FROM helpful_votes WHERE visitor_hash = ? AND serial IN (${serials.map(() => '?').join(',')})`, visitorHash, ...serials)).map((r) => Number(r.serial));
  }
  async addReport({ kind, target, visitorHash, reason }) {
    const r = await this.run(`INSERT OR IGNORE INTO reports (kind,target,visitor_hash,reason,created_at) VALUES (?,?,?,?,?)`, kind, String(target), visitorHash, reason ?? null, nowIso());
    if (!r.changes) return null;
    await this.run(`UPDATE messages SET report_count = report_count + 1 WHERE serial = ?`, Number(target));
    const row = await this.first(`SELECT report_count FROM messages WHERE serial = ?`, Number(target));
    return row ? Number(row.report_count) : null;
  }
  async setMessageStatus(serial, status, note) {
    await this.run(`UPDATE messages SET status = ?, moderated_at = ? WHERE serial = ?`, status, nowIso(), serial);
    await this.run(`INSERT INTO moderation_log (kind,target,action,note,created_at) VALUES ('message',?,?,?,?)`, String(serial), status, note ?? null, nowIso());
    return this.getMessage(serial);
  }
  async moderationQueue({ status, reported, limit = 100 }) {
    const where = [], args = [];
    if (status) { where.push(`status = ?`); args.push(status); }
    if (reported) where.push(`report_count > 0`);
    return (await this.all(`SELECT * FROM messages ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY serial DESC LIMIT ?`, ...args, limit)).map(norm);
  }
  async reportsFor(kind, target) { return this.all(`SELECT reason, created_at FROM reports WHERE kind = ? AND target = ? ORDER BY id`, kind, String(target)); }
  async startVisit(name, visitorHash) { return Number((await this.run(`INSERT INTO visits (name, visitor_hash, arrived_at) VALUES (?,?,?)`, name, visitorHash, nowIso())).lastId); }
  async renameVisit(id, name) { await this.run(`UPDATE visits SET name = ? WHERE id = ?`, name, id); }
  async endVisit(id) { await this.run(`UPDATE visits SET left_at = ? WHERE id = ? AND left_at IS NULL`, nowIso(), id); }
  async closeOpenVisits() { await this.run(`UPDATE visits SET left_at = ? WHERE left_at IS NULL`, nowIso()); }
  async recentVisits(limit, before = Number.MAX_SAFE_INTEGER) { return (await this.all(`SELECT id, name, visitor_hash, arrived_at, left_at FROM visits WHERE id < ? ORDER BY id DESC LIMIT ?`, before, limit)).map(normVisit); }
  async visitStats() { const [r] = await this.all(`SELECT COUNT(*) AS visits, COUNT(DISTINCT visitor_hash) AS people FROM visits`); return { visits: Number(r?.visits || 0), people: Number(r?.people || 0) }; }
  // settings + announcement cache
  async getSetting(k) { return (await this.first(`SELECT v FROM settings WHERE k = ?`, k))?.v ?? null; }
  async setSetting(k, v) { await this.run(`INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`, k, v); }
  announcementStore() {
    return {
      get: async (k) => { const r = await this.first(`SELECT mp3 FROM announcements WHERE k = ?`, k); return r ? new Uint8Array(r.mp3) : null; },
      put: async (k, buf) => { await this.run(`INSERT OR REPLACE INTO announcements (k, mp3, created_at) VALUES (?,?,?)`, k, buf, nowIso()); },
      any: async () => !!(await this.first(`SELECT 1 AS x FROM announcements LIMIT 1`)),
    };
  }
  // notes left in seats
  async insertNote({ seat, name, body, visitorHash }) {
    const r = await this.run(`INSERT INTO seat_notes (created_at, seat, name, body, visitor_hash) VALUES (?,?,?,?,?)`, nowIso(), seat, name, body, visitorHash);
    return normNote(await this.first(`SELECT * FROM seat_notes WHERE id = ?`, Number(r.lastId)));
  }
  async activeNotes(sinceIso) { return (await this.all(`SELECT * FROM seat_notes WHERE status='visible' AND created_at >= ? ORDER BY id`, sinceIso)).map(normNote); }
  async reportNote(id, visitorHash) {
    const r = await this.run(`INSERT OR IGNORE INTO reports (kind,target,visitor_hash,reason,created_at) VALUES ('note',?,?,NULL,?)`, String(id), visitorHash, nowIso());
    if (!r.changes) return null;
    await this.run(`UPDATE seat_notes SET report_count = report_count + 1 WHERE id = ?`, id);
    const row = await this.first(`SELECT report_count FROM seat_notes WHERE id = ?`, id);
    return row ? Number(row.report_count) : null;
  }
  async setNoteStatus(id, status, note) {
    await this.run(`UPDATE seat_notes SET status = ?, moderated_at = ? WHERE id = ?`, status, nowIso(), id);
    await this.run(`INSERT INTO moderation_log (kind,target,action,note,created_at) VALUES ('note',?,?,?,?)`, String(id), status, note ?? null, nowIso());
  }
  async close() {}
}
