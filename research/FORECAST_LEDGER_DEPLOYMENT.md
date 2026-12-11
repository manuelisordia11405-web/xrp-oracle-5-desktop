# XRP Oracle: server-side paper ledger pilot

**Status:** Staging-branch deployment template; not deployed by committing these files. Nothing here builds, replaces, or republishes GitHub Pages. No browser device has to remain online **after** an independent Worker is deployed and verified.

## Scheduling and storage

- [Cloudflare Workers Cron](https://developers.cloudflare.com/workers/configuration/cron-triggers/) runs every minute in UTC. A job starts in the preceding minute and aims to collect its final exchange observation approximately eight seconds before each checkpoint (5, 3, or 1 minute before expiry). Wall-clock timing is not guaranteed. A job/data response that misses the cutoff must not create an eligible forecast. The recorded UTC start, receive, source and cutoff times, not the cron expression, establish eligibility. Detect absent checkpoint attempts from the expected schedule rather than filling them with retrospective forecasts.
- There are 96 quarter-hour rounds and up to 288 checkpoints per UTC day, before counting track-specific rows, minute data, indexes and attempt metadata. Cloudflare Free currently allows [10 ms CPU per cron invocation](https://developers.cloudflare.com/workers/platform/limits/) and [100,000 writes and 5 million reads per day in D1](https://developers.cloudflare.com/d1/platform/pricing/). Waiting and network time do not count toward CPU time; parsing, inference and row preparation do. Test with the real feed and check execution metrics. A [Free database has a 500 MB cap](https://developers.cloudflare.com/d1/platform/limits/). Limit retained raw minute batches to seven days as configured in the Worker; monitor actual storage and daily row usage.
- GitHub Actions serves as CI or batch evaluation, not as the forecast clock. Its [minimum schedule interval is five minutes, and scheduled runs can be delayed or dropped](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule).
- The Worker has no public endpoint in the provided configuration. GitHub stores code; D1 stores checkpoint records. Forecast/attempt rows are forward-only in application logic and retained separately from minute observations. D1 is not inherently immutable against administrators. Point-in-time recovery is [seven days on Free](https://developers.cloudflare.com/d1/reference/time-travel/), not a permanent external backup. Before calling the service permanent, add a separately authorized dated append-only export with checksums, retain a copy outside the Worker database, and rehearse restoring it. Exporting minute observations is necessary if a later independent replay needs more than the rolling trace window. No export automation is configured by this template.

## Validate before deploying

On this branch, using Node 22:

```sh
node --check research/forecast-worker.mjs
node --test research/forecast-*.test.mjs
```

The standalone, read-only CI workflow runs on matching pushes to the research branch only; it does not deploy. GitHub may not offer a manual dispatch when the workflow is absent from the default branch. Run the same commands locally to verify a specific checkout.

Verify duplicates, stale data, late invocation, failed/partial feed, missing target, and incomplete price-path handling. Check that official matching uses exact market identity and that exchange-only blocks cannot accidentally count as Kalshi settlements. Distinguish experimental scores from calibrated probabilities. To attribute an early warning, compare the warning time with first observable movement from continuous-enough exchange observations, and report unavailable timing separately; a warning triggered after the move is not early.

## Provision an isolated Free-tier pilot

These commands are intended for someone authorized to administer the target Cloudflare account. Confirm the Free plan and current limits before creating resources. Do not add any token to the repository or paste it into chat.

1. Check out this branch (not `main`) and run the tests above. Sign in to Wrangler in the intended account. From the repository root, create the staging D1 database with `npx wrangler d1 create xrp-oracle-paper-ledger`. Copy its database UUID into a **local** copy of `research/wrangler.forecast-ledger.jsonc` in the same directory so relative paths stay correct. Use that local filename below.
2. Before remote changes, run a bundle dry-run with `npx wrangler deploy --config research/wrangler.forecast-ledger.local.jsonc --dry-run` and apply migrations locally with `npx wrangler d1 migrations apply xrp-oracle-paper-ledger --config research/wrangler.forecast-ledger.local.jsonc --local`. Inspect schema and test persistence across a runtime restart. Local and fixture tests are not evidence of cloud scheduling or exchange feed access.
3. Only after the gates pass and remote deployment is authorized, use the same migration command with `--remote`, then run `npx wrangler deploy --config research/wrangler.forecast-ledger.local.jsonc`. Do not configure a route, alter Pages, or add brokerage credentials.
4. Allow the scheduler configuration to propagate. Confirm actual Worker runs and query D1 for all three scheduled checkpoints in at least one live **paper** round. Inspect gaps and errors, timestamps and data ages, duplicated rows, writes after a redeploy, and the explicit split between exchange proxy vs. official labels. Withhold deployment claims and reliability/accuracy claims if the respective checks have not passed. Pause the isolated Worker if feed, timing, persistence, or budget verification fails.

Public Coinbase reference: [recent product trades](https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-trades). The reported side is the **maker’s** side, the inverse of aggressive flow. Record unavailable pressure for an incomplete window rather than assuming zero. If official metadata wasn't known before cutoff, leave official probabilities and target distance unavailable; a later official result does not retroactively legitimize a forecast.
