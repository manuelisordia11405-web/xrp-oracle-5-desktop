-- The old attempts.written_ms is the write START timestamp, not a database receipt.
CREATE TABLE IF NOT EXISTS attempt_acknowledgments (
  due_ms INTEGER NOT NULL, lane TEXT NOT NULL, market_id TEXT NOT NULL,
  attempt_started_ms INTEGER NOT NULL, db_acknowledged_ms INTEGER NOT NULL,
  attempt_status TEXT NOT NULL,
  CHECK (db_acknowledged_ms >= attempt_started_ms),
  PRIMARY KEY (due_ms,lane,market_id),
  FOREIGN KEY (due_ms,lane,market_id) REFERENCES attempts(due_ms,lane,market_id)
);
CREATE TRIGGER IF NOT EXISTS attempt_ack_matches_insert
BEFORE INSERT ON attempt_acknowledgments WHEN NOT EXISTS (
  SELECT 1 FROM attempts a
  WHERE a.due_ms=NEW.due_ms AND a.lane=NEW.lane AND a.market_id=NEW.market_id
    AND a.written_ms=NEW.attempt_started_ms AND a.status=NEW.attempt_status
)
BEGIN SELECT RAISE(ABORT, 'attempt acknowledgment does not match original row'); END;
CREATE TRIGGER IF NOT EXISTS attempt_ack_no_update BEFORE UPDATE ON attempt_acknowledgments
BEGIN SELECT RAISE(ABORT, 'attempt acknowledgment is append-only'); END;
CREATE TRIGGER IF NOT EXISTS attempt_ack_no_delete BEFORE DELETE ON attempt_acknowledgments
BEGIN SELECT RAISE(ABORT, 'attempt acknowledgment is append-only'); END;
CREATE VIEW IF NOT EXISTS attempt_timing_audit AS
SELECT a.due_ms,a.lane,a.market_id,a.horizon,a.status,
       a.written_ms AS started_ms,r.db_acknowledged_ms,
       CASE
         WHEN a.status='MISSED_CUTOFF' OR a.written_ms>a.due_ms THEN 'MISSED_CUTOFF'
         WHEN r.db_acknowledged_ms IS NULL THEN 'ACK_MISSING'
         WHEN r.db_acknowledged_ms>a.due_ms THEN 'ACK_AFTER_CUTOFF'
         ELSE 'ACK_ON_TIME'
       END AS timing_evidence
FROM attempts a
LEFT JOIN attempt_acknowledgments r
 ON r.due_ms=a.due_ms AND r.lane=a.lane AND r.market_id=a.market_id
 AND r.attempt_started_ms=a.written_ms AND r.attempt_status=a.status;
