# Reference dashboard verification
See [blueprint](xrp-dashboard-technical-blueprint.md), [data permissions](permissions-review.md), and [safeguards checklist](analyst-implementation-checklist.md).

## Verified in a browser
- The reference desktop structure has a round strip, chart, pressure/reversal column, metrics column, Analyst and evidence/health panels. There is no phone mockup, live badge, demo figures, win rate, or calibrated confidence.
- A synthetic 660-row XRP/USD fixture drove the actual CSV upload control, not a mocked DOM. The one-minute chart drew 11 candle and volume pairs; the five-minute view drew three. The test observed a rendered VWAP overlay, 600 XRP in the last 60 seconds, 25%/75% executed volume split, and a non-official 60-second replay proxy. Clear removed the replay metrics. None of this is an XRP market observation or prediction result.
- With the pure calculation tests, a missing one-second observation withheld both the 60-second average and realized volatility. Manual Quick Entry displayed a one-display-tick caution and no settlement call.
- The account-private preview is separate from production. The latest build does not fetch any external market data. There is no prospective outcome recorder deployed from this dashboard. Physical iPhone audio and feature verification are still outstanding.

## Live-data boundary
- [Gemini XRP/USD](https://developer.gemini.com/trading/rest-api/market-data/list-symbols) is a candidate for narrow personal spot analysis under the [Gemini Market Data Agreement](https://www.gemini.com/legal/market-data-agreement). The full hosted-display scope, fees, and use in a settlement-related workflow were not cleared. No connection or contacts.
- [Coin Metrics Community](https://kb.talostrading.com/coinmetrics/packages/coin-metrics-community-data) is a potential narrowly scoped noncommercial reference source, not an executed trade tape. It cannot power aggressor-side volume, venue candles, or the official benchmark. No connection.
- XRP/RLUSD on-chain trades are not XRP/USD cash trades and must not be substituted for a Kalshi settlement input. No connection.
- Official outcome label rights remain separate from trade display and still gate validation, backtesting, and automated accuracy. No release of forecast/reversal claims from fixture tests.
