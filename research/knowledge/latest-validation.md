# Latest validation and publication decision

The audit inventoried the one-minute research proxy, a larger trade-based holdout, four-checkpoint candle comparisons, NO CALL and near-strike experiments, executed pressure/velocity, path reversals, false breakout/reentry, directional hybrids and a historical quote/fee sensitivity study. The latest analyses are retrospective. They do not verify the official CF history, establish profitable execution or add a prospective prediction win. No indicator is approved for live promotion.

## Methods kept in the record

- Treat price side, exact event-time rolling spot mean, OHLC4 midpoint and official CF settlement as separate measurements. OHLC4 from four candle fields is not a time-sampled mean.
- Freeze a time-ordered calibration block and later holdout, excluding earlier cases already examined. Evaluate 10, 5, 3 and 1 minutes separately, with complete pre-cutoff bars or eligible fixed-basket samples. Compare on the same eligible rows. Label UTC close snapshots diagnostic, never forecasts. Preserve counts of missing data, exact ties, NO CALL, wrong and correct.
- Test price distance, source disagreement and near strike as abstention/risk signals rather than independent directional votes. Compare candle-body, momentum, trap/reclaim, rolling average and pressure directions on their matched subset. A reversal classifier cannot score after it observes the future move. Count sparse trade bins separately.
- Pair direction results; keep both improvements and regressions. Use paired exact tests and multiple-testing adjustment, plus UTC-day sensitivity because rounds within a day are dependent. Compare on issued-call coverage rather than celebrating a higher percentage after discarding difficult rows.
- Compare hypothetical net outcome at exact-end archived bid/ask quotes with historical fee rounding and adverse-price sensitivity, per horizon. Do not infer fills, executable prices or profit from a high directional hit rate. Quote observations missing on either side are not “free” trades.

## Rights stop

The [Coinbase Market Data Terms](https://www.coinbase.com/legal/market_data) distinguish public availability from permitted uses; the terms restrict model training/validation and public redistribution of derivatives absent written permission. An earlier project note had already captured the restriction. We failed to make it a dataset admission and release gate for the expanded replay. No applicable written permission was located during this audit. Collection was stopped on discovery. New Coinbase-dependent datasets, results, metrics, and model changes are not published by this commit; the register marks the affected experiments and preserves their methods and status. This is a conservative project decision, not a statement that every other feed is licensed or that a private fork solves model-use restrictions.

Before restarting, obtain documented rights for the intended data, processing and output audience, or use a source whose permissions clearly cover the work. The pre-existing GitHub histories are not rewritten or removed by this audit. Neither the live website nor the research preview's running feed behavior was changed by this documentation-only update.
