
const Database = require('better-sqlite3');
const path = require('path');

// Database file will be created at project root
const DB_PATH = path.join(__dirname, '../events.db');

const db = new Database(DB_PATH);

// WAL mode = allows reading while writing (better performance)
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Create all tables
db.exec(`
  -- Raw, immutable log of EVERY event received (before any processing)
  -- We never delete from this table — it's our audit trail
  CREATE TABLE IF NOT EXISTS raw_events (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    received_at TEXT    NOT NULL DEFAULT (datetime('now')),
    source      TEXT,
    raw_payload TEXT    NOT NULL
  );

  -- Normalized, clean, deduplicated events
  -- idempotency_key has a UNIQUE constraint — this is how we prevent duplicates
  -- If the same key is inserted twice, SQLite silently ignores the second one
  CREATE TABLE IF NOT EXISTS normalized_events (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    idempotency_key  TEXT    NOT NULL UNIQUE,
    client_id        TEXT    NOT NULL,
    metric           TEXT    NOT NULL,
    amount           REAL    NOT NULL,
    event_timestamp  TEXT    NOT NULL,
    processed_at     TEXT    NOT NULL DEFAULT (datetime('now')),
    raw_event_id     INTEGER REFERENCES raw_events(id)
  );

  -- Events that failed validation or normalization
  CREATE TABLE IF NOT EXISTS failed_events (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    received_at TEXT    NOT NULL DEFAULT (datetime('now')),
    source      TEXT,
    raw_payload TEXT    NOT NULL,
    reason      TEXT    NOT NULL
  );

  -- Indexes for fast filtering by client and time
  CREATE INDEX IF NOT EXISTS idx_client ON normalized_events(client_id);
  CREATE INDEX IF NOT EXISTS idx_ts     ON normalized_events(event_timestamp);
`);

module.exports = db;