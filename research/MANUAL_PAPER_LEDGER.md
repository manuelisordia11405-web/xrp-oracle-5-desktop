# Private SQLite paper ledger (local prototype)

This is a recorder, not a prediction model, service, live website, or official settlement integration. It opens a new owner-only database, refuses other existing database types, never posts trades, and does not contact any API. It does not log a screenshot's selected side as an outcome. Use a stable exact market ID, close and numerical target; an amended target cannot overwrite the old round.

## Integration

Import `openManualPaperLedger(databasePath)` from `manual-paper-ledger.mjs` in a trusted evaluator/scheduler. The SQLite DB path should be on private persistent storage, not Git. Install all three files together next to `forecast-ledger.mjs` on Node 22.13+ (built-in SQLite). No npm dependencies.

- At the configured UTC epoch-millisecond cutoff, call `captureCheckpoint({marketId,target,closeMs,dueMs,evaluatedMs,call,reason,probUp,modelVersion,indicators})`. Allowed calls: `UP`, `DOWN`, `NO_CALL`. Use the exact same evaluator version on NO CALL when known for fair coverage grouping. NO CALL has a required reason and null probability. It is not a loss or win. Direction must match probability and requires a fresh positive `spotPrice`. Do not pass fabricated, user-entered, reconstructed, or provider-indicative prices as eligible spot quotes. This code validates timestamp order/freshness, not upstream source authenticity.
- Indicators are a finite-value map such as `spotPrice: {value,source,observedMs,receivedMs}`. Log separately timestamped pressure, momentum, volatility, or liquidity only if actually observed; omit unavailable inputs. The evaluator owns feature freshness beyond the spot baseline. `source` must be a short provenance label. Do not store API tokens, raw private screenshots, balances, or positions.
- The evaluator timestamp may be no earlier than 10 seconds before cutoff and may not be from the future. The process captures SQLite response time only after the first write; no eligible receipt if ACK is after cutoff. A saved row without receipt is retained but excluded. No retry or later import can backfill proof. A fully missing launch is not NO CALL; detect it against the schedule separately.
- After close, call `recordOutcome({marketId,target,closeMs,result,reference,settlementPrice})` with the exact round. Result is `UP`, `DOWN`, or `VOID`. `settlementPrice` is optional and remains user-reported, not a source of inferred results. Use an opaque private provenance reference, not full user content or a token. This is deliberately a `USER_REPORTED` lane; it cannot establish official outcomes. A contradictory later outcome is flagged and not overwritten. If there is a human transcription mistake, exclude that round in your separate review; no in-place correction path is provided.
- `scorecard()` groups checkpoints by lead time and model version. It reports coverage, scoreable counts, direction accuracy and Brier loss only where a valid on-time receipt and a later manual outcome exist. On identical usable calls with a non-tied spot value, it compares the model to the hard spot-versus-target baseline and reports the coin-flip Brier reference. It does not claim verified market accuracy. Counts are checkpoints, not unique original 15-minute rounds across horizons.

CLI entry point, accepting JSON on stdin for capture or manual outcome:
```sh
node research/manual-paper-ledger.mjs capture /private/path/paper.sqlite < /private/checkpoint.json
node research/manual-paper-ledger.mjs outcome /private/path/paper.sqlite < /private/outcome.json
node research/manual-paper-ledger.mjs scorecard /private/path/paper.sqlite
node research/manual-paper-ledger.mjs inspect /private/path/paper.sqlite
node --test research/manual-paper-ledger.test.mjs
```

Run a persistent scheduler and permitted collector separately. The file only provides durable local capture when those components call it. This branch does not activate anything on its own or alter the hosted Worker.
