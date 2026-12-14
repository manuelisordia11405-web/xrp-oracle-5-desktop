# Kalshi XRP 15-minute settlement: known rules and missing evidence

## Source hierarchy

1. Start with the exact [market record](https://api.elections.kalshi.com/trade-api/v2/markets/KXXRP15M-26DEC132045-45), not a screenshot, another venue, a quoted contract percentage or the generic name “up/down.” Verify market ID, both UTC boundaries, XRP index, strike and comparator. The [series metadata](https://external-api.kalshi.com/trade-api/v2/series/KXXRP15M) links the [CRYPTO terms](https://assets.kalshi.com/contract_terms/CRYPTO.pdf) and the [product certification](https://assets.kalshi.com/regulatory/product-certifications/CRYPTO.pdf). Template schedule language does not replace the particular 15-minute listing.
2. The referenced [CF Benchmarks XRP/USD Real-Time Index](https://www.cfbenchmarks.com/data/indices/XRPUSD_RTI) is an order-book benchmark, not a traded last price, candle, trade VWAP, or the daily Reference Rate. [Methodology](https://docs.cfbenchmarks.com/CME%20CF%20Real%20Time%20Indices%20Methodology.pdf) consolidates eligible venue books with filtering, size caps, price/volume depth curves and midpoint weighting. The [XRP constituent table](https://docs.cfbenchmarks.com/CME%20CF%20Constituent%20Exchanges.pdf#page=17) lists Bitstamp, Kraken, LMAX Digital, Coinbase and Crypto.com. Eligibility does not prove every venue was used for every calculation. Do not equate a simple exchange average with CF.
3. The [official crypto guide](https://help.kalshi.com/en/articles/13823838-crypto-markets) and the exact round rules describe simple time sampling of 60 CF index values before the closing boundary versus the opening reference from the preceding 60 seconds before market open. The Dec. 13 listing states final value rounded to the nearest four decimal places and uses **at least**. Equality satisfies YES/UP; NO/DOWN requires a lower official value. Do not average already rounded spot ticks or use trade size as Kalshi’s weights.
4. The [series-linked general terms](https://assets.kalshi.com/contract_terms/CRYPTO.pdf) discuss incomplete/unavailable expiration data, post-expiration revisions, pre-settlement review and rules for an indeterminable expiration. Consult the applicable contract and rulebook for an actual contingency. We do not know whether a fallback, excluded source, repeated index sample, or later administrative correction occurred in a specific round unless the official record documents it. No such fallback was established for either reconstructed tie.

## Exact verified pair

| Market close Arizona / UTC | Official target | Published final | Official result |
|---|---:|---:|---|
| Dec. 13, 6:30 p.m. / Dec. 14, 01:30 UTC ([API](https://external-api.kalshi.com/trade-api/v2/markets/KXXRP15M-26DEC132030-30)) | $0.7855 | $0.7855 | YES / UP |
| Dec. 13, 6:45 p.m. / Dec. 14, 01:45 UTC ([API](https://api.elections.kalshi.com/trade-api/v2/markets/KXXRP15M-26DEC132045-45)) | $0.7855 | $0.7855 | YES / UP |

For the 6:45 close the pre-close interval is [01:44:00, 01:45:00) UTC and its pre-open reference is [01:29:00, 01:30:00) UTC. Six independent USD venues yielded spot prints; five closed below target but four had above-target time-sampled proxy means. The public result follows the rule on the published values. This does **not** independently establish correctness of the unrounded CF inputs.

## What we can and cannot archive

- Public Kalshi metadata and finalized outcomes are accessible, as are applicable quote candles. Quote candles are contract-dollar bid/ask OHLC, not XRP. An exact end timestamp excludes later buckets ([candle API](https://docs.kalshi.com/api-reference/market/get-market-candlesticks)); historical bars do not prove quote age, available depth, or execution.
- [Kalshi's CF passthrough](https://docs.kalshi.com/cfbenchmarks/rest-passthrough) and [CF historical index data](https://docs.cfbenchmarks.com/api/rest/historical-values/) require authentication/entitlement. We could not recover the exact 60 samples in either window. We cannot verify the pre-rounded means, selected subsecond/sample alignment, halfway rounding convention, missing values, or feed/version treatment in those rounds. CF may publish at finer frequency than the 60 prices specified by the contract; do not fill that mapping by assumption.
- The current main-branch result archive is minimal: ticker, close, settlement timestamp, result, strike and strike type. It dropped opening boundary, final value, decimal rule and contract rule text. Preserve those alongside fetch/as-of time and proof in a new revisioned research schema before calling the archive a complete settlement record. Do not overwrite historical outcomes silently.
- For a review, identify the exact ticker and request the 60 timestamped values for each window or an audit trail, both unrounded means, exact sampling/rounding and exceptions. Outside spot charts alone do not establish a settlement error. Do not send a user report or open a case without their instruction.

## Money and model outputs are different

Quote-replay uses the [published fee schedule](https://kalshi.com/docs/kalshi-fee-schedule.pdf), [rounding](https://docs.kalshi.com/getting_started/fee_rounding) and series multiplier, with separate slippage/depth caveats. A last-sale lean, a confidence tile, a correct rounded outcome, an executable contract quote, and net P/L are five different fields. No one is a proxy for the others.
