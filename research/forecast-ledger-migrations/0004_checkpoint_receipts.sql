CREATE TABLE IF NOT EXISTS forecast_receipts (
  checkpoint_key TEXT PRIMARY KEY REFERENCES forecasts(checkpoint_key),
  committed_ms INTEGER NOT NULL,
  row_json TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS forecast_receipts_require_exact_checkpoint BEFORE INSERT ON forecast_receipts
WHEN NOT EXISTS (
  SELECT 1 FROM forecasts f WHERE f.checkpoint_key=NEW.checkpoint_key
    AND f.row_json=NEW.row_json AND NEW.committed_ms>=f.observed_ms
    AND NEW.committed_ms<=f.close_ms-f.horizon*60000
)
BEGIN SELECT RAISE(ABORT,'invalid checkpoint receipt'); END;
CREATE TRIGGER IF NOT EXISTS forecast_receipts_no_update BEFORE UPDATE ON forecast_receipts
BEGIN SELECT RAISE(ABORT,'forecast receipts are append-only'); END;
CREATE TRIGGER IF NOT EXISTS forecast_receipts_no_delete BEFORE DELETE ON forecast_receipts
BEGIN SELECT RAISE(ABORT,'forecast receipts are append-only'); END;

CREATE TABLE IF NOT EXISTS forecast_transitions (
  checkpoint_key TEXT PRIMARY KEY REFERENCES forecast_receipts(checkpoint_key),
  scope TEXT NOT NULL,
  market_id TEXT NOT NULL,
  close_ms INTEGER NOT NULL,
  changed_ms INTEGER NOT NULL,
  state_json TEXT NOT NULL,
  prior_checkpoint_key TEXT REFERENCES forecast_transitions(checkpoint_key),
  UNIQUE(scope,market_id,close_ms,changed_ms)
);
CREATE TRIGGER IF NOT EXISTS forecast_transitions_require_exact_receipt BEFORE INSERT ON forecast_transitions
WHEN NOT EXISTS (
  SELECT 1 FROM forecast_receipts r JOIN forecasts f USING(checkpoint_key)
  WHERE r.checkpoint_key=NEW.checkpoint_key AND r.committed_ms=NEW.changed_ms AND f.scope=NEW.scope
    AND f.market_id=NEW.market_id AND f.close_ms=NEW.close_ms
)
OR NOT (
  NEW.prior_checkpoint_key IS (
    SELECT t.checkpoint_key FROM forecast_transitions t
    WHERE t.scope=NEW.scope AND t.market_id=NEW.market_id AND t.close_ms=NEW.close_ms
    ORDER BY t.changed_ms DESC LIMIT 1
  )
)
OR EXISTS (
  SELECT 1 FROM forecast_transitions t WHERE t.checkpoint_key=NEW.prior_checkpoint_key
    AND (t.changed_ms>=NEW.changed_ms OR t.state_json=NEW.state_json)
)
BEGIN SELECT RAISE(ABORT,'invalid forecast transition'); END;
CREATE TRIGGER IF NOT EXISTS forecast_transitions_no_update BEFORE UPDATE ON forecast_transitions
BEGIN SELECT RAISE(ABORT,'forecast transitions are append-only'); END;
CREATE TRIGGER IF NOT EXISTS forecast_transitions_no_delete BEFORE DELETE ON forecast_transitions
BEGIN SELECT RAISE(ABORT,'forecast transitions are append-only'); END;
