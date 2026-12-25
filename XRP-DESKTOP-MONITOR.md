# XRP desktop background research and maintenance team

Scope: root `index.html` (XRP desktop). The XRP mobile and Bitcoin pages, existing desktop models, and settlement archive workflow are unchanged. This monitor is deterministic research software, not nine independent AI services. It neither trades nor self-modifies. The supervisor combines data readiness, does not synthesize a settlement forecast, and has no deployment permissions.

## Always-running local engine

Prerequisites: Python 3.10 or newer, an awake computer, an internet connection, and a personal-use permission review for the public data sources. The engine uses no API keys, paid service, remote port, or external Python dependency. It polls Coinbase Exchange XRP-USD trades (2 s), book (10 s), closed 5m candles (60 s), and Kalshi public KXXRP15M market metadata (10 s) and finalized outcomes (60 s). These are target intervals, not measured latency or continuous tick capture. Requests run independently; network failure, stale data, missing candles, overlap gaps, ambiguous contract identity, or no complete 60 s flow window produce WAIT. Coinbase spot is not the settlement index.

1. Download this repository (Code → Download ZIP) from the selected revision and extract the folder.
2. In a terminal opened inside that folder, run `python xrp_desktop_engine.py` (on systems with `python3`, use that instead).
3. Open `http://127.0.0.1:17353/` on that computer, expand **Background research team**. The existing GitHub Pages desktop page can also opt into connecting to the loopback engine using the same panel, subject to browser local-network policy. If the browser blocks it, the local address is the supported path.
4. Leave the process and computer running. Closing the website does not stop collection. Ctrl+C stops it. Sleep, shutdown, network disconnects, or stopping the process interrupt collection. Automatic startup on reboot has not been installed.
5. Default local journal: `~/.xrp-oracle/desktop-monitor.sqlite3`. Use `--journal /path/to/file.sqlite3` to select another local file. Do not upload the database or open an internet-facing port. The API only exposes current status and the aggregate journal counts over loopback; it does not serve arbitrary files, credentials, or order endpoints.

The local journal captures 10, 6, 5, 3, 2 and 1 minute checkpoints from first observed active markets. A missing elapsed checkpoint within an observed round is stored as MISSED, not filled with hindsight. Rounds completely missed while the computer is down are not reconstructed. Final results are matched only by exact ticker, close time and target. Matched counts include WAIT/MISSED; they are not accuracy or profit metrics. No official settlement value is inferred from spot.

## Responsibility split

| Role | Local engine | Repository check |
|---|---|---|
| Data | Trade continuity, freshness, book | Validation, gaps, duplicates and stale spot |
| Chart | Closed consecutive 5m EMA structure | No incomplete or invented bars |
| Momentum | 60s aggressive flow, CVD, acceleration | Maker-side inversion and window coverage |
| Pattern | Prior closed range and wick/close distinction | Breakout and rejection fixtures |
| Reversal | Pressure-and-price early warning | Missing-data and flip fixtures |
| Settlement | Active unambiguous contract identity and final result | Wrong ticker, expired and non-final results |
| Research | Immutable local checkpoints and outcome matching | Hindsight, duplicates, persistence and conflicts |
| Design | Existing dashboard, optional status panel | Script syntax and UI behavior tests |
| Testing | Independent QA, not an added market vote | Full offline suite |
| Supervisor | Fail-closed readiness; no forced prediction | Requires all specialist jobs to pass |

The maintenance workflow is read-only and is configured to run on relevant commits, pull requests, on demand and hourly from the default branch. A scheduled run also checks the published desktop page contains the monitor panel. It cannot run the market collector continuously, install anything on your computer, or make unattended code changes. Only reviewed changes should reach main. Repository notifications remain governed by GitHub account settings; no separate email delivery is configured here.

## Verification

From the repository root:
- `python -m unittest discover -s tests -p test_xrp_desktop_engine.py -v`
- `python tests/check_xrp_desktop_ui.py`
- `node --test tests/xrp-desktop-monitor.test.cjs`

Fixture-only validation includes separate polling while no browser is open, local API stale heartbeat/HTTP access controls, no look-ahead, source identity and closed range checks. Public API live connectivity, exact delivery latency, actual desktop browser layout, long-running stability and forecast usefulness are not established by these tests.

No change to existing entry, calibration, forecast, mobile or Bitcoin logic. No automatic orders and no guaranteed improvement. Review the current Coinbase and Kalshi data terms before running unattended; no public redistribution is part of this service.
