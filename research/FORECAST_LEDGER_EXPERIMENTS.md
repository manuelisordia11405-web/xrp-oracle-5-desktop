# XRP Oracle paper research experiment log

All commits in this branch are research-only. Oracle percentages are not verified probabilities; Coinbase price direction is not Kalshi settlement. Never infer manipulation from transient order-book activity.

## 2026-12-11 UTC — Initial evidence and working code

| Experiment | Result | Limit / next experiment |
|---|---|---|
| E01 · Existing V15 engine with all secondary features zero. Synthetic strike 0.7800, 55 s left, sigma 0.0001. | 0.7806 => 97.34% UP; 0.7800 => 50.00% UP; 0.7794 => 2.65% UP. All three report WAIT / final-minute samples not integrated. | The target-distance-to-uncertainty ratio can generate extreme swings without any flow change. These inputs establish mechanics, not frequency on real data. UI branch commit 5f4ad25 masks the score under NO SIGNAL and leaves research data intact. |
| E02 · Public Coinbase Exchange XRP-USD trades and 60-second OHLC (HTTPS from cloud shell). | HTTP 200 both; newest 500 trades spanned 03:20:51.940–03:29:07.197 UTC, no trade-ID gaps or time reversals in that batch. 350 distinct candles, 21:37 UTC Dec 10 to 03:26 UTC Dec 11, no missing minute inside sample. | One reachable pull proves neither continuous coverage nor future Cloudflare connectivity. Candle OHLC cannot determine the order of intrabar crossings or aggressor pressure. Do not use this sample for such claims. |
| E03 · Chronological Coinbase candle smoke test, not Oracle. | 12 train, 1 round embargo, 8 test. Target-side calls 7/8, 7/8 and 8/8 at 5, 3 and 1 minute lead. Brier for hard target-side predictions 0.125, 0.125, 0; training base-rate Brier 0.2153 each. | Small, single time block. Too few rounds for an edge, reliable calibration, regimes, or reversal lead. Freeze this as a smoke test, do not tune to it. |
| E04 · Core, collector, model benchmark and display verification. | 17 Node checks passed; GitHub Actions also reported success for commit 4503fbd. Separate synthetic UI check hides 97% during NO SIGNAL. SQLite applied all three migrations. Reversal labels also tested independently. | Simulations only; no witnessed Cloudflare database write or automatic live research collection. Staged collector refuses to invent a server Oracle probability; exact model parity is pending. |
| E05 · Free hosting. | Staged a Cloudflare Workers Cron + D1 configuration and research-branch CI. | Not deployed. Measure real scheduling delays, skipped runs, pre-cutoff writes, CPU and storage in the research runtime before relying on it. An entirely skipped cron job is currently a missing expected slot, not a captured NO SIGNAL. GitHub Actions is suitable for testing, not exact timestamps. |

Reproduce E02 with GET `https://api.exchange.coinbase.com/products/XRP-USD/trades?limit=500` and `https://api.exchange.coinbase.com/products/XRP-USD/candles?granularity=60`. These are rolling responses, not archived fixtures. E03 uses only completed contiguous 15-minute blocks: first candle open as proxy target, final candle close as label, the last fully closed preceding candle at each cutoff as predictor. Skip ties and incomplete blocks. Formula: training YES frequency estimated on earliest 60%, skip one full round, score remaining rounds paired. For E04 run `node --test research/*.test.mjs`.

## Frozen research order and negative results

1. **Verify collection first.** Compare a sealed 5/3/1-minute paper record with its later observation. Track missing versus no-signal versus a forecast. Add signed warning lead from actual recorded timestamp to first eligible crossing; 30 seconds–5 minutes lead is separate from other early, late, or coincident warnings. Mark incomplete tapes unscored. Reproduce stale feed and hidden tab independently on desktop/mobile before changing the site.
2. **Test the existing warning first, not its best historical screenshots.** Tape scope, threshold, direction, event start, maximum allowed gap and trackable denominators must be fixed before scoring. Keep first warning and first crossing per round/event in addition to per-horizon summaries. Stratify spreads/freshness/volatility/trend/liquidity using conditions known by cutoff; report small groups without overinterpreting.
3. **Research hypotheses to test, not copy.** [Cont, Kukanov & Stoikov](https://arxiv.org/abs/1011.6402) motivate book event imbalance vs trade volume; [Gould & Bonart](https://arxiv.org/abs/1512.03492) study next-tick queue imbalance. Neither establishes a 30-second–5-minute XRP effect. Compare aggressor trade pressure alone vs incremental spread/depth/cancellations and price-response/absorption; require healthy sequence. Coinbase [trades documentation](https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-trades) shows that REST trade side is maker side. Verify WebSocket semantics separately before parity comparison. A large quote vanishing is not proof of intent.
4. **Only after prospective or adequately timestamped data.** Compare no-reversal, class-rate, target-side and existing Oracle where parity is verified; then logistic + separate calibration, gradient-boosted trees, random forest, time-series and adaptive alternatives separately. Chronological, purged train/calibration/holdout, one frozen score per round and horizon. Log ablations, features, sample coverage, false alarms, misses, Brier, uncertainty and signed lead. Do not reuse holdout to select parameters.
5. **Known dead ends.** No need to retry blocked live Kalshi access. Archive outcomes do not supply pre-close inputs and cannot backfill a forecast. Hourly/delayed GitHub jobs cannot serve as the 5/3/1 clock. No result from a simulated or manually labeled round should be called verified Kalshi accuracy.

## External comparison: Bitcoin Edge 15-Min

[Provider's public scorecard](https://predictionmarketspicks.com/tools/bitcoin-edge-15m) reports that its BTC fair-value model beat the same-time market quote by Brier score in zero of ten eligible time-remaining buckets. Its hourly momentum strategy is separate, and its current version reports a negative after-fee paper result on 57 fills. These are provider-reported BTC results, not independently reproduced and not evidence for XRP.

Pre-register three-minute XRP momentum direction as a separate continuation comparator when observations cover the full lookback without gaps. Fix checkpoint and sample selection before scoring it on the same rounds as target-side and base-rate baselines. Do not transfer the site's BTC thresholds, quote filters, stake sizing, or exclusions to XRP. A same-time official market quote can join later as its own benchmark only if prospectively recorded for an exact known contract. Price movement, market quote, and model output should have distinct labels; a failed benchmark gate cannot be presented as a valid forecast.

## External source triage: Bot for Kalshi tools

[Scanner](https://www.botforkalshi.com/tools/kalshi-today) renders the same public Kalshi feed and showed a 429 on the inspected refresh. No complete timestamped XRP tape or validation study was verified; do not use as a substitute data feed or renew blocked Kalshi retries. [Provider's July correction](https://www.botforkalshi.com/blog/kalshi-copy-trading) withdrew NO-side notional/VWAP because it used the complementary YES price. Add a taker-side notional fixture if official contract-flow data ever becomes independently available: 100 NO at 20 cents contributes $20 to NO regardless of the 80-cent YES complement. Use actual side price from the documented feed; keep executed contract flow and Coinbase aggressor flow as separate features and never infer identity, intent, or predictive edge from size. This is a test specification, not a newly validated signal.

## External comparison: LaunchPoly directory / SpectralEdge

[LaunchPoly](https://launchpoly.com/best/best-kalshi-trading-bots-tools) ranks tools by user votes, not verified accuracy. Of the listings, [SpectralEdge's developer docs](https://spectralbot.cotes.ai/docs/) explicitly cover KXXRP15M and expose graded history, but every route requires an active trial or subscription. [Provider's headline](https://spectralbot.cotes.ai/) describes BTC first-signal accuracy, not XRP at our 5/3/1 lead times. No prospective XRP ledger or like-for-like results verified. Do not adopt as a free source. Retain the evaluation rule: report first warnings per round separately from checkpoint snapshots, with all eligible rounds as the coverage denominator, exact horizon/asset, calibration and same-time baseline.

## Phase 2 — Frozen engine attribution and verification (2026-12-11 UTC)

**Controlled inputs, not market results.** Exchange-proxy mode; strike $0.7800; sigma 0.0001. At the strike start all directional features at zero. Change each feature alone from 0 to +1 and report the change in raw UP percentage points; use the same frozen browser formula throughout.

| Input | 5 min | 3 min | 1 min |
|---|---:|---:|---:|
| 30-second momentum | +0.92 | +0.77 | +0.49 |
| 120-second momentum | +0.98 | +0.82 | +0.52 |
| RSI | +0.52 | +0.44 | +0.28 |
| VWAP | +0.59 | +0.49 | +0.31 |
| Aggressor net flow | +0.78 | +0.66 | +0.42 |
| Book imbalance | +0.65 | +0.55 | +0.35 |
| BTC context | +0.44 | +0.37 | +0.24 |
| Move spot $0.0006 above target with other features neutral | +45.65 | +46.50 | +47.31 |

At 3 minutes: moving spot to $0.7806 gives 96.50% raw UP; maximum selling pressure alone lowers it to 96.45%; simultaneously setting all seven indicators maximally against the move lowers it to 96.18%. Guard remains WAIT. Aggressor buying and selling are not independent features: the engine consumes one signed flow imbalance. The published-looking 0.32 strike weight is not its effective probability contribution: raw spot-minus-strike drives both branches, one of which (35% of the mixture) completely ignores the directional inputs. Lower modeled uncertainty magnifies that distance. The values above are example-specific; they are not general feature importance or real-world predictive evidence. Actual incremental value requires paired chronological feature ablations on real witnessed records.

- **Formula parity:** source fingerprint and full-output equality on 524 deterministic/random fixtures. Replay adapter also checks browser-shaped diagnostic rows to distinguish numeric parity from guard-only matches. No verified production export was available for a witnessed browser-to-worker row. Exact formula parity does not prove parity for market inputs, features, configuration or collection time.
- **Calibration candidate:** fixed, versioned odds-calibration research module; earlier resolved calibration rows cannot see holdout outcomes. Requires 200 earlier and 100 holdout labeled examples per source/time bucket. No real fit/effect established. Score against same-time target side on exactly the same rows, never inferred live.
- **Cloud:** independently checked SQLite migration/immutability and one usable Coinbase response. No authenticated Cloudflare runtime or D1 binding was available; config still uses a dummy database ID, and Wrangler package retrieval timed out in the tested environment. No hosted recorder started. No prospective rounds are verified yet. Count at least 500 *unique* completed prospective paper rounds, not checkpoints or retrospective candles, once a research-only runtime is provisioned. At most 96 distinct 15-minute rounds/day, so 500 needs at least 5 days 5 hours with full coverage.
