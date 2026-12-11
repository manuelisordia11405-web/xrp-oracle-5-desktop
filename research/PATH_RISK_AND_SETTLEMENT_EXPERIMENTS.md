# XRP Oracle paper research: path risk, settlement, and venue confirmation

Status: independent experimental design, not the competitor's implementation, not a live prediction or evidence of XRP accuracy. No changes to Pages, deployments, paid services, or evaluation data. This entry extends [the experiment log](FORECAST_LEDGER_EXPERIMENTS.md).

## Freeze the questions before collecting a score

| Target | Definition |
|---|---|
| Future touch | First at-or-through strike on the named proxy tape after the checkpoint and before expiry, approached from the checkpoint side. Flag an exact-at-strike start separately. A prior touch and a future touch are different fields. Count non-touch only with sufficient path coverage. |
| Settlement direction | Apply the relevant official series rules (ticker, source, averaging windows, strike, rounding, ties) to official results. Store a separate labeled spot/composite proxy; never score a proxy forecast as an official Kalshi forecast. |
| Reversal | Price path reverses the pre-checkpoint trend by a predeclared excursion from a running extreme, sustained for a fixed confirmation window. Freeze thresholds on development data only; a flat/missing pre-trend is not eligible. Maintain provisional threshold time and confirmation time. |
| Side flip | First sustained move to the other side of the strike after the checkpoint; do not conflate with reversal, transient touch, finish on opposite side, or a change in model direction. Model-direction changes are separately logged. |
| Settlement distribution | Distribution of the exact endpoint or closing-window average named by the target definition. Report median and central 50%/80%/95% *prediction* intervals, not confidence intervals for the mean. A sequence of pointwise intervals is not a simultaneous path envelope. |

[Kalshi's crypto-market explanation](https://help.kalshi.com/en/articles/13823838-crypto-markets) distinguishes index averages from spot ticks and makes the exact contract terms controlling.

## Benchmarks and challengers

1. Use the same checkpoints (5, 3 and 1 minutes) and freeze the five-minute analysis as primary. Compare target-side, training-only base rate, existing Oracle where genuine as-of inputs are available, and a zero-drift price/path benchmark with volatility estimated only from pre-cutoff data. Use a smoothed distance-to-noise baseline for probability comparisons; hard target side remains the direction benchmark.
2. Start with a shared price-path model (zero-drift Brownian/log-price as a sanity baseline, then heavy-tailed or block-resampled paths with trailing realized volatility as candidates). Simulate the actual averaging window and add any already-observed portion known at the cutoff rather than replacing it with future samples. Path samples give both terminal and first-passage predictions and preserve logical constraints. Do not assume Gaussian tails describe XRP. Compare with distinct regularized logistic models for terminal and path events or a discrete-time event hazard for first flip; learn any momentum/liquidity effects only from data. A separate classifier need not be an independent data source. On the same continuous proxy path, when ending across a strike implies touching it, check that crossing odds are not lower than opposite-endpoint odds. This constraint does not automatically apply to differently sourced official labels.
3. Compare an empirical/quantile-return distribution with the parametric baseline; assess calibration on its own chronological block and freeze all choices before untouched evaluation. Consider [conformalized quantile regression](https://proceedings.neurips.cc/paper_files/paper/2019/hash/5103c3584b063c431bd1268e9b5e76fb-Abstract.html), but do not claim its exchangeable-sample guarantee under serial dependence or regime shift. Report coverage *and* width/interval score, conditional bias and undercoverage by volatility and horizon; use Brier, log loss and reliability bins for probabilities and [CRPS or interval score](https://sites.stat.washington.edu/raftery/Research/PDF/Gneiting2007jasa.pdf) for the distribution. Report accuracy, NO SIGNAL and missing slots separately (including matched-coverage and fallback comparisons). Show false alarms, misses, signed warning lead and median/quantiles for early warnings; missing path labels stay unscored. Block-bootstrap paired differences by time and report multiple unseen periods. No test-set tuning.
4. With applicable permissions and fresh quotes, compare model vs quote midpoint on the same ticker, checkpoint and eventual official outcome; record bid, ask, sizes, spread, receive/event timestamp where supplied, and quote age. Kalshi's [bid-only API](https://docs.kalshi.com/api-reference/market/get-market-orderbook) implies a YES ask of 1 minus the best NO bid. A bid/ask interval is a market-implied reference, not a known true probability; missing, one-sided, crossed, stale and pre-specified wide books are ineligible. Do not fill missing quotes with mids from later in the round or compare contract quotes against exchange proxy labels.

## Price index and flow are separate experiments

* Use a preregistered median of three eligible XRP/USD spot mids as a simple composite baseline. Require fresh uncrossed as-of books with both event and collector receipt time no later than cutoff. If two venues remain, require a preregistered agreement tolerance and tag this explicitly; one becomes a separate venue-only forecast, not a composite. Save membership, ages, spread, weights, dispersion, and quality. Compare single versus composite on identical rounds and outcome definitions; do not call this the official [CF XRP real-time index](https://www.cfbenchmarks.com/data/indices/XRPUSD_RTI). [Coin Metrics reference-rate methods](https://github.com/coinmetrics/product-docs/blob/master/docs/market-data/reference-rates-overview/reference_rate.md) provide additional robust benchmark designs.
* Executed flow is `(aggressor buy USD − aggressor sell USD) / total classified USD`, measured per venue over synchronized receive-safe windows; missing or zero denominator is not balanced flow. Use normalized medians or venue breadth and keep disagreements; equalize or cap weights before testing. Resting book depth, book imbalance, and event-based OFI are different features. Compare price only, price + executed flow, price + book data, and combined; ablate one venue at a time. Price jumps on one feed and synchronized trades across feeds are different hypotheses, not independent votes. [Cont, Kukanov & Stoikov](https://arxiv.org/abs/1011.6402) motivates supply/demand imbalance tests, but its equity result does not establish leading XRP reversal signals. Displayed liquidity disappearing does not establish either aggressive consumption or spoofing.
* [Coinbase Exchange trade side](https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-trades) is maker side (invert); [Kraken v2 trade side](https://docs.kraken.com/api/docs/websocket-v2/trade/) is taker side; [Kraken book checksum](https://docs.kraken.com/exchange/guides/websockets/book-checksum-v2) verifies top ten levels, not full depth; [Bitstamp gap recovery](https://www.bitstamp.net/api/#order-event-data-for-gap-recovery) requires authentication. Never treat reconstructed unknown sign, missed updates or reconnect warmup as real neutral observations. Existing [Coinbase market-data terms](https://www.coinbase.com/legal/market_data) restrict ML/benchmark and distribution without permission. No eligibility inference from public endpoint access. Community XRP reference prices are price-only; research flow features require a permitted monitored feed.

## Recorder and prospective gate

Seal the first on-time prediction per market/model/label, including NO SIGNAL. Maintain immutable fixed checkpoint rows and append-only change events with server receipt and calculation time, input cutoff, event time, model version, forecast, reason, quality and sequence. Preserve same-time reference odds optionally as independent observations keyed to ticker/source. Do not let retries overwrite initial calls, synthesize backdated publishes, or start evaluation from a changing model. Data-quality/recovery validation and one complete off-device round must pass before the 500 prospective rounds start.

## E · Synthetic mechanics check (300,000 paths; no market data)

Zero-drift unit-horizon Brownian paths with five fixed strike distances 0.25, 0.5, 1, 1.5 and 2 standard deviations, exact Brownian-bridge touch sampling (no grid misses). At a one-standard-deviation distance, the [reflection principle](https://ocw.mit.edu/courses/18-642-topics-in-mathematics-with-applications-in-finance-fall-2024/mit18_642_f24_lec14_1.pdf#page=38) gives 31.73% probability of a touch and 15.87% probability of ending on the far side. Across the five distances, the simulation gave touch Brier 0.154396, endpoint Brier 0.134359, and **endpoint Brier 0.191702 when incorrectly using touch odds**. A central nominal 90% endpoint band covered 89.97%; shrinking its width to 70% of the correct width covered only 74.96%. A 90% band using the correct variance of the full-window average achieved 89.93% coverage. These checks verify mechanics under the assumed process, not fit, calibration, or uplift on XRP.

Reproduce with Python 3 standard library:

```python
import math
import random

rng = random.Random(17)
n = 300_000
dists = (.25, .5, 1, 1.5, 2)
q = 1.644853626951
totals = [0.0] * 6
for i in range(n):
    a = dists[i % len(dists)]
    x = rng.gauss(0, 1)
    u = rng.random()
    avg = .5 * x + math.sqrt(1 / 12) * rng.gauss(0, 1)
    end = x >= a
    touch = end or u < math.exp(-2 * a * (a - x))
    pt = math.erfc(a / math.sqrt(2))
    pe = pt / 2
    measurements = ((pt - touch)**2, (pe - end)**2, (pt - end)**2,
                    abs(x) <= q, abs(x) <= .7 * q,
                    abs(avg) <= q / math.sqrt(3))
    for j, value in enumerate(measurements):
        totals[j] += value
print([round(t / n, 6) for t in totals])
```

## Ledger audit and release gate

Existing `forecast-ledger.mjs` and `0001_forecasts.sql` seal one immutable row per scope, market, close and horizon (5/3/1). They do not provide a continuous initial-call/revision stream. The current Worker records `WRITE_FINISHED_AFTER_CUTOFF` as a separate attempt after inserting a row, but `scoreLedger` does not consume this marker; its row observation time does not prove durability. **Exclude late or missing write acknowledgements before prospective scoring.** Next step: hash the canonical checkpoint payload, bind an independent durable-write acknowledgement to its key/hash, enforce its pre-cutoff timestamp in the evaluator, fail closed on late/missing/conflicting records and test process loss between insert and acknowledgement. Preserve first published state (including NO SIGNAL), first eligible directional call, timestamped model changes, and fixed checkpoints as distinct facts. No code for that change is represented as shipped in this note. Do not start prospective scoring until the recorder and this gate are validated.
