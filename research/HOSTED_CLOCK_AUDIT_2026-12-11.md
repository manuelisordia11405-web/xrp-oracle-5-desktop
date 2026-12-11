# Private recorder audit and alternative intake · 2026-12-11

## Hosted run: 0 of 3 verified

The isolated no-market-data trial targeted the 11:45 UTC round (04:45 Arizona). D1 was queried read-only and queried again after reopening the console.

| Checkpoint | UTC cutoff | Arizona | Database classification |
| --- | --- | --- | --- |
| 5 minutes | 11:40 | 04:40 | NO_ATTEMPT |
| 3 minutes | 11:42 | 04:42 | NO_ATTEMPT |
| 1 minute | 11:44 | 04:44 | NO_ATTEMPT |

D1 reported zero total attempts and zero proxy outcomes. The active replacement was e35357f6; the existing database and its audit schema were preserved. Settings showed no configured Cron trigger, and the last-hour Observability view showed no events. The original submission's visible next-run indication did not persist after reloading. This does not identify a provider root cause. No active trial trigger was visible to remove; the deployed no-feed code also has a fixed expiry. Rollback source was pinned at f9736320 and the prior version was 8a193306; do not restore feed-enabled code automatically. No rows were backfilled. There was no record to verify through a runtime restart or to credit as device-independent or predictive evidence. Neither site was changed.

## Change both the scheduler and the evidence path

[Supabase Postgres Cron](https://supabase.com/docs/guides/cron) is a candidate for a bounded clock pilot: schedule inside Postgres and inspect both its independent job-run table and a private append-only attempt store. A job's successful completion timestamp provides a conservative bound on its transaction only after that behavior is verified. Read rows through a second session; test restart separately when possible. Reject absent, late or ambiguous slots; disable only the temporary job at the end. No project was provisioned or verified. The [Free plan](https://supabase.com/pricing) includes no uptime SLA and can pause; [the Edge Function wall limit](https://supabase.com/docs/guides/functions/limits) rules out treating one function invocation as a continuous WebSocket collector. Do not substitute GitHub's [delay-prone scheduled workflow](https://docs.github.com/en/actions/how-tos/troubleshoot-workflows#scheduled-event) for a precise clock. A genuine continuous book capture still needs a permitted feed and a persistent process.

## Suitable historical microstructure sample

[Tardis free first-day archives](https://docs.tardis.dev/downloadable-csv-files) were reachable for Kraken XRP/USD trades and reconstructed five-level book snapshots on 2026-12-01. Both gzip streams passed integrity checks; the private feasibility window was fixed to 12:00–12:15 UTC. No raw data or sub-ten-minute derived values are published here. See the provider's [terms](https://docs.tardis.dev/legal/terms-of-service) and [schemas](https://docs.tardis.dev/downloadable-csv-files/data-types). The trade side is documented as liquidity-taker side. Use the provider's arrival timestamp for as-of eligibility, not just exchange event time. Top-five snapshots measure displayed depth, not cancellations or intent.

Feasibility procedure: for each 5/3/1 checkpoint, bin signed USD traded notional into three consecutive 20-second windows and take the second difference of normalized signed flow only when all three bins contain known-side volume. Compare five-level displayed USD depth at the cutoff and one minute earlier, using only snapshots received before their respective evaluation timestamps and at most two seconds old. Real data exhibited both empty flow bins and stale prior book quotes; these remain unavailable, not zero or silently filled. This is one retrospective feasibility window, not a historical strategy score, official settlement sample, qualified continuous recorder, or prospective result. Before a predictive test, preregister disjoint train/holdout days and matched baselines, minimum trade count, valid coverage, and quote age; validate incremental-book continuity before interpreting liquidity dynamics. Leave chart patterns descriptive, with no greater formula weight.
