CREATE TABLE IF NOT EXISTS paper_checkpoints (
 id INTEGER PRIMARY KEY, market_id TEXT NOT NULL, close_ms INTEGER NOT NULL,
 due_ms INTEGER NOT NULL CHECK(due_ms<close_ms), target REAL NOT NULL CHECK(target>0),
 evaluated_ms INTEGER NOT NULL CHECK(evaluated_ms<=due_ms), write_started_ms INTEGER NOT NULL,
 direction TEXT NOT NULL CHECK(direction IN ('UP','DOWN','NO_CALL')),
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 UNIQUE(market_id,close_ms,due_ms)
);
CREATE TABLE IF NOT EXISTS paper_checkpoint_receipts (
 checkpoint_id INTEGER PRIMARY KEY REFERENCES paper_checkpoints(id),
 acknowledged_ms INTEGER NOT NULL, payload_sha256 TEXT NOT NULL CHECK(length(payload_sha256)=64)
);
CREATE TABLE IF NOT EXISTS paper_reported_outcomes (
 market_id TEXT NOT NULL, close_ms INTEGER NOT NULL, target REAL NOT NULL CHECK(target>0),
 captured_ms INTEGER NOT NULL CHECK(captured_ms>=close_ms),
 result TEXT NOT NULL CHECK(result IN ('UP','DOWN','VOID')),
 source TEXT NOT NULL CHECK(source='USER_REPORTED'),
 reference TEXT NOT NULL, settlement_price REAL CHECK(settlement_price IS NULL OR settlement_price>0),
 PRIMARY KEY(market_id,close_ms)
);
CREATE TRIGGER IF NOT EXISTS paper_receipt_bounds BEFORE INSERT ON paper_checkpoint_receipts
WHEN NOT EXISTS(SELECT 1 FROM paper_checkpoints c WHERE c.id=NEW.checkpoint_id
  AND NEW.acknowledged_ms BETWEEN c.write_started_ms AND c.due_ms)
BEGIN SELECT RAISE(ABORT,'receipt must match a saved checkpoint and be on time'); END;
CREATE TRIGGER IF NOT EXISTS paper_checkpoint_consistent_target BEFORE INSERT ON paper_checkpoints
WHEN EXISTS(SELECT 1 FROM paper_checkpoints p WHERE p.market_id=NEW.market_id AND p.close_ms=NEW.close_ms AND p.target<>NEW.target)
BEGIN SELECT RAISE(ABORT,'target is immutable for this round'); END;
CREATE TRIGGER IF NOT EXISTS paper_outcome_matching_round BEFORE INSERT ON paper_reported_outcomes
WHEN NOT EXISTS(SELECT 1 FROM paper_checkpoints p WHERE p.market_id=NEW.market_id AND p.close_ms=NEW.close_ms AND p.target=NEW.target)
BEGIN SELECT RAISE(ABORT,'outcome requires an exact recorded round'); END;
CREATE TRIGGER IF NOT EXISTS paper_checkpoints_no_update BEFORE UPDATE ON paper_checkpoints BEGIN SELECT RAISE(ABORT,'paper ledger is append-only'); END;
CREATE TRIGGER IF NOT EXISTS paper_checkpoints_no_delete BEFORE DELETE ON paper_checkpoints BEGIN SELECT RAISE(ABORT,'paper ledger is append-only'); END;
CREATE TRIGGER IF NOT EXISTS paper_checkpoint_receipts_no_update BEFORE UPDATE ON paper_checkpoint_receipts BEGIN SELECT RAISE(ABORT,'paper ledger is append-only'); END;
CREATE TRIGGER IF NOT EXISTS paper_checkpoint_receipts_no_delete BEFORE DELETE ON paper_checkpoint_receipts BEGIN SELECT RAISE(ABORT,'paper ledger is append-only'); END;
CREATE TRIGGER IF NOT EXISTS paper_reported_outcomes_no_update BEFORE UPDATE ON paper_reported_outcomes BEGIN SELECT RAISE(ABORT,'paper ledger is append-only'); END;
CREATE TRIGGER IF NOT EXISTS paper_reported_outcomes_no_delete BEFORE DELETE ON paper_reported_outcomes BEGIN SELECT RAISE(ABORT,'paper ledger is append-only'); END;
