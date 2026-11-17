-- The Waiting Room on Cloudflare D1 (SQLite). Same schema as the Node SQLite store.
CREATE TABLE IF NOT EXISTS messages (
  serial INTEGER PRIMARY KEY AUTOINCREMENT,   -- AUTOINCREMENT: numbers are never reused
  created_at TEXT NOT NULL,
  name TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('visible','pending','hidden')),
  hold_reason TEXT,
  visitor_hash TEXT NOT NULL,
  report_count INTEGER NOT NULL DEFAULT 0,
  helpful_count INTEGER NOT NULL DEFAULT 0,
  moderated_at TEXT
);
CREATE INDEX IF NOT EXISTS messages_visitor ON messages (visitor_hash, created_at);
CREATE INDEX IF NOT EXISTS messages_helpful ON messages (status, helpful_count DESC, serial DESC);
CREATE TABLE IF NOT EXISTS visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  visitor_hash TEXT NOT NULL,
  arrived_at TEXT NOT NULL,
  left_at TEXT
);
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
-- Server settings (e.g. a generated secret when HASH_SECRET is not set).
CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);
-- Voiced announcements (ElevenLabs), cached so each is paid for once.
CREATE TABLE IF NOT EXISTS announcements (k TEXT PRIMARY KEY, mp3 BLOB NOT NULL, created_at TEXT NOT NULL);
