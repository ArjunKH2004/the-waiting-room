-- Notes left behind: tucked into a seat for whoever sits there next.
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
