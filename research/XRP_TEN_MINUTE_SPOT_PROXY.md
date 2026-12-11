# Historical XRP at 10 minutes remaining

**Kraken XRP/USD spot proxy only.** This is a retrospective description of an exchange price series, not a Kalshi settlement prediction, live quote, or executable return. No patterns, signed pressure, order-book features or cross-venue features were used. This isolated branch does not feed the Terminal.

## Reproduce privately

Source: [Kraken's native historical OHLCVT archive](https://support.kraken.com/articles/360047124832-downloadable-historical-ohlcvt-open-high-low-close-volume-trades-data), 2026 Q3, member `XRPUSD_1.csv`, SHA-256 `c68c49abbc565b6f6a1619913508f4194f329b4267b2af4e50d0d4b4475bc45c`. Use the official archive only for permitted private backtesting as described in [the archive reader documentation](XRP_CHART_HISTORY_BENCHMARK.md). Raw data flows in the pipeline, is not included here, and should not be logged or redistributed.

```bash
set -o pipefail
python3 research/xrp-chart-history-kraken-q3.py | node research/xrp-ten-minute-spot-proxy.mjs
```

Add `--coefficients` to the Node command to reproduce train-only logistic intercepts and feature weights privately. They are not published, calibrated as Kalshi probabilities, or configured for the Terminal.

## As-of protocol

- Each observation is one UTC quarter-hour. Define the proxy target as the first candle's opening trade, the proxy outcome as the last candle's close compared with that target, and the decision as exactly five minutes after open (10 minutes remaining).
- Impose a fixed 500 ms completed-bar receipt lag: at +5m, the +5m closing candle is not eligible. The last eligible candle closes at +4m. The record contains archive candle timestamps, not actual source delivery or fill timestamps.
- Require all 31 one-minute bars spanning 16 trailing minutes and the complete round. Do not fill gaps or train on future labels. Exclude outcome ties and give exact cutoff/target-side ties half credit as neutral; no trade is implied. Use July–August 2026 for training and September 2026 for testing, with trailing feature history in each partition.
- Compare fixed opening-target side, prior 3-minute momentum, training class rate, and fixed-penalty logistic fits. Fits use an intercept initialized at zero, 800 batch gradient steps of 0.15 and 0.005 L2 on feature weights only; no tuning on September.
- Features in output weight order (after intercept): distance in log basis points divided by max(1 bp, trailing 19-return RMS volatility), clipped at ±8; distance scaled by 25 bp, clipped ±8; 3-minute and 1-minute log momentum, similarly scaled; trailing volatility, similarly scaled; and log ratio of recent 3-bar to previous 12-bar mean unsigned volume clipped to ±3. The strike-only fit uses the first two, the momentum/volatility model the final four, and the combined model all six. Probability-like values are retrospective logistic output for the proxy only.
- Compare pairs on identical holdout rows, with 2,000 resamples of whole UTC days. Lower Brier is better. A 0/1 directional baseline is not a calibrated probability comparator; use the fitted strike model for probability-score comparison.

## Historical results

130,611 native one-minute spot candles entered the replay, giving 4,198 training and 2,821 holdout rounds. Across both partitions, 1,792 otherwise scheduled rounds were incomplete and 18 closed exactly at target.

| September holdout | Direction accuracy | Brier |
|---|---:|---:|
| Training class rate | 50.51% | 0.25000 |
| Hard target side | 70.77% | 0.29183 |
| Hard 3-minute momentum | 67.67% | 0.32240 |
| Fitted strike distance | 70.76% | 0.19631 |
| Fitted momentum, volatility and unsigned volume | 67.88% | 0.21403 |
| Combined | 70.72% | 0.19644 |

Target side beat hard momentum by 3.10 percentage points (UTC-day bootstrap interval +1.81 to +4.37 points). Adding the candle features to the fitted strike baseline gave no measurable improvement: paired Brier delta +0.00013 (interval −0.00014 to +0.00038). The observed target-side accuracy was 58.42% when within 5 bps of target (713 rounds), and 89.14% at 40+ bps (175 rounds). These bins describe this holdout and are not a live rule, threshold selection, or confidence estimate. There were no prospective rounds, official contract labels, witnessed quote freshness, available odds, fills, or after-fee returns.
