# XRP Oracle — master project record

Last reviewed: December 9, 2026, 7:18 PM Arizona (MST).
This is a consolidated technical summary of the recovered project discussions, not a verbatim transcript. Keep this file current when reviewing changes; GitHub is the primary source of truth.

## Objective and constraints
Research XRP 15-minute Kalshi settlement outcomes using public/free data. Show an understandable experimental UP/DOWN display, distinguish spot direction from contract settlement, detect early movement and stale/conflicting data, and prioritize independently verified accuracy over additional versions or indicators. 90% is an aspirational research target, not an established win rate. No automated trading; paper testing only until evidence supports any model claim. Preserve V15.2 as the main baseline; do not promote experimental code simply because synthetic tests pass. Do not rely on Colab or paid subscriptions.

## Links
- Main dashboard: https://manuelisordia11405-web.github.io/xrp-oracle-5-desktop/
- Research dashboard: https://manuelisordia11405-web.github.io/xrp-oracle-5-desktop/research.html
- Main source: https://github.com/manuelisordia11405-web/xrp-oracle-5-desktop/tree/main
- Independent-feed experiment: https://github.com/manuelisordia11405-web/xrp-oracle-5-desktop/tree/research/v16-independent-feed
- Historical outcomes: research-data/settlements.json

## Recovered project history
- Dec 5–6: dashboard iterations V9–V12 explored order flow, candles, momentum, multiple horizons, buyer/seller imbalance, early warnings, probability and paper simulations. Simulation is not real-market accuracy.
- Dec 7: V13 real outcome replay/connection research; V14 independent browser mode and manual target/expiration/results fallback when Kalshi was unavailable in the browser. V14.0.1 addressed screen/journal forecast mismatch; prior review reported simulated checkpoint tests, not verified live performance.
- Dec 8–9: explored independent free feeds, server-side data collection, automatic settlement collection, and continuous learning. Historical archive and research dashboard added. V15.1 diagnostic safeguards; V15.2 restored experimental UP/DOWN percentages, freshness checks and NO SIGNAL/NO TRADE protection. User decision: freeze V15.2 and prioritize evidence.
- Dec 9: V16 independent-feed branch uses Coinbase/Kraken and experimental 15-minute rollover from a manual initial target; prior review reported 15/15 synthetic tests. Exchange proxy rollover/last-minute averages are not verified Kalshi targets or official settlement. Live behavior and predictive performance remain unverified.

## Verified repository status at review
- Public repository, default branch main. Main index.html title is XRP Oracle 15.2 Research Display. Separate research/v16-independent-feed branch exists.
- Latest pre-documentation data commit b4e6067d797610079ccbe42c854e370f627b6fc9 (Dec 9, 5:43:37 PM MST) updated research-data/settlements.json from 692 to 697 records, zero rejected in that batch, most recent archived close 5:30 PM MST. Source in file: public Kalshi markets endpoint, KXXRP15M. This verifies the committed data change, not independent confirmation of every outcome or continuous workflow uptime.
- Previous refresh commits: 4:15 PM, 2:44 PM, 1:32 PM MST on Dec 9.
- Workflow run lookup for the latest data commit returned no matching scheduled runs; this does not prove failure or success. Live Pages browser connectivity, persistent forecast collection and real accuracy remain unverified.
- Public archive: historical outcomes alone cannot show forecast accuracy or train an order-flow model without timestamp-matched pre-close features.

## Research approach and open work
1. Prefer public official Kalshi market metadata/outcomes (no browser dependency for collection) and free Coinbase/Kraken XRP feeds. Authenticated streaming, exact index access, rate limits and browser connectivity require separate verification. Do not equate an exchange spot proxy with official contract settlement.
2. Collect timestamped features and immutable predictions before settlement at fixed checkpoints (e.g. 14, 10, 5 and 2 minutes remaining); attach actual ticker, target, expiry, source/freshness, model version and official result later. Record missed signals and false predictions.
3. Build chronological train/validation/test splits without future leakage; compare against majority and simple target-distance baselines and market midpoint where available. Track accuracy with numerator/denominator, coverage, Brier score, calibration, uncertainty, and failure cases; if prices are available, evaluate net paper P/L after fees.
4. Diagnose why UP signals lose: target distance vs spot direction, last-minute reversals, stale/conflicting feeds, correlated indicators, wrong contract/expiry and settlement-index mismatch. These are hypotheses until logs prove them.
5. Validate persistent prospective logging and live exchange/settlement connections before claiming self-learning. Keep baseline frozen; compare any candidate using the same unseen data and promote only if measurable improvement is demonstrated.
6. Existing hourly reliability review should use this record and repository evidence, distinguish new commits from prior findings, and report blockers rather than invent progress.

## Reporting format
Arizona timestamp; main and experimental branch status; latest data commit and archive count; newly scored prospective forecasts (if any); accuracy/coverage/calibration; actual tests run; unresolved blockers; next concrete research task. No new version just to create activity.

## Change log
- Dec 9, 2026: consolidated recovered technical discussions and verified repository status in this file. Documentation only; no intentional change to dashboard, model, collector, or deployment configuration.


## December 25, 2026 — XRP desktop background research team (staged)
- Scope: root index.html only; XRP mobile and Bitcoin files unchanged. Existing desktop models and entry/forecast rules unchanged.
- Added a local, read-only Python research engine (seven market/research roles plus supervisor), optional desktop status connector, private SQLite checkpoint journal and independent scheduled GitHub maintenance roles (nine scoped checks plus supervisor). No automatic code edits, orders, paid subscriptions, or notifications configured. The original historical archive workflow remains intact.
- Validation: 24 Python fixtures (including background operation without a browser, freshness, persistence, checkpoint identity and exact finalized-outcome matching), 3 status-client tests, inline/external JS syntax and desktop ID checks passed locally. All 8 uploaded file blob hashes matched the tested source. Browser visual verification was blocked by missing Chromium executable. Live network and long-running performance unverified. GitHub Actions run 51801256738 completed: nine specialist jobs and supervisor gate all passed; scheduled runs activate only if merged to main. User computer has not yet been configured to run the local engine.
- Next: review draft PR #5, then start the engine on the user's awake computer and validate a full live 15-minute round before treating it as operational. See XRP-DESKTOP-MONITOR.md.
