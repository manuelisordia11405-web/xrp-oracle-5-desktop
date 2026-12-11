CREATE TABLE IF NOT EXISTS prediction_events (
  event_key TEXT PRIMARY KEY, scope TEXT NOT NULL, market_id TEXT NOT NULL, close_ms INTEGER NOT NULL,
  model_version TEXT NOT NULL, event_id TEXT NOT NULL, source_received_ms INTEGER, eval_ms INTEGER NOT NULL,
  state_json TEXT NOT NULL CHECK(json_valid(state_json)), prior_event_key TEXT REFERENCES prediction_events(event_key),
  UNIQUE(scope,market_id,close_ms,model_version,event_id),
  CHECK(scope IN ('exchange_proxy','kalshi_official')),
  CHECK(eval_ms < close_ms),
  CHECK(source_received_ms IS NULL OR source_received_ms<=eval_ms)
);
CREATE INDEX IF NOT EXISTS prediction_events_group ON prediction_events(scope,market_id,close_ms,model_version,eval_ms);
CREATE TABLE IF NOT EXISTS prediction_event_receipts (
  event_key TEXT PRIMARY KEY REFERENCES prediction_events(event_key),
  commit_ms INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS prediction_event_receipts_gate BEFORE INSERT ON prediction_event_receipts
WHEN NOT EXISTS (
  SELECT 1 FROM prediction_events e
  WHERE e.event_key=NEW.event_key AND NEW.commit_ms>=e.eval_ms AND NEW.commit_ms<=e.eval_ms+2000 AND NEW.commit_ms<e.close_ms
  AND e.prior_event_key IS (
    SELECT p.event_key FROM prediction_events p JOIN prediction_event_receipts q USING(event_key)
    WHERE p.scope=e.scope AND p.market_id=e.market_id AND p.close_ms=e.close_ms AND p.model_version=e.model_version
    ORDER BY q.commit_ms DESC LIMIT 1
  )
  AND NOT EXISTS (
    SELECT 1 FROM prediction_events p JOIN prediction_event_receipts q USING(event_key)
    WHERE p.event_key=e.prior_event_key
    AND (q.commit_ms>=NEW.commit_ms OR p.eval_ms>=e.eval_ms OR p.state_json=e.state_json)
  )
)
BEGIN SELECT RAISE(ABORT,'invalid or nonprospective prediction receipt'); END;
CREATE TRIGGER IF NOT EXISTS prediction_events_no_update BEFORE UPDATE ON prediction_events
BEGIN SELECT RAISE(ABORT,'prediction events are append-only'); END;
CREATE TRIGGER IF NOT EXISTS prediction_events_no_delete BEFORE DELETE ON prediction_events
BEGIN SELECT RAISE(ABORT,'prediction events are append-only'); END;
CREATE TRIGGER IF NOT EXISTS prediction_event_receipts_no_update BEFORE UPDATE ON prediction_event_receipts
BEGIN SELECT RAISE(ABORT,'prediction event receipts are append-only'); END;
CREATE TRIGGER IF NOT EXISTS prediction_event_receipts_no_delete BEFORE DELETE ON prediction_event_receipts
BEGIN SELECT RAISE(ABORT,'prediction event receipts are append-only'); END;

CREATE VIEW IF NOT EXISTS qualified_prediction_events AS
SELECT e.*,r.commit_ms,CASE WHEN e.prior_event_key IS NULL THEN 1 ELSE 0 END AS is_initial_state,
CASE WHEN json_extract(e.state_json,'$.noSignal')=0 AND NOT EXISTS (
  SELECT 1 FROM prediction_events p JOIN prediction_event_receipts q USING(event_key)
  WHERE p.scope=e.scope AND p.market_id=e.market_id AND p.close_ms=e.close_ms AND p.model_version=e.model_version
    AND q.commit_ms<r.commit_ms AND json_extract(p.state_json,'$.noSignal')=0
) THEN 1 ELSE 0 END AS is_first_call
FROM prediction_events e JOIN prediction_event_receipts r USING(event_key);
