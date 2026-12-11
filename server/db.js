// Storage layer. PostgreSQL when DATABASE_URL is set, otherwise a local SQLite
// file (node:sqlite). Both implement the same async interface so the rest of
// the server does not care which one is in use.
//
// Serial numbers come from the database: SQLite AUTOINCREMENT and PostgreSQL
// identity columns never hand out the same number twice, even after rows are
// moderated. Messages are never deleted by the application; moderation only
// changes their `status`.

import fs from 'node:fs';
import path from 'node:path';
import { nowIso, norm, normVisit, normNote, dedupe } from './rows.js';

export async function openDatabase({ databaseUrl, sqlitePath } = {}) {
  const db = databaseUrl ? new PostgresStore(databaseUrl) : new SqliteStore(sqlitePath);
  await db.init();
  return db;
}


// ---------------------------------------------------------------- SQLite
class SqliteStore {
  constructor(file) {
    this.kind = 'sqlite';
    this.file = file || path.resolve('data/waiting-room.sqlite');
  }
  async init() {
    const { DatabaseSync } = await import('node:sqlite');
    if (this.file !== ':memory:') fs.mkdirSync(path.dirname(this.file), { recursive: true });
    this.db = new DatabaseSync(this.file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS messages (
        serial INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at TEXT NOT NULL,
        name TEXT NOT NULL,
        body TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('visible','pending','hidden')),
        hold_reason TEXT,
        visitor_hash TEXT NOT NULL,
        report_count INTEGER NOT NULL DEFAULT 0,
        moderated_at TEXT
      );
      CREATE INDEX IF NOT EXISTS messages_visitor ON messages (visitor_hash, created_at);
      CREATE TABLE IF NOT EXISTS visits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        visitor_hash TEXT NOT NULL,
        arrived_at TEXT NOT NULL,
        left_at TEXT
      );
      CREATE INDEX IF NOT EXISTS visits_recent ON visits (id DESC);
      CREATE TABLE IF NOT EXISTS helpful_votes (
        serial INTEGER NOT NULL,
        visitor_hash TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (serial, visitor_hash)
      );
      CREATE TABLE IF NOT EXISTS reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL,
        target TEXT NOT NULL,
        visitor_hash TEXT NOT NULL,
        reason TEXT,
        created_at TEXT NOT NULL,
        UNIQUE (kind, target, visitor_hash)
      );
      CREATE TABLE IF NOT EXISTS moderation_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL,
        target TEXT NOT NULL,
        action TEXT NOT NULL,
        note TEXT,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS seat_notes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at TEXT NOT NULL,
        seat INTEGER NOT NULL,
        name TEXT NOT NULL,
        body TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'visible' CHECK (status IN ('visible','hidden')),
        visitor_hash TEXT NOT NULL,
        report_count INTEGER NOT NULL DEFAULT 0,
        moderated_at TEXT
      );
      CREATE INDEX IF NOT EXISTS seat_notes_live ON seat_notes (status, id);
      CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);
    `);
    // Added after the first release: keep older databases working.
    const cols = this.db.prepare(`PRAGMA table_info(messages)`).all().map((c) => c.name);
    if (!cols.includes('helpful_count')) this.db.exec(`ALTER TABLE messages ADD COLUMN helpful_count INTEGER NOT NULL DEFAULT 0`);
    this.db.exec(`CREATE INDEX IF NOT EXISTS messages_helpful ON messages (status, helpful_count DESC, serial DESC)`);
  }
  q(sql) { return this.db.prepare(sql); }
  async getSetting(k) { return this.q(`SELECT v FROM settings WHERE k = ?`).get(k)?.v ?? null; }
  async setSetting(k, v) { this.q(`INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`).run(k, v); }
  async latestVisible(limit) { return this.q(`SELECT * FROM messages WHERE status='visible' ORDER BY serial DESC LIMIT ?`).all(limit).map(norm); }
  async startVisit(name, visitorHash) { return Number(this.q(`INSERT INTO visits (name, visitor_hash, arrived_at) VALUES (?,?,?)`).run(name, visitorHash, nowIso()).lastInsertRowid); }
  async renameVisit(id, name) { this.q(`UPDATE visits SET name = ? WHERE id = ?`).run(name, id); }
  async endVisit(id) { this.q(`UPDATE visits SET left_at = ? WHERE id = ? AND left_at IS NULL`).run(nowIso(), id); }
  async closeOpenVisits() { this.q(`UPDATE visits SET left_at = ? WHERE left_at IS NULL`).run(nowIso()); }
  async recentVisits(limit, before = Number.MAX_SAFE_INTEGER) { return this.q(`SELECT id, name, visitor_hash, arrived_at, left_at FROM visits WHERE id < ? ORDER BY id DESC LIMIT ?`).all(before, limit).map(normVisit); }
  async visitStats() { const r = this.q(`SELECT COUNT(*) AS visits, COUNT(DISTINCT visitor_hash) AS people FROM visits`).get(); return { visits: Number(r.visits), people: Number(r.people) }; }
  async mostHelpful(limit) { return this.q(`SELECT * FROM messages WHERE status='visible' AND helpful_count > 0 ORDER BY helpful_count DESC, serial DESC LIMIT ?`).all(limit).map(norm); }
  async setHelpful(serial, visitorHash, on) {
    if (on) this.q(`INSERT OR IGNORE INTO helpful_votes (serial, visitor_hash, created_at) VALUES (?,?,?)`).run(serial, visitorHash, nowIso());
    else this.q(`DELETE FROM helpful_votes WHERE serial = ? AND visitor_hash = ?`).run(serial, visitorHash);
    const { n } = this.q(`SELECT COUNT(*) AS n FROM helpful_votes WHERE serial = ?`).get(serial);
    this.q(`UPDATE messages SET helpful_count = ? WHERE serial = ?`).run(Number(n), serial);
    return Number(n);
  }
  async votedBy(visitorHash, serials) {
    if (!serials.length) return [];
    return this.q(`SELECT serial FROM helpful_votes WHERE visitor_hash = ? AND serial IN (${serials.map(() => '?').join(',')})`).all(visitorHash, ...serials).map((r) => Number(r.serial));
  }
  async insertMessage({ name, body, status, holdReason, visitorHash }) {
    const created = nowIso();
    const r = this.q(`INSERT INTO messages (created_at,name,body,status,hold_reason,visitor_hash) VALUES (?,?,?,?,?,?)`)
      .run(created, name, body, status, holdReason ?? null, visitorHash);
    return this.getMessage(Number(r.lastInsertRowid));
  }
  async getMessage(serial) { return norm(this.q(`SELECT * FROM messages WHERE serial = ?`).get(serial)); }
  async listMessages({ before, limit }) {
    const rows = before
      ? this.q(`SELECT * FROM messages WHERE serial < ? ORDER BY serial DESC LIMIT ?`).all(before, limit)
      : this.q(`SELECT * FROM messages ORDER BY serial DESC LIMIT ?`).all(limit);
    return rows.map(norm);
  }
  async boardMessages(limit) {
    const recent = this.q(`SELECT * FROM messages WHERE status='visible' ORDER BY serial DESC LIMIT ?`).all(limit);
    const older = this.q(`SELECT * FROM messages WHERE status='visible' ORDER BY RANDOM() LIMIT ?`).all(limit);
    return dedupe([...recent, ...older].map(norm));
  }
  async stats() {
    const r = this.q(`SELECT COUNT(*) AS total, MAX(serial) AS last FROM messages`).get();
    return { total: Number(r.total), lastSerial: r.last == null ? 0 : Number(r.last) };
  }
  async visitorActivity(visitorHash, sinceIso) {
    const rows = this.q(`SELECT body FROM messages WHERE visitor_hash = ? AND created_at >= ?`).all(visitorHash, sinceIso);
    return rows.map((r) => r.body);
  }
  async addReport({ kind, target, visitorHash, reason }) {
    const r = this.q(`INSERT OR IGNORE INTO reports (kind,target,visitor_hash,reason,created_at) VALUES (?,?,?,?,?)`)
      .run(kind, String(target), visitorHash, reason ?? null, nowIso());
    if (!r.changes) return null;
    this.q(`UPDATE messages SET report_count = report_count + 1 WHERE serial = ?`).run(Number(target));
    const row = this.q(`SELECT report_count FROM messages WHERE serial = ?`).get(Number(target));
    return row ? Number(row.report_count) : null;
  }
  async setMessageStatus(serial, status, note) {
    this.q(`UPDATE messages SET status = ?, moderated_at = ? WHERE serial = ?`).run(status, nowIso(), serial);
    this.q(`INSERT INTO moderation_log (kind,target,action,note,created_at) VALUES ('message',?,?,?,?)`).run(String(serial), status, note ?? null, nowIso());
    return this.getMessage(serial);
  }
  async moderationQueue({ status, reported, limit = 100 }) {
    let sql = `SELECT * FROM messages`;
    const where = []; const args = [];
    if (status) { where.push(`status = ?`); args.push(status); }
    if (reported) where.push(`report_count > 0`);
    if (where.length) sql += ` WHERE ` + where.join(' AND ');
    sql += ` ORDER BY serial DESC LIMIT ?`; args.push(limit);
    return this.q(sql).all(...args).map(norm);
  }
  async reportsFor(kind, target) {
    return this.q(`SELECT reason, created_at FROM reports WHERE kind = ? AND target = ? ORDER BY id`).all(kind, String(target));
  }
  // notes left in seats
  async insertNote({ seat, name, body, visitorHash }) {
    const r = this.q(`INSERT INTO seat_notes (created_at, seat, name, body, visitor_hash) VALUES (?,?,?,?,?)`).run(nowIso(), seat, name, body, visitorHash);
    return normNote(this.q(`SELECT * FROM seat_notes WHERE id = ?`).get(Number(r.lastInsertRowid)));
  }
  async activeNotes(sinceIso) { return this.q(`SELECT * FROM seat_notes WHERE status='visible' AND created_at >= ? ORDER BY id`).all(sinceIso).map(normNote); }
  async reportNote(id, visitorHash) {
    const r = this.q(`INSERT OR IGNORE INTO reports (kind,target,visitor_hash,reason,created_at) VALUES ('note',?,?,NULL,?)`).run(String(id), visitorHash, nowIso());
    if (!r.changes) return null;
    this.q(`UPDATE seat_notes SET report_count = report_count + 1 WHERE id = ?`).run(id);
    const row = this.q(`SELECT report_count FROM seat_notes WHERE id = ?`).get(id);
    return row ? Number(row.report_count) : null;
  }
  async setNoteStatus(id, status, note) {
    this.q(`UPDATE seat_notes SET status = ?, moderated_at = ? WHERE id = ?`).run(status, nowIso(), id);
    this.q(`INSERT INTO moderation_log (kind,target,action,note,created_at) VALUES ('note',?,?,?,?)`).run(String(id), status, note ?? null, nowIso());
  }
  async close() { this.db.close(); }
}

// ---------------------------------------------------------------- PostgreSQL
class PostgresStore {
  constructor(url) { this.kind = 'postgres'; this.url = url; }
  async init() {
    const { default: pg } = await import('pg');
    this.pool = new pg.Pool({ connectionString: this.url, max: 8 });
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS messages (
        serial BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        name TEXT NOT NULL,
        body TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('visible','pending','hidden')),
        hold_reason TEXT,
        visitor_hash TEXT NOT NULL,
        report_count INTEGER NOT NULL DEFAULT 0,
        moderated_at TIMESTAMPTZ
      );
      CREATE INDEX IF NOT EXISTS messages_visitor ON messages (visitor_hash, created_at);
      ALTER TABLE messages ADD COLUMN IF NOT EXISTS helpful_count INTEGER NOT NULL DEFAULT 0;
      CREATE INDEX IF NOT EXISTS messages_helpful ON messages (status, helpful_count DESC, serial DESC);
      CREATE TABLE IF NOT EXISTS visits (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        name TEXT NOT NULL,
        visitor_hash TEXT NOT NULL,
        arrived_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        left_at TIMESTAMPTZ
      );
      CREATE TABLE IF NOT EXISTS helpful_votes (
        serial BIGINT NOT NULL,
        visitor_hash TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (serial, visitor_hash)
      );
      CREATE TABLE IF NOT EXISTS reports (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        kind TEXT NOT NULL,
        target TEXT NOT NULL,
        visitor_hash TEXT NOT NULL,
        reason TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (kind, target, visitor_hash)
      );
      CREATE TABLE IF NOT EXISTS moderation_log (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        kind TEXT NOT NULL,
        target TEXT NOT NULL,
        action TEXT NOT NULL,
        note TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS seat_notes (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        seat INTEGER NOT NULL,
        name TEXT NOT NULL,
        body TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'visible' CHECK (status IN ('visible','hidden')),
        visitor_hash TEXT NOT NULL,
        report_count INTEGER NOT NULL DEFAULT 0,
        moderated_at TIMESTAMPTZ
      );
      CREATE INDEX IF NOT EXISTS seat_notes_live ON seat_notes (status, id);
      CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);
    `);
  }
  async q(sql, args = []) { return (await this.pool.query(sql, args)).rows; }
  async getSetting(k) { const [r] = await this.q(`SELECT v FROM settings WHERE k = $1`, [k]); return r?.v ?? null; }
  async setSetting(k, v) { await this.q(`INSERT INTO settings (k, v) VALUES ($1, $2) ON CONFLICT (k) DO UPDATE SET v = excluded.v`, [k, v]); }
  async startVisit(name, visitorHash) { const [r] = await this.q(`INSERT INTO visits (name, visitor_hash) VALUES ($1,$2) RETURNING id`, [name, visitorHash]); return Number(r.id); }
  async renameVisit(id, name) { await this.q(`UPDATE visits SET name = $1 WHERE id = $2`, [name, id]); }
  async endVisit(id) { await this.q(`UPDATE visits SET left_at = now() WHERE id = $1 AND left_at IS NULL`, [id]); }
  async closeOpenVisits() { await this.q(`UPDATE visits SET left_at = now() WHERE left_at IS NULL`); }
  async recentVisits(limit, before = Number.MAX_SAFE_INTEGER) { return (await this.q(`SELECT id, name, visitor_hash, arrived_at, left_at FROM visits WHERE id < $2 ORDER BY id DESC LIMIT $1`, [limit, before])).map(normVisit); }
  async visitStats() { const [r] = await this.q(`SELECT COUNT(*) AS visits, COUNT(DISTINCT visitor_hash) AS people FROM visits`); return { visits: Number(r.visits), people: Number(r.people) }; }
  async latestVisible(limit) { return (await this.q(`SELECT * FROM messages WHERE status='visible' ORDER BY serial DESC LIMIT $1`, [limit])).map(norm); }
  async mostHelpful(limit) { return (await this.q(`SELECT * FROM messages WHERE status='visible' AND helpful_count > 0 ORDER BY helpful_count DESC, serial DESC LIMIT $1`, [limit])).map(norm); }
  async setHelpful(serial, visitorHash, on) {
    if (on) await this.q(`INSERT INTO helpful_votes (serial, visitor_hash) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [serial, visitorHash]);
    else await this.q(`DELETE FROM helpful_votes WHERE serial = $1 AND visitor_hash = $2`, [serial, visitorHash]);
    const [r] = await this.q(`UPDATE messages SET helpful_count = (SELECT COUNT(*) FROM helpful_votes WHERE serial = $1) WHERE serial = $1 RETURNING helpful_count`, [serial]);
    return r ? Number(r.helpful_count) : 0;
  }
  async votedBy(visitorHash, serials) {
    if (!serials.length) return [];
    return (await this.q(`SELECT serial FROM helpful_votes WHERE visitor_hash = $1 AND serial = ANY($2::bigint[])`, [visitorHash, serials])).map((r) => Number(r.serial));
  }
  async insertMessage({ name, body, status, holdReason, visitorHash }) {
    const [r] = await this.q(`INSERT INTO messages (name,body,status,hold_reason,visitor_hash) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [name, body, status, holdReason ?? null, visitorHash]);
    return norm(r);
  }
  async getMessage(serial) { const [r] = await this.q(`SELECT * FROM messages WHERE serial = $1`, [serial]); return norm(r); }
  async listMessages({ before, limit }) {
    const rows = before
      ? await this.q(`SELECT * FROM messages WHERE serial < $1 ORDER BY serial DESC LIMIT $2`, [before, limit])
      : await this.q(`SELECT * FROM messages ORDER BY serial DESC LIMIT $1`, [limit]);
    return rows.map(norm);
  }
  async boardMessages(limit) {
    const recent = await this.q(`SELECT * FROM messages WHERE status='visible' ORDER BY serial DESC LIMIT $1`, [limit]);
    const older = await this.q(`SELECT * FROM messages WHERE status='visible' ORDER BY random() LIMIT $1`, [limit]);
    return dedupe([...recent, ...older].map(norm));
  }
  async stats() {
    const [r] = await this.q(`SELECT COUNT(*)::int AS total, MAX(serial) AS last FROM messages`);
    return { total: r.total, lastSerial: r.last == null ? 0 : Number(r.last) };
  }
  async visitorActivity(visitorHash, sinceIso) {
    const rows = await this.q(`SELECT body FROM messages WHERE visitor_hash = $1 AND created_at >= $2`, [visitorHash, sinceIso]);
    return rows.map((r) => r.body);
  }
  async addReport({ kind, target, visitorHash, reason }) {
    const ins = await this.q(`INSERT INTO reports (kind,target,visitor_hash,reason) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id`,
      [kind, String(target), visitorHash, reason ?? null]);
    if (!ins.length) return null;
    const rows = await this.q(`UPDATE messages SET report_count = report_count + 1 WHERE serial = $1 RETURNING report_count`, [Number(target)]);
    return rows.length ? rows[0].report_count : null;
  }
  async setMessageStatus(serial, status, note) {
    await this.q(`UPDATE messages SET status = $1, moderated_at = now() WHERE serial = $2`, [status, serial]);
    await this.q(`INSERT INTO moderation_log (kind,target,action,note) VALUES ('message',$1,$2,$3)`, [String(serial), status, note ?? null]);
    return this.getMessage(serial);
  }
  async moderationQueue({ status, reported, limit = 100 }) {
    const where = []; const args = [];
    if (status) { args.push(status); where.push(`status = $${args.length}`); }
    if (reported) where.push(`report_count > 0`);
    args.push(limit);
    const rows = await this.q(`SELECT * FROM messages ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY serial DESC LIMIT $${args.length}`, args);
    return rows.map(norm);
  }
  async reportsFor(kind, target) {
    return this.q(`SELECT reason, created_at FROM reports WHERE kind = $1 AND target = $2 ORDER BY id`, [kind, String(target)]);
  }
  // notes left in seats
  async insertNote({ seat, name, body, visitorHash }) {
    const [r] = await this.q(`INSERT INTO seat_notes (seat, name, body, visitor_hash) VALUES ($1,$2,$3,$4) RETURNING *`, [seat, name, body, visitorHash]);
    return normNote(r);
  }
  async activeNotes(sinceIso) { return (await this.q(`SELECT * FROM seat_notes WHERE status='visible' AND created_at >= $1 ORDER BY id`, [sinceIso])).map(normNote); }
  async reportNote(id, visitorHash) {
    const ins = await this.q(`INSERT INTO reports (kind,target,visitor_hash) VALUES ('note',$1,$2) ON CONFLICT DO NOTHING RETURNING id`, [String(id), visitorHash]);
    if (!ins.length) return null;
    const rows = await this.q(`UPDATE seat_notes SET report_count = report_count + 1 WHERE id = $1 RETURNING report_count`, [id]);
    return rows.length ? Number(rows[0].report_count) : null;
  }
  async setNoteStatus(id, status, note) {
    await this.q(`UPDATE seat_notes SET status = $1, moderated_at = now() WHERE id = $2`, [status, id]);
    await this.q(`INSERT INTO moderation_log (kind,target,action,note) VALUES ('note',$1,$2,$3)`, [String(id), status, note ?? null]);
  }
  async close() { await this.pool.end(); }
}

