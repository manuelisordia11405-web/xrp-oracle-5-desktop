CREATE TABLE IF NOT EXISTS attempts (due_ms INTEGER NOT NULL, lane TEXT NOT NULL, market_id TEXT NOT NULL, horizon INTEGER NOT NULL, written_ms INTEGER NOT NULL, status TEXT NOT NULL, PRIMARY KEY(due_ms,lane,market_id));
CREATE TABLE IF NOT EXISTS proxy_targets (close_ms INTEGER PRIMARY KEY, target REAL NOT NULL CHECK(target>0), seen_ms INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS official_inputs (ticker TEXT PRIMARY KEY, close_ms INTEGER NOT NULL, target REAL NOT NULL CHECK(target>0), seen_ms INTEGER NOT NULL CHECK(seen_ms<close_ms));
CREATE INDEX IF NOT EXISTS official_inputs_close ON official_inputs(close_ms);
CREATE TABLE IF NOT EXISTS tape_batches (minute_ms INTEGER PRIMARY KEY, received_ms INTEGER NOT NULL, contiguous INTEGER NOT NULL, trades_json TEXT NOT NULL);
