# Kraken XRP/USD ten-minute capture (isolated paper research)

A supervised installation can run this process without a browser tab. It uses only documented public Kraken XRP/USD market-data endpoints. No credentials, order endpoints, Kalshi feed, or target required for this collector-only probe. No raw market logs should be committed to GitHub.

Run Node 24 with SQLite support and curl available. Give the recorder a **new private path on persistent disk** and an explicit stop timestamp (epoch milliseconds, bounded to 25 hours from now). The process keeps one public trade WebSocket open and samples a five-level REST depth snapshot approximately every ten seconds. It stops polling a denied book endpoint, backs off when rate-limited, and records transport failures; it does not use a different route on a denial. Use according to the applicable endpoint and account terms.

    umask 077
    node research/xrp-kraken-10m-capture.mjs /private/path/xrp.sqlite STOP_UTC_MS

Trade timestamps are exchange-reported; receipt timestamps and checkpoint evaluated times are recorder UTC wall clock. Synchronize the host clock. At each UTC quarter-hour plus five minutes, the recorder freezes input **strictly received and exchange-timestamped before** the cutoff. Fresh trade age limit is 15 s; book receipt and HTTP Date age limits at the mark are 20 s. The local process writes the inputs snapshot at the checkpoint and then records an observed commit timestamp in a separate transaction; this is not a write before the evaluation timestamp. Flag missing or late receipts, missing inputs, short warm-up, and feed discontinuities in research. Each missing minute or pressure window remains unknown; it is not a zero. The final minute amongst the five is built from the strictly pre-cutoff received trades, not a retrospectively finalized OHLC item. Flow uses trade aggressor side, order books use displayed liquidity; never substitute one for the other.

This probe does not take a manually entered target, compute settlement probabilities, or score outcomes. Those belong in the separate prediction ledger. Kraken prices are not the official settlement index. Keep collecting raw telemetry through the mark and keep later observations separate from the frozen checkpoint. First-shown checkpoint rows are immutable within the schema. Preserve the database with SQLite’s backup API, not by copying a WAL-mode main file while running. The bounded recorder does not itself provision hosting or prove restarts across devices.

Validation: `node --test research/xrp-kraken-10m-capture.test.mjs`. Synthetic tests are not a live trial.

## Transport comparison

Optional final CLI argument `ws` puts trades and a depth-10 L2 subscription on a single Kraken connection; `rest` retains the REST snapshot control. Use a separate private SQLite path for each probe, or separately account for sessions and source mode. WebSocket depth uses the exchange's published [CRC32 procedure](https://docs.kraken.com/exchange/guides/websockets/book-checksum-v2), preserves decimal lexemes, applies updates in message order, trims to ten levels, and stores at most one summary every 800 ms. A bad checksum or transport close invalidates old book data; this bounded pilot will not restart book synchronization from unverified updates. A deliberate fresh subscription is required to recover an invalid book.

December 11 19:05 UTC trade/REST pilot: the archive shows 73 trades in the partial warm-up, the last one received 330 ms before the checkpoint. Evaluation started 2 ms after the mark and the SQLite write was observed 3 ms after it. The book field was null because no eligible recent REST snapshot survived the freshness rule. The missing earlier history stayed null. This is a data-only test, not a forecast or an outcome, and demonstrates why successful spot capture cannot imply successful depth collection.
