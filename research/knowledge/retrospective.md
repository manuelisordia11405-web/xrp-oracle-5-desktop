# Retrospective: what the XRP Oracle got wrong

## The central mistake

**We knew before the December tie that Coinbase spot and Kalshi settlement were different. We did not make that distinction a release and scoring requirement.** The Nov. 20 project conversation identified the CF source and warned that prediction history was being scored against Coinbase spot, not verified settlement. An accessible Dec. 6 discussion explicitly described the minute before open and the minute before close, not the final XRP candle. Later work verified the exact equal-or-above comparator and four-place rule and retrieved a matching official tie. Those later details matter, but the underlying mismatch was an old unresolved issue, not a new discovery.

We also knew by November that hitting the winning side is not the same as earning money after paying the ask, fees, and slippage. A fee/EV control or paper-fill label did not solve that missing validation. Repeating the issue in December without a durable test record was a process failure.

## Project lineage and implementation

See the [detailed early timeline](early-project-history.md) and [source corrections](early-source-corrections.md). The earliest identifiable project conversation in the reviewed corpus was Oct. 9; the visible desktop Git history starts Nov. 15. Dates for inaccessible, deleted, or expired material are not invented.

| Phase | What was delivered or investigated | What the evidence supports |
|---|---|---|
| October to early November | BTC discussion and chart approaches eventually informed the dual-venue Oracle concept. | Context; no proof of XRP model accuracy. |
| November early XRP series | Desktop/mobile chart iterations, order book, opposing pressures, candle latency, voice/alerts and reset behavior; version branch/fallback and V8.0 restoration. | UI and file/source delivery in accessible records. Connection, runtime integrity, and official outcome calibration were not interchangeable. |
| November price-action and execution research | Wick rejection, engulfing, order flow, fake breakouts, entry/risk, fee/ask, thresholds, source comparison; V6/V10-related views and delivery. | Many syntax checks and reported use. Benchmark identity, live data availability and archival proof were not enforced as prerequisites. |
| Early December notebooks and V9–V15 | Colab, synthetic scenarios, trade/decision research, slot gates, confidence display and manual targets. | Engineering usefulness only where tests say so. Some impressive headline percentages were selected synthetic scenarios or spot proxies, not expected Kalshi accuracy. |
| Dec. 9–12 ledger/paper push | Exact checkpoint receipts, known warm-up gaps, source-quality experiments, outcome matching, replay protections, off-device Cron attempt. | Local and fixture engineering measurement; Cloudflare scheduled pilot missed all three callbacks/writes. No audited 500-round prospective portfolio. |
| Dec. 12–13 public Terminal | Price-position panel, one-shot Bitstamp source, stale manual-price fix, public footprint demo and 20-source page, separate private Kraken detector. | Source/interaction/deployment evidence where stated. The source page is a directory, not 20 connected feeds. The current desktop bytes match V15.3 Research Display, despite earlier records still describing V15.2; no device runtime was certified. Range/absorption watches are not forecasts; stale-watch rollover is open. |
| Dec. 13–14 settlement and warning research | Official tie verification, 22-source incident audit, 60-second spot estimator, strict data gates and fee test. | Strong evidence of proxy limitations. Exact CF inputs remain unavailable. Kept research changes out of public deployment. |

## What failed or was overclaimed

- **Spot proxy promoted in language, not in proof.** Candle color, exchange price side, venue VWAP, average and official payout were not consistently labeled with separate provenance. We counted code behavior as feature readiness in places that lacked feed or mobile verification.
- **Confidence was not calibration.** Distance swamped other V15 inputs in a controlled audit. The formula could barely change under opposing data. No percentage from that display established an official settlement probability. Synthetic replay and selected favorable experiments were not predictive validation.
- **Feature growth outran evidence quality.** We spent time on layouts, voices and more patterns instead of defining an exact labeled benchmark, a proper UTC receipt grid, trustworthy time-of-delivery, persistent data and limits on stale feeds. Pattern shape, a plausible video and a winning hindsight example did not prove incremental value.
- **The data architecture blurred independent and reused evidence.** A TradingView chart and the named underlying exchange are one venue; aggregator domains often reuse the same data. Raw CF history is entitled, but public Kalshi outcomes and quote candles are not the same permission problem.
- **Negative samples were easy to lose.** Recorder gaps, sparse trade windows, NO CALL, old snapshots, unfavorable replays and a missed tie need the same permanent treatment as good examples. The archive has official labels but historically dropped useful rule and final-value evidence. The older Git README/version labels were not a reliable status source.
- **Execution was not tested where it mattered.** A nominal closing direction accuracy can lose money once incomplete quote coverage, ask prices, rounding and slippage enter. Historical candle bars are not guaranteed execution quotes even when their end timestamp is aligned.

## Data rights were also an overlooked requirement

The project had already noted that Coinbase restricts model validation and derived data publication. The expanded December replay did not check for the required permission before using that feed. It was stopped when the issue was confirmed. No new affected data, output metrics, or validated thresholds are republished in this record. Keep historical failures discoverable without treating the old artifacts as permission. See [publication decision](latest-validation.md).

## What is worth keeping

Use source freshness and strike distance as risk information. Keep the same-time latest-price/strike comparison as the required baseline, not a settlement guarantee. Keep 60-second EMA-free time sampling as a diagnostic for spot/average disagreement and drift from the strike, not an official index surrogate. Pressure, wick reclaims, momentum and absorption are separately labeled experiments; none should override the public direction display without incremental held-out evidence and prospective recording. Use the [failure register](failure-register.md) and [experiment records](experiments.json) to stop repeating tests that already rejected a strategy.

**Release decision:** no live site or archive workflow change from the audit. Research-only work continues if an experiment closes a named gap or runs a locked benchmark, not to accumulate new indicators.
