# XRP 15-minute settlement: equality, rounding, and near-target risk

## Official result

The [8:30 p.m. ET](https://api.elections.kalshi.com/trade-api/v2/markets/KXXRP15M-26DEC132030-30) and [8:45 p.m. ET](https://api.elections.kalshi.com/trade-api/v2/markets/KXXRP15M-26DEC132045-45) December 13 rounds closed at 6:30 and 6:45 p.m. Arizona (01:30 and 01:45 UTC on December 14). Both official records say `floor_strike: 0.7855`, `expiration_value: "0.7855"`, `strike_type: "greater_or_equal"`, `result: "yes"`, `status: "finalized"`, and `custom_strike.round_digits: "4"`. Both are verified matches to the described result; the public records do not identify a particular customer's order.

The exact market rules specify that the closing benchmark average must be at least the opening benchmark average. UP/YES includes equality; DOWN/NO requires strictly below. There is no automatic push for an official tie in this contract. This is specific to this contract wording, not a universal rule for price markets.

[Kalshi's crypto explanation](https://help.kalshi.com/en/articles/13823838-crypto-markets) describes comparing the minute before close with the minute before open. The exact market's secondary rules specify averaging 60 XRPUSDRTI observations and rounding the result to four decimal places, not averaging pre-rounded individual numbers or trading volume. For the 01:45 UTC close, the two one-minute windows are 01:29:00–01:29:59 and 01:44:00–01:44:59 UTC. The [CF Benchmarks XRP/USD RTI](https://www.cfbenchmarks.com/data/indices/XRPUSD_RTI) aggregates constituent exchanges' order-book data and is not a Coinbase, Kraken, or Bitstamp last trade or an average of those exchanges' closes. The exchange API confirms the official values at the published precision. We did not obtain the underlying 60 observations, unrounded means, or an official exact-halfway rounding convention. [Kalshi's CF API documentation](https://docs.kalshi.com/cfbenchmarks/rest-passthrough) describes entitlement. A rounded spot quote looking equal on screen is not, by itself, an official tie.

## What real prices did

For the 01:45 UTC tie, last candle fully available at the one-minute checkpoint (opening at 01:43 UTC) versus the final one-minute candle (opening at 01:44 UTC):

| XRP/USD venue | 01:43 candle close | 01:44 candle close |
|---|---:|---:|
| Coinbase | $0.78560 | $0.78510 |
| Kraken | $0.78544 | $0.78524 |
| Bitstamp | $0.78534 | $0.78555 |

Sources: [Coinbase candles](https://api.exchange.coinbase.com/products/XRP-USD/candles?granularity=60&start=2026-12-14T01%3A43%3A00Z&end=2026-12-14T01%3A45%3A00Z), [Kraken OHLC API](https://docs.kraken.com/api/docs/rest-api/get-ohlc-data/) (row 1797212640, now subject to API retention), and [Bitstamp OHLC](https://www.bitstamp.net/api/v2/ohlc/xrpusd/?step=60&limit=3&start=1797212580&end=1797212700). Kraken's final-minute trade-volume-weighted average was $0.78552 (10 trades); its last trade was $0.78524. Neither value is the CF mean. Exchanges disagreed across the strike before the close; an exchange-only DOWN at either moment would not have correctly described the official tie. Other venue data can expose uncertainty, not override the settlement source.

## Historical diagnostic, not prospective testing

Matched the repository's [Kalshi result archive](../research-data/settlements.json) to 88 rounds with both Coinbase and Bitstamp XRP/USD 1-minute candles, for closes after 00:00 UTC Dec 10 through 00:00 UTC Dec 11, 2026. At each lead, use the last fully closed 1-minute candle ending at that checkpoint. No fills for missing candles. The test warning uses `abs(candle close - strike) <= max($0.0001, candle high - low)`. Remaining rows are outside that retrospective band; equal exchange candle closes have no directional score. This is an OHLC proxy for the browser's rolling trade-based warning, not an exact replay of it. Same round can appear at multiple leads.

| Minutes before close | Opposite Coinbase/Bitstamp price sides | Coinbase warning count | Bitstamp warning count |
|---:|---:|---:|---:|
| 10 | 3 / 88 | 25 | 22 |
| 5 | 6 / 88 | 29 | 20 |
| 3 | 4 / 88 | 17 | 25 |
| 1 | 1 / 88 | 14 | 18 |
| 0 (after completed final-minute candle) | 4 / 88 | 22 | 21 |

At 1 minute, the Coinbase price-side comparison missed **3/11** directional observations inside the band vs **1/74** outside it; Bitstamp missed **4/17** inside vs **1/70** outside. Three Coinbase and one Bitstamp flagged equality observations were unscored. Outside the band is not a guarantee: at 5 minutes, Coinbase missed 12/59 and Bitstamp 16/68 even outside it. These are descriptive comparisons on one day's matched archive with no prediction or returns claim, no reliable estimated threshold, and zero prospective rounds added. Reproduce with `python3 research/xrp-settlement-candle-audit.py` (public candle feeds; historical response can change).

## Oracle audit and branch scope

The current public Terminal price-side panel is a comparison of the typed or exchange price with the target, not a settlement label. “At target” is correct for a spot observation; treating that label as a push or as settlement is wrong. The older desktop `settlement()` function approximates path/average with exchange spot and incomplete-minute fallback. It does not reconstruct the CF average. The paper scorer already uses separately verified official labels rather than creating an outcome from spot. The branch now checks an optional published official value against the recorded label (using exact decimal >= for XRP); contradictions or invalid values stay unscored and old records are not rewritten. The separate exact-minute audit helper refuses missing seconds, mismatched source and unexplained midpoint rounding; it ships with no RTI feed or credentials.

The research detector displays **TOO CLOSE TO CALL** if a fresh Kraken trade is within one four-decimal tick or within the observed 60-second trade range, whichever is wider. The range only applies when the subscription covers the full window and there are at least 10 trades; that is a quality guard, not proof the market was fully sampled. The one-tick floor still applies with limited context. Stale data suppresses the numeric warning and the spot row. Close-to-target warning suppresses the agreement badge, not the raw price-side, order flow, or price history. It is an abstention cue, not a third settlement outcome.

Test separately from any future live rollout. Open questions: prospective coverage and false alarms by 10/5/3/1-minute horizon, local range vs venue-disagreement warning, drift between proxy and CF RTI, and live iPhone/browser validation. No public Pages or deployed detector changes in this branch update.
