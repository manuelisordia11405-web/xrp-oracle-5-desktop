-- Read-only paper recorder health. Times are UTC. Use a bounded trailing 3h window.
-- Start checking two minutes after the last possible observed cutoff. A missing
-- minute is missing evidence, not proof of a particular network failure.
WITH RECURSIVE bounds AS (
  SELECT (CAST(unixepoch('now') AS INTEGER)/60)*60000-120000 AS last_ms
), expected(minute_ms) AS (
  SELECT last_ms-179*60000 FROM bounds
  UNION ALL SELECT minute_ms+60000 FROM expected,bounds WHERE minute_ms<last_ms
), inspected AS (
  SELECT e.minute_ms, t.received_ms, t.contiguous,
    CASE WHEN t.minute_ms IS NULL THEN 'MISSING_BATCH'
         WHEN t.contiguous<>1 THEN 'GAPPED_TRADE_SEQUENCE'
         WHEN t.received_ms>e.minute_ms THEN 'ARRIVED_AFTER_CUTOFF'
         WHEN t.received_ms<e.minute_ms-10000 THEN 'OUTSIDE_CAPTURE_WINDOW'
         ELSE 'BOUNDED_BATCH_RECORDED' END AS tape_status
  FROM expected e LEFT JOIN tape_batches t ON t.minute_ms=e.minute_ms
), checkpoints AS (
  SELECT minute_ms,(900000-minute_ms%900000)/60000 AS horizon
    FROM expected WHERE (900000-minute_ms%900000)/60000 IN (5,3,1)
), cold AS (
  SELECT c.minute_ms,c.horizon,COUNT(a.due_ms) AS attempts,
         COUNT(CASE WHEN a.status='MISSED_CUTOFF' THEN 1 END) AS missed,
         COUNT(CASE WHEN a.status='WRITE_FINISHED_AFTER_CUTOFF' THEN 1 END) AS late
  FROM checkpoints c LEFT JOIN attempts a ON a.due_ms=c.minute_ms AND a.horizon=c.horizon
  GROUP BY c.minute_ms,c.horizon
)
SELECT i.minute_ms, datetime(i.minute_ms/1000,'unixepoch') AS cutoff_utc,
       i.tape_status,c.horizon,c.attempts,c.missed,c.late
FROM inspected i LEFT JOIN cold c ON c.minute_ms=i.minute_ms
ORDER BY i.minute_ms DESC;
