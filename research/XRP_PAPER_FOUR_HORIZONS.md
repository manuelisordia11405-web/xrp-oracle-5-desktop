# XRP paper study: four horizons

Research branch only. This software reads public XRP/USD trade and order-book data; it does not place orders, connect to Kalshi user accounts, change the live Terminal, or produce calibrated confidence percentages.

## Locked protocol

* Before the desired checkpoint, register the exact manual target, UTC close and timestamp in the local target registry. If the target, timely write, or fresh pre-cutoff price is missing, or if price equals the target, record no call. Never retroactively make a missed checkpoint live.
* At 10, 5, 3 and 1 minute(s) before close, save pre-cutoff trades and validated book, price-to-target gap, one-minute OHLC, momentum, executed buy/sell volume, pressure change, signal label and both clocks. An accepted slot requires a local commit receipt at most 250 ms after the nominal mark. Same-clock milliseconds are not a guarantee of upstream exchange completeness.
* The fixed directional paper call is the price side. Label it aligned only if the last three fully observed one-minute closes moved twice in the call direction and that side initiated at least 60% of the previous minute's volume on ten or more trades. Otherwise it is baseline-only. This is an agreement label, not a probability or a guaranteed edge. Record top-ten book imbalance separately.
* Exploratory pressure reversal: a flip from at least 60% on one side to at least 60% on the other across two complete one-minute bins (ten or more executions each), now opposite the baseline. Freeze this challenger before the result. Score it against the baseline on exactly the same eligible disagreements. It forecasts the opposite side at settlement, not necessarily the time of an intraround reversal. Separately, for path research compare time of pressure flag with the first fresh later trade on the opposite side of target; require a complete post-flag tape and censor gaps or unsettled cases. Do not count explorations derived after outcomes as prospective challengers.
* Review exact contract ticker, exact decimal strike, close and official settlement direction from an authorized source; record provenance and verification time. Do not replace settlement with a broker alert, user text, or Kraken spot. The score adapter accepts only records labeled officially verified by the trusted operator. A public URL alone does not verify a result.
* Keep raw data, targets, outcome evidence and SQLite backups private. Hold calls in an append-only table with separate write receipts, add outcome rows later, and export/backup with SQLite's online backup API. A missed slot counts against coverage, never as a loss or a win. Replays never count; four checkpoints in one market count as one unique round. Track complete four-checkpoint rounds separately. Report accuracy per horizon and indicator with denominators and same-row baseline comparison, and keep an append-only table of each adjudicated decision. Indicators are not separate independent observations.
* The goal is 500 unique officially verified paper rounds. Before interpreting an accuracy difference, keep a stable rule version, separate the confirmation cohort from the baseline coverage, and report uncertainty across rounds, not across four highly correlated calls from each round.

## Bounded research runner

Node 24 with built-in SQLite. Create a private SQLite registry containing `registered_targets(close_utc,cutoff_utc,target,received_utc,registered_utc,source_ref,research_mode)`; the runner binds by close_utc formatted `YYYY-MM-DDTHH:MM:SS+00:00` and checks registration time at each slot. Run once with a private new file and an explicit stop epoch in milliseconds:

```sh
umask 077
node research/xrp-paper-horizons-collector.mjs /private/new-pilot.sqlite STOP_EPOCH_MS ws /private/registry.sqlite
node --test research/xrp-paper-price-action.test.mjs research/xrp-paper-study-score.test.mjs research/xrp-paper-horizons-rule.test.mjs
```

The runner only writes local paper records. It does not provision persistent hosting or settlement access. Preserve checkpoint JSON and paper acknowledgments verbatim; before scoring adapt each private live row to the scorer's documented fields and independently supply the official market identity. Missing or contested identities remain unverified.
