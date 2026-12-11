CREATE TABLE IF NOT EXISTS forecasts (
  checkpoint_key TEXT PRIMARY KEY, scope TEXT NOT NULL, market_id TEXT NOT NULL,
  close_ms INTEGER NOT NULL, horizon INTEGER NOT NULL CHECK(horizon IN (5,3,1)),
  observed_ms INTEGER NOT NULL CHECK(observed_ms < close_ms),
  row_json TEXT NOT NULL, UNIQUE(scope,market_id,close_ms,horizon)
);
CREATE TRIGGER IF NOT EXISTS forecasts_no_update BEFORE UPDATE ON forecasts
BEGIN SELECT RAISE(ABORT,'forecast ledger is append-only'); END;
CREATE TRIGGER IF NOT EXISTS forecasts_no_delete BEFORE DELETE ON forecasts
BEGIN SELECT RAISE(ABORT,'forecast ledger is append-only'); END;
