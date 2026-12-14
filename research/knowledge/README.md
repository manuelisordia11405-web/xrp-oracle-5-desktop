# XRP Oracle research database

This is the project's durable research record. It lives on the research branch, not the published Terminal. Use the records here before starting another investigation or shipping another indicator. Research results are appendable and remain visible when a model fails or a conclusion changes.

| File | Purpose |
|---|---|
| [permissions-review.md](permissions-review.md) | Mandatory data admission rule, provider matrix and free alternatives |
| [solutions-register.md](solutions-register.md) | Each obstacle, evidence, options and verified resolution state |
| [archive-refresh-pause.md](archive-refresh-pause.md) | Verified archive-only workflow pause, consumers and restoration |
| [sources.json](sources.json) | Source catalog: what each source supplies, what was used and what remains missing, independence, access and limitations |
| [experiments.json](experiments.json) | Stable experiment IDs, evidence lane, results and denominators, status, related sources, and re-run materials |
| [retrospective.md](retrospective.md) | Timeline, previous decisions, mistakes, repeated research and implementation versus validation |
| [settlement.md](settlement.md) | Exact public Kalshi methodology, tie records, what is not observable and what evidence would close the gap |
| [failure-register.md](failure-register.md) | Open limitations, severity, acceptance criteria and explicit decisions not to ship |
| [baseline-245-miss-analysis.md](baseline-245-miss-analysis.md) | Why the 10-minute baseline missed 245 of 745 cases |
| [latest-validation.md](latest-validation.md) | Study designs, evidence status and public/private data-rights boundaries |
| [december-source-review.md](december-source-review.md) | Other historical sources, products and research leads |
| [december-synthetic-history.md](december-synthetic-history.md) | Earlier synthetic claims and coverage caveats; not independently repeated |
| [provenance.md](provenance.md) | Scope of repository/conversation review, inaccessible sources, and editorial rules |
| [file-inventory.json](file-inventory.json) | Visible repository heads; see also [head paths and blob IDs](github-head-files.csv) and [historical paths](github-historic-paths.csv). Inventory is not a claim of executing every binary. |

## Evidence ladder

- **Official contract/result:** match exact ticker, symbol, open/close in UTC, strike, comparator, rule version and final label. An independently verified published outcome is not a verified reconstruction of the underlying benchmark.
- **Prospective decision:** the actual pre-cutoff inputs and decision must have an immutable timestamp and durable pre-close receipt. Score only separately finalized, matched official outcomes. Disclose NO CALL, missing receipts, missing outcomes, and coverage. Never count replays here.
- **Retrospective real data:** strategy scored against matched official archive labels, or a separate spot-proxy outcome named prominently. Show training/purge/held-out split, sample size, covered and paired denominators and discrepancies. Event timestamps do not prove the live application would have received those data at the checkpoint.
- **Synthetic diagnostics / software tests:** validate code or find failure modes. These are not price-model accuracy, warning lead time, calibration or fill proof.
- **User-reported result, video/example, screenshot:** record scope and treat as a lead; never silently convert to an official sample or exchange tape.

Negative, mixed, inaccessible and abandoned rows stay in the registry. A later study gets a new ID linked to its predecessor, not a rewritten old figure. Track data lineage: a chart that shows Coinbase and Coinbase's API are one underlying venue; multiple time checkpoints on the same contract are not independent outcomes.

## Before adding or changing anything

1. Search the registry for the market, indicator, dataset/pin and experiment ID. Reuse the existing raw capture or compare why a new test differs. Write down exclusions and decision rules before seeing held-out outcomes.
2. Record the new source and fields, dates, timezone, freshness/eligibility, venue and quote currency, rights/access restrictions and response fingerprint where applicable. Do not commit raw private chats, user orders, screenshots with identifying information, entitlement credentials or bulk licensed inputs.
3. Pin validated source, reproducible command and results. List failures, correct results, missing observations, NO CALLs, coverage, fees and whether quotes were executable. Report paired accuracy versus the simple same-time target-side benchmark before claiming improvement.
4. Keep experiments on research. Do not deploy another UI or change an existing paper ledger without a separate approval and documented test gate. Feed uptime and device verification are distinct from historical performance.
