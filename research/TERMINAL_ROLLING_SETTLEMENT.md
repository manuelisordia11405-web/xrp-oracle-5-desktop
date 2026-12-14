# Rolling 60-second XRP settlement estimate: research only

## What the prototype shows

In [the research detector](terminal-live-kraken-preview.html), start the live feeds at least one minute early and enter the market target. The panel shows the fresh trading price and its venue, entered target, rolling 60-second **spot estimate**, signed differences (current minus target, average minus target, and current minus average), latest completed Kraken candle body, time window, and contributing exchange averages. It prefers a fresh Kraken trade, then the freshest available trade from a remaining venue. A spot trade older than 15 seconds cannot be the current read. The panel does not record, submit, or score trades.

The estimate uses XRP/USD executed trades from [Coinbase Exchange](https://help.coinbase.com/en/developer-platform/websocket-feeds/exchange), [Kraken](https://docs.kraken.com/api/docs/websocket-v2/trade/), and [Bitstamp](https://www.bitstamp.net/websocket/v2/). At each of the last 60 completed second boundaries, take each eligible venue's last trade strictly before that boundary; never carry it more than 30 seconds. The same basket must be usable for the full minute, with at least two independent venues. Take the cross-venue median at each second (the midpoint for two), then the arithmetic mean of the 60 medians. No weighting by fill size, no USDT, and no future fills. The preview uses public sockets, resets coverage on interruptions, filters by pair and freshness, checks dropped Coinbase matches using trade IDs and heartbeats, and clears quotes when the tab is hidden or stopped. Exchange timestamps and known connection checks are not proof of a lossless stream. A missing venue is excluded, not replaced with its earlier price indefinitely.

Warnings are separate observations:
- **Too close to call:** distance to target is no greater than $0.00010. This is a research floor, not a calibrated safety interval.
- **Trade/average conflict:** fresh spot and estimate are on opposite sides of target.
- **Candle/average conflict:** the latest completed Kraken candle body (close minus open) points against the estimate's side of the target. A flat candle is not directional.
- **Venue split:** eligible venue means span or touch the target. Show both this and any other warning, without turning alerts into odds.

This rolling minute moves with the clock. Until the settlement minute actually ends, it is not a measurement of that full minute. Kalshi uses the [CF Benchmarks XRP/USD order-book index](https://www.cfbenchmarks.com/data/indices/XRPUSD_RTI), not these exchange trades. Ordinarily the [15-minute contract](https://help.kalshi.com/en/articles/13823838-crypto-markets) compares the opening and closing minute index averages; the [exact market](https://api.elections.kalshi.com/trade-api/v2/markets/KXXRP15M-26DEC132045-45) specifies equal-or-above and final rounding. We did not obtain its underlying index samples. No settlement accuracy, confidence percentage, or profitability claim.

## Real trade replay

Pulled 25 contiguous finalized KXXRP15M contracts ending 2026-12-13 19:45 UTC through 2026-12-14 01:45 UTC from [Kalshi's public market API](https://api.elections.kalshi.com/trade-api/v2/markets?series_ticker=KXXRP15M&min_close_ts=1797191100&max_close_ts=1797212700&limit=100). Verified exact 900-second market windows and published outcomes. Matched public exchange prints by timestamps. No lookahead in exchange event time: close-endpoint trades are excluded; at -60s, later trades are excluded. Raw data arrival times and socket availability in the past are unknown. The at-close comparison is diagnostic, not a prediction entered before close. Venue freshness gates excluded missing/thin windows rather than filling them across gaps.

| Checkpoint | Sufficient venues | Rolling proxy matched | Same-cohort current spot matched | Near warning | Any warning |
|---|---:|---:|---:|---:|---:|
| One minute before close | 22 / 25 | 22 / 22 | 20 / 22 | 1 | 11 |
| At close, retrospective | 21 / 25 | 20 / 21 | 18 / 21 | 2 | 14 |

The comparison assigns an exact price/strike tie to UP for evaluation only (one spot tie at close); the interface says at target, not that such a trade determines settlement. Four windows at close and three at -60s had only one eligible venue, so no estimate. One close error was unflagged. This is one six-hour block selected for the reported tie, not independent prospective validation or an accuracy guarantee. Do not count it toward the prospective ledger.

- **Dec. 13, 6:45 p.m. Arizona:** target $0.7855, official UP. At close: Kraken spot **$0.78524**, rolling proxy **$0.7855070833** from Coinbase/Kraken. It flagged near target, opposing spot and candle, and a split in venue means. Bitstamp was excluded by the 30-second carry limit.
- **Dec. 13, 6:30 p.m. Arizona:** same target and official UP. At close: proxy **$0.7853668333** from Coinbase/Bitstamp. It leaned below and **did not warn**. This is evidence against treating the warning band as a guarantee.

## How often the last candle disagreed

For the 25-round cohort: compare the final 1-minute candle body sign with official settlement UP/DOWN, excluding flats and missing windows from the direction denominator. Kraken disagreed **17/24** (1 flat), Coinbase **17/20** (5 flat), and Bitstamp **13/18** (5 flat, 2 missing). Kraken's last available candle pointed against the estimate in 13 covered close windows and 10 covered one-minute-before-close windows; this comparison is not itself a result label.

To see whether the candle mismatch was specific to this block, a separate real OHLC diagnostic matched 88 archived Kalshi rounds over Dec. 10 UTC. Coinbase disagreed **45/79** nonflat candles (9 flat); Bitstamp **38/79** (6 flat, 3 without positive-volume candles). Do not pool venues as independent rounds. A candle's color measures movement from its own open, not whether the official minute mean beats the contract strike.

## Reproduce and verify

- Summaries and per-round decisions: [replay results](terminal-rolling-replay-results.json). No raw trade archive is committed.
- With Node and Python plus curl, capture just the original windows privately: `python3 research/terminal-rolling-replay-fetch.py > /tmp/xrp-rolling-capture.json`. This uses public Coinbase and Kraken time bounds, rejects a truncated response, and checks coverage of Bitstamp's rolling one-day endpoint. Retention changes; rerunning later may reduce coverage or fail. Use `node research/terminal-rolling-replay.mjs /tmp/xrp-rolling-capture.json` to run the same estimate/warning helpers as the browser. Historical receipt timestamps are set to event time only to make this retrospective comparison; they are not timing proof.
- For the separate archived candle-only diagnostic: `python3 research/terminal-final-candle-ohlc.py`.
- Run `node --test research/*.test.mjs` for computation, feed adapters and page-level tests, including conflict/near warnings, exact window edges, stale/insufficient data, reconnect and reset behavior.
- An 85-second public WebSocket probe received all three XRP/USD feeds and produced complete two- and three-venue estimates using the same adapters. The software suite passed 203 tests. This was not a measurement of long-run feed uptime.
- Production site and deployment are unchanged. Validate actual iPhone behavior and a larger held-out, prospectively recorded sample before considering rollout.
