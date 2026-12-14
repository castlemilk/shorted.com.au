# Pipeline

Every mode is `house-price-collector -mode <name>`, implemented in
`services/house-price-collector/`. **38 modes** — every value the `-mode` flag
lists in `main.go`, `all` included (recounted 2026-09-24 on the integration of
the council, planning and price-drops streams, plus the drain's `revalidate`
on 2026-10-21; the switch also accepts an undocumented `abs` alias for
`official`). Earlier counts in these docs ("22", "27", "37") and the monolith's
"7 modes" / CLAUDE.md's "11" are stale. The table
below lists the ingest modes; `vg-nsw`, `vg-vic`, `seifa`, `elevation`,
`property-resolve`, `mcp`, `drop-index` and `all` have no row of their own;
they are only mentioned in the trigger table above and the sections below.

**The default mode is `all`, and `all` runs ONLY official ingest (plus the two
monthly council feeds, `building-approvals-lga` and `erp-lga`) + MV refresh.**
Every crawl, census, insights and crime mode is excluded from `all` by design:
`all` fires on the monthly Cloud Run schedule, and an adversarial portal crawl
or a 436MB BOCSAR download must never launch from a deploy or a timer.

**Dry-run split.** The ToS-restricted and destructive modes default to dry-run:
the crawl family (`crawl`/`listings`/`details`/`property`/`agent`) writes only
when `CRAWL_DRY_RUN=false`; likewise `CRIME_DRY_RUN` and `PURGE_DRY_RUN`. The
official + suburb-dimension modes have **no dry-run** — they write every run.

## Where each mode runs

| Where | Modes | Trigger |
|---|---|---|
| Cloud Run job (monthly) | `all` (= `official` + council `building-approvals-lga` + `erp-lga` + `refresh`) | Scheduler `0 16 5 * *` — 5th, 16:00 UTC (~2–3 AM AEST). Wired into CI + both envs since PR #211; a merge to main deploys it |
| Residential Mac rigs (launchd) | `enqueue`, `agent`, `freshness`, `property`, `warmcheck`, `listings`/`crawl` (legacy) | See wrapper table below. Headed host-Chrome over CDP — **never Cloud Run** |
| Operator, by hand | `census`, `electorates`, `banners`, `amenities`, `elevation`, `hazards`, `planning`, `lga`, `erp-lga`, `census-lga`, `council-regional`, `building-approvals-lga`, `wikidata-lga`, `connectivity`, `funding`, `council-financials`, `crime`, `purge`, `backfill-address` | Manual ingest of precomputed/offline artifacts, or one-time passes |

## Order

```
census ─→ electorates / banners / amenities / lga / connectivity
  (creates suburb_demographics rows; the others UPDATE onto them — census first or they no-op)

lga ─→ erp-lga / census-lga / council-regional / building-approvals-lga / wikidata-lga / funding / council-financials
  (lga loads the council dimension every council mode keys onto; each refuses to
   run on an empty dimension. Order among the rest does not matter.)

official ─→ refresh          (all = both; refresh also auto-links house_price_regions.sal_code)

warmcheck ─→ enqueue ─→ agent (drain until empty) ─→ freshness
  (never fetch REA cold; freshness is the read-only sentinel that catches a stale board)
```

`refresh` runs `linkSuburbSalCodes` before the MV refresh, so newly-ingested
suburb regions bridge to ABS `sal_code` automatically — the manual "re-apply
migration 000056 after census" step in older docs is superseded.

## Modes

| Mode | Writes | Notes |
|---|---|---|
| `official` (alias `abs`) | `house_price_regions`, `house_prices`, run cursors | 16 jobs (below) + `refresh` |
| `refresh` | sal_code links, 6 housing MVs, revalidate ping | Detached context — a crawl deadline firing must not kill the refresh of committed data. The one sender of the official scope (`tag=housing`, which expires every state and suburb page); see "Revalidation ping" |
| `revalidate` | — (web cache bust only) | The drain's one crawl-scoped ping for the `agent` rounds that deferred theirs (`hc_drain_until_empty`, see "Once per drain" below). Needs no DB: dispatched before the `DATABASE_URL` check. Best-effort like every ping, so it always exits 0 and the drain keeps its own code |
| `census` | `suburb_demographics` | Needs `CENSUS_DATAPACK_PATH` + `CENSUS_GEO_DIR` (ABS GCP SAL zip + boundary TopoJSON) |
| `electorates` | `suburb_demographics` federal columns | Needs `ELECTORATES_DIR` (precomputed `web/public/geo/electorates/*.json`) |
| `banners` | `suburb_demographics.banner_*` | From committed `suburb-archetypes.json` (`ARCHETYPES_FILE`) — no crawl |
| `amenities` / `connectivity` | `suburb_amenities` / `suburb_connectivity` | Local-insights family; offline joins loaded via `AMENITIES_FILE` / `CONNECTIVITY_FILE` |
| `lga` | `lga` identity, `suburb_lga` (replaced in one txn), slugs (minted once) | From committed `suburb-lga.json` + `lga-facts.json` (`LGA_DIR`), built offline by `web/scripts/geo/join-lga-mb.py`. Writes no population |
| `erp-lga` | `lga.population/erp_year/pop_growth_pct`, `lga_series` erp + components | ABS `ERP_LGA<Y>` + `ERP_COMP_LGA<Y>`, newest `Y` discovered each run (`latestERPFlow`: current year down, 404 = not published). Also in `all`. Clears any population ERP does not cover |
| `census-lga` | `lga` Census 2021 medians, `pct_rented`, SEIFA deciles | ABS `C21_G02_LGA`, `C21_G37_LGA`, `ABS_SEIFA2021_LGA`. A 2021 snapshot: re-run only if the dimension changes |
| `council-regional` | `lga_series` council-level transfer medians/counts, FY approvals | ABS Data by Region `ABS_REGIONAL_LGA2021` v1.6.0. Annual, irregular: run when ABS re-releases |
| `building-approvals-lga` | `lga_series` monthly dwelling approvals | ABS `BA_LGA<FY>`, key-filtered. Also in `all`. Cold run pulls FY2021–now; warm run re-pulls from the FY before its cursor (revisions); the current FY's flow 404s until its first release and is skipped |
| `wikidata-lga` | `lga.wikidata_qid/website` | Committed `data/wikidata-lga.json` (`WIKIDATA_LGA_SNAPSHOT`); `WIKIDATA_REFRESH=true` re-queries SPARQL and rewrites the snapshot for review + commit |
| `funding` | `lga_series` FAG history, `lga.fed_fag_*` | infrastructure.gov.au workbook via stealthhttp; fails if < 500 councils match |
| `council-financials` | `lga` VIC financials | LGPRF workbook, URL read from the data.vic CKAN record (pinned fallback) |
| `hazards` | `suburb_hazard_exposure` | From committed `suburb-hazards.json` (`HAZARDS_FILE`); built offline by `web/scripts/geo/hazards/` (DEA WOfS zonal stats + NSW/VIC statutory overlay shares). No fetch, no raster |
| `planning` | `suburb_planning` | From the artifact EMBEDDED in the binary (`data/suburb-planning.json`, `//go:embed`; `PLANNING_FILE` overrides), built offline by `web/scripts/geo/planning/` (zoning families, heritage, NSW standards). No fetch. `validate()` rejects shares outside 0–100, families that don't sum to coverage, and any value for a state with no source. Cursor `suburb_planning` |
| `crime` | `suburb_crime_stats` + MV refresh | Yearly, operator-run, `CRIME_DRY_RUN` default true; BOCSAR 436MB + ABS CVS/ERP |
| `enqueue` | brandbrain `crawl_jobs` queue | `CRAWL_ENQUEUE_SELECTION=all\|delta` (default all), `_SOURCE` default `split` (separate REA/Domain jobs), `_BATCH` 40 |
| `agent` | `property_listings`, `property_price_events`, counts-only summary → brandbrain | Queue drainer. `BRANDBRAIN_AGENT_URL` required; token auto-refreshes on 401. A round that wrote data pings revalidate itself, except under the drain's `CRAWL_REVALIDATE_DEFER=1`, where it logs `deferred to the drain` and leaves the ping to `revalidate` |
| `listings` | Same tables, catalog-driven (no queue) | Legacy whole-catalog sweep; self-refreshes MVs internally |
| `details` | `property_listing_details`, delist events | Per-listing detail pages; closes the per-portal SRP gap. Its `house_price_ingest_runs` cursor is named `listing_details` — that is the cursor, not the table |
| `property` | `property_valuations` | property.com.au per-address AVM enrichment of the existing address corpus. **Known-open:** serving these per-address values contradicts migration 000088's research-only posture — fix in flight |
| `crawl` | `house_prices` (crawled medians) | Oldest tier, suburb-median sweep; exit 3 on re-warm |
| `freshness` | — (read-only) | Exit 6 + `CRAWL_FRESHNESS_WEBHOOK` POST when the oldest covered suburb crosses `CRAWL_FRESHNESS_ALARM_HOURS` |
| `warmcheck` | — (read-only) | Fetches one REA page via the real fetcher; `ArgonautExchange` present = warm (0), Kasada stub = 5 |
| `install-driver` | — (driver files only) | Installs/repairs the Playwright driver into `CRAWL_PW_DRIVER_DIR`. Needs no DB, no Chrome — dispatched before the `DATABASE_URL` check so a rig with a broken environment can repair itself with only the binary. This is the fix rc=8 names |
| `purge` | brandbrain queue deletions | Post-refactor cleanup; `PURGE_SOURCE/KIND/TIER/STATUSES`, dry-run default |
| `backfill-address` | `address_key` on listings + events | One-time, idempotent |

## Official ingest (the 16 jobs)

`runOfficial` runs, in order: `abs_res_dwell_st`, `abs_res_dwell`, `abs_rppi`,
`abs_lend_housing`, `abs_derived_index`, `rba` (E2 debt-to-income),
`rba_f6_rates`, `rba_cash_rate`, `rba_housing_credit`, `rba_balance_sheet`,
`abs_wpi`, `abs_cpi_rents`, `abs_price_to_income`, then the Valuer-General
suburb tiers `vg_sa`, `vg_vic`, `vg_nsw`. Each records a `house_price_ingest_runs`
cursor (`ok`/`error`).

**An NSW PSI run is authoritative for each year it fetched.** A suburb-year
the filters stop emitting has no median any more, but an upsert alone would
keep the stored one forever (2026-09-24: 169 stale rows, e.g. St Leonards 2024
$110.5M, after the whole-building filter). So `vg-nsw` writes through
`replaceObservations` (`vg_replace.go`): the upsert plus, in the SAME
transaction, a delete of that year's `vg_nsw` annual house medians the run did
not emit. Guards: a year under 50,000 filtered sales (`nswReplaceMinSales`; a
full year is 92k–109k) is upserted but never pruned; a failed year aborts the
run before any write; a year whose unemitted share exceeds 20%
(`replaceMaxPruneShare`) keeps every row and logs `WARNING prune held back`
(a parser regression, not a clean-up — the real one was 1.5–4.9%). The log
prints per-year prune counts and examples. Other sources still upsert only.
A held year (thin OR over the cap) is not only a log line: the upsert still
commits and the cursor advances, but the run row's `detail` records
`prune held back — …` and the rig exits **9** (`exitVGPruneHeldBack`), so the
wrapper alerts. Watch the cap as the window rolls: in 2027 the ~300 pooled 2025
rows fall out of the thin-suburb pool, putting 2025 near 13.7% stale (estimated 2026-09-24) — under
the cap, but close.

**Known-open (fix in flight on feat/housing-\* branches):** a failed official
job logs, writes an `error` cursor and **continues — the process still exits 0**,
and no freshness sentinel covers the official tier (`-mode freshness` watches
only the listings crawl). This is how the VG gaps went unnoticed: as at
2026-08-09, NSW VG suburb medians have never landed in prod and VIC is frozen at
Dec-2024 (the upstream fetch currently 403s), despite all three jobs existing in
the code.

### Council feeds in the scheduled run

`all`/`official` also runs two council modes after the official jobs —
`building-approvals-lga` (`abs_ba_lga`) and `erp-lga` (`abs_erp_lga`) — via
`runScheduledCouncil` in `council_freshness.go`. They write `lga_series`, not
`house_prices`, so they do not go through `runOfficialJob`, but each failure
counts toward the same `HOUSING_OFFICIAL_MAX_FAILURES` budget. Freshness
policies (`councilFreshnessPolicies`) read `MAX(period)` from `lga_series`:
**120 days** for monthly approvals (published ~5 weeks after the month) and
**700 days** for annual ERP (a 30 June estimate published the following
March–April). A breach fails the run exactly like a stale VG source.
ABS publishes each ERP release as a NEW flow (`ERP_LGA2026` on `LGA2026`
codes), so `erp-lga` never pins a year: it tries the current year downward and
takes the first flow that exists. When it reads a flow newer than
`erpCheckedVintage` it logs a WARNING — check that run's "unknown codes" line
and extend `lgaRecode` / `lgaSplitParts` for any new council code, then bump
`erpCheckedVintage`. Unknown codes are dropped, never guessed.
`TestCouncilFreshnessPoliciesDoNotDrift` requires every scheduled council job
to have a policy and vice versa. `census-lga`, `council-regional`,
`wikidata-lga`, `lga`, `funding` and `council-financials` stay operator-run.

## Crawl queue lifecycle (overview)

The catalog is **500 suburbs** (`crawl_targets.go`, dwelling-count hints
included — not the "115" in older docs).

1. **`enqueue`** posts per-source (REA and Domain separately) suburb jobs to
   the brandbrain queue — counts-only job shapes, no listing PII. `delta`
   selection right-sizes to never-crawled/stale/churny suburbs.
2. **`agent`** claims up to `CRAWL_AGENT_MAX_JOBS` (default 20), sweeps SRPs
   through the warm host-Chrome CDP session, and writes listings + price events
   **directly to shorted prod**.
3. **Submit**: a counts-only summary goes back to brandbrain. Terminal status
   is computed from **events written, not raw `seen`** (`agentJobTerminal`) —
   a persist/diff error forces `failed` even when the sweep saw listings,
   because 0 events is otherwise indistinguishable from a clean no-change run.
4. **Terminal status**: since brandbrain #168 (merged 2026-07-16) a submitted
   `failed` auto-re-pends while `attempts < max_attempts` — no manual
   re-enqueue. Two consecutive blocked sweeps trip the circuit breaker → exit 3.
5. **`freshness`** closes the loop as the staleness alarm.

Anti-poisoning detail (validation gates, sweep-poison vs broadening, Kasada
warm mechanics) lives in [architecture.md](architecture.md); day-to-day rig
recovery in [operations.md](operations.md).

## Server enqueue and expired dispatch recovery

All real server enqueue selections — `delta`, `full` and `smoke` — share one
transaction-scoped PostgreSQL advisory lock. The lock is acquired before target selection and
the read of expired open `crawl_dispatch` IDs, then held through the remote prune, BrandBrain
enqueue and dispatch-ledger commit. Delta/full retain their existing per-batch dispatch commits
on separate pool transactions; smoke retains its single write transaction under the same lock.

Before enqueueing, the collector prunes the expired IDs in batches of 500 through BrandBrain's
existing purge endpoint. The request combines the exact IDs with `statuses=["pending"]`,
`kind="housing"` and `dry_run=false`, so only expired open ledger IDs that remain pending in
BrandBrain are deleted. Live pending work, active claims and terminal jobs are not candidates.
An empty delta still prunes before recording its empty successful run. Dry-run and auth-check
are read-only, never prune and do not take the enqueue lock.

The order on failure is lock → select/read expiry → prune every batch → enqueue and commit.
A read or purge failure exits 7 without enqueueing new work; already-pruned batches remain
idempotently deleted and later purge batches stop. Delta/full record that preflight failure as
an `error`, even when selection was empty. After successful pruning, a later enqueue refusal
does not roll back earlier accepted batches: their existing committed dispatch rows remain
valid for ingest.

BrandBrain's pending predicate protects a job claimed while pruning is in flight. If that active
claim later pushes an expired dispatch, the existing `dispatch_expired` terminal, no-retry
fallback still applies. Cleanup needs only a normal delta: its expiry read covers every expired
open ID regardless of delta target selection, so a full enqueue would add catalog-wide work
without improving recovery. Operator detail and rollout checks are in
[operations.md](operations.md#expired-dispatch-recovery).

## Timeouts and exit codes

`CRAWL_TIMEOUT_MIN` sets the whole-process deadline. Default **15 min**;
`agent`/`listings`/`crawl`/`details`/`property`/`crime` default **240 min** — a
caller that exports its own low value self-aborts a healthy multi-suburb batch
mid-write (this bit the bundled macOS agent).

| Exit | Meaning |
|---|---|
| 0 | OK (also: freshness fresh, warmcheck warm) |
| 1 | The freshness query itself failed, **or an operator-ingest mode failed** (see below) |
| 3 | Re-warm needed — Kasada/Akamai clearance expired (crawl family; the drain cools down and retries **in the same run**, and only surfaces 3 once that budget is spent — see below) |
| 4 | Fetcher init failed — wedged/cold Chrome (`agent`); wrapper Chrome relaunch failed (`run-housing-crawl.sh`) |
| 5 | `warmcheck`: REA returned the Kasada stub — Chrome must relaunch with an REA startup URL |
| 6 | `freshness` ALARM — the board is silently going stale |
| 8 | Crawl environment broken: the Playwright driver is missing, or the CDP port is held by another process (`env.chrome=port_conflict`). No Chrome action can fix either — see `operations.md` |
| 9 | `vg-nsw`: ingest committed and views refreshed, but a fetched year kept its stale rows (under 50k sales, or prune over 20%) — suspect a truncated download or parser regression |

### A re-warm costs minutes, not a day (2026-09-11)

Exit 3 is a routine Kasada outcome, not a fault, and the collector self-warms at
the start of every `-mode agent` round. But `hc_drain_until_empty` used to
return it straight to the caller, which handed the rest of the run back to the
**schedule** — and the delta job fires at 10:00 daily, so one re-warm cost a
whole day. Measured 2026-09-10: a run stopped at 21 of 38 jobs against a
120-suburb cap, which turns the designed ~4-day catalog rotation into weeks and
had left **502 suburbs** past the staleness alarm.

The drain now cools down and retries within the same invocation:
`CRAWL_REWARM_COOLDOWN_SEC` (default **900**) and `CRAWL_REWARM_MAX_RETRIES`
(default **2**). The wait is long and the budget small on purpose — a portal
that keeps blocking must not be hammered. Exhausting it still returns 3, so the
exit contract, the `crawl_run_status` health record and the freshness alarm all
keep their meaning, and `CRAWL_REWARM_MAX_RETRIES=0` restores the
hand-back-to-the-schedule behaviour on the rig without a redeploy.

**This changes no volume knob.** `CRAWL_DELTA_MAX_SUBURBS` (120) and
`CRAWL_FRESHNESS_ALARM_HOURS` (120h) are unchanged and still paired — the fix
makes the rig actually reach the throughput those two already assume, rather
than raising the ceiling.

**Judge a crawl run by SUCCEEDED jobs, never by "processed".** Processed counts
jobs the agent claimed and immediately **deferred** because the portal's circuit
breaker was open, so a long run of deferrals reads as throughput. Two production
runs on 2026-09-11, the second correcting a tuning based on the wrong number:

| budget | processed | succeeded | failed | deferred | stale suburbs cleared |
|---|---|---|---|---|---|
| 2 | 85 | **34** | 16 | 35 | 38 |
| 4 | 323 | **26** | 56 | 241 | 19 |

Four retries ran almost four times as long, succeeded on fewer suburbs and
tripled the failures. Once the circuit is open the portal is telling us to stop.

Covered by `housing-lifecycle-exit.test.sh` (retry-and-recover, bounded budget,
and the disable switch).

### Operator-ingest modes propagate failure (2026-08-27)

`census`, `electorates`, `banners`, `amenities`, `elevation`, `hazards`,
`planning`, `lga`, `connectivity`, `funding`, `council-financials`, `crime` and
`backfill-address` (and, since they were added, `erp-lga`, `census-lga`,
`council-regional`, `building-approvals-lga` and `wikidata-lga`) used to log
their error, write an `error` cursor and **return normally**, so the
process exited 0 and every wrapper, scheduler and alert read a failed run as a
healthy one. They now return `error` and dispatch through `ingestExit` in
`main.go`, so a failed ingest is exit 1.

This is how `-mode census` ran its entire life without ever succeeding in a
container: `censusGeoDir()` resolves to a repo-relative
`../web/public/geo/suburbs` that is absent from the image, `readSuburbRegistry`
failed on every run, and nothing said so. (It is operator-run only — the
Terraform module schedules just `-mode all` and `-mode drop-index` — so no Cloud
Run scheduler was sitting green on it, but launchd/shell wrappers were.)

Three modes deliberately stay out of this: `seifa`/`vg-nsw`/`vg-vic` already had
their own `return 1`; `purge` bails out early by design when no BrandBrain
credentials are set, which is a legitimate no-op; `mcp` is a long-lived server.

The guard is `TestOperatorIngestModesPropagateFailure`, which parses `main.go`
and asserts each mode's case clause ends in `return ingestExit(...)`. It is a
source-level assertion on purpose — a mode that drops its error still logs, still
records `"error"` in `sync_status` and still exits 0, so the dispatch shape is
the only observable difference.

## Crawl sinks (`CRAWL_SINK`, `-mode agent`)

Where a queue sweep is written (S-FETCH; the design is
`docs/superpowers/specs/2026-10-27-fleet-managed-housing-crawl-design.md`).
`CRAWL_SINK` is read only by `-mode agent`. Other modes ignore it.

- **`db`** (default, unset): the local diff into the database, exactly as before.
  Gamma-64's launchd wrappers and BrandBrain 1.33.10's bundled collector run this.
- **`ingest`**: each sweep is PUSHED to `CrawlIngestService`. The URL is pinned: https,
  no userinfo, no port other than 443, and a host of `housing-ingest-uiekqxovma-km.a.run.app`
  or under `.shorted.com.au`. `CRAWL_DRY_RUN` must be set explicitly. No `DATABASE_URL`,
  no pool. The server runs the database work through `crawl-finalize`. The rig does not
  load the resume snapshot or run the finalize step, and it reports its round through
  `ReportCycle`.
- **`shadow`**: the `db` diff plus a single-attempt, 15-second `dry_run=true` push of the
  same sweep. Parity goes to the events stream as `shadow` records. A shadow failure never
  changes the job outcome, and three consecutive failures switch shadow off for the process
  (`shadow_circuit`).

Refusals exit 8: an unknown value; an unpinned or missing `SHORTED_INGEST_URL`; `ingest`
with `DATABASE_URL` set; `shadow` without it; `ingest` without `CRAWL_DRY_RUN`; a gateway
fetch route; a non-loopback `CRAWL_CDP_URL`; `-mode agent` with the db sink and no
`DATABASE_URL`. `-mode crawl` is removed and exits 1.

Exit codes the ingest sink adds: **13** ingest refused the token, **14** ingest
unavailable after three attempts, **15** contract mismatch (or three invalid sweeps in a
row), **8** `Unimplemented` or `NotFound` (wrong URL or path), **7** the workload token
could not be minted or failed its shape check. A cancel (10) beats all of them.

Per-job answers become the job's submit, with `no_retry: true` on the permanent ones so
BrandBrain makes them terminal: `dispatch_applied` succeeds; `not_dispatched`,
`dispatch_expired`, `target_mismatch`, `AlreadyExists`, `InvalidArgument`, quarantined and
an oversize sweep fail with `no_retry`. A rate limit, an auth refusal or a round ended
before the push defers the job, **only when nothing of the job may have been stored**.
Otherwise the job fails retryably and its next attempt gets new keys.

Sanitising: before a push, every listing is clamped to the server's caps (out-of-range
numbers become unknown, over-cap strings are truncated at a rune boundary, unusable
identities are dropped). Any dropped listing, or a sweep past the listing or page cap,
downgrades a COMPLETE sweep to PARTIAL, because an absent listing would be read as delisted.
The caps and the validator live in `services/pkg/housingingest`, shared with the server.

The workload token is the loopback's issuer shape, `{token, expires_at, audience}`. The
rig checks the audience and the token's shape, and it exits 7 on either.

Per-job mapping and the parity rules: `jobDispositionTable` and `parity` in
`services/house-price-collector/crawl_sink.go`. The wire mapping is in
`services/pkg/housingingest`, shared with the server.

## Revalidation ping

There are two scopes (`revalidate.go`), chosen by what the write changed.

- **Crawl writes** call `pingCrawlRevalidate`, which POSTs `REVALIDATION_URL?path=/price-drops&flush=housing`.
  - The callers are `crawl-finalize`, `agent` (end of run, only when events were committed), `listings` and the drain's `revalidate`.
- **The official data refresh** calls `pingRevalidate`, which sends `path=/price-drops,/housing&flush=housing&tag=housing`.
  - `refresh()` is its only caller. It runs from `official`/`all`, `vg-nsw`, `vg-vic`, `crime` and `-mode refresh`.
  - The tag expires the state-suburb index, the capitals and the rankings, and through the index every state and suburb page (~15,000 pages).

A crawl ping never sends the tag, because no tagged read holds crawl data. It never names `/housing` either: on Vercel a plain path expires its whole subtree, so `path=/housing` alone expired every state and suburb page (measured 2026-11-09, architecture.md §10.3). The suburb profile's `listing_stats` arrives through an untagged read and refreshes on the page's own 24h window. Until 2026-11-09 one function served both scopes, so `crawl-finalize`, running every 30 minutes, expired every suburb page about 20 times a day (architecture.md §10.3). `TestOnlyRefreshSendsTheHousingTag` pins the one sender.

An operator ingest that does not call `refresh()` (`census`, `amenities`, `seifa`) shows on suburb pages within the index's 24h window. Run `-mode refresh` to show it at once.

Both pings are best-effort: each runs on a
**detached 45s context** (a `CRAWL_TIMEOUT_MIN` deadline firing between the
write and the ping must not kill the cache bust) and **no-ops silently** when
`REVALIDATION_URL`/`REVALIDATION_SECRET` are unset — pages then self-heal on
the ISR TTL. Rigs read both from `~/.shorted-housing-crawl.env`; the Cloud Run
job from Terraform (`manage_revalidation_secret`).

**Once per drain, not once per round.** One ping purges `/price-drops` and
`/housing` and flushes the whole housing KV prefix (until 2026-11-09 it also
expired every suburb and state page), and the first request after a purge renders
while the visitor waits. Pinging per `-mode agent` round made nearly every visit
during a drain that first request (2026-10-21: `/price-drops`, two GETs 20
minutes apart, both 44s at Age 0). `hc_drain_until_empty` now runs each round
with `CRAWL_REVALIDATE_DEFER=1`; a round that wrote data logs `deferred to the
drain` instead of pinging, and the drain runs `-mode revalidate` once when it
ends (whatever its exit code, which it keeps), and at most once per
`CRAWL_REVALIDATE_INTERVAL_SEC` (default 3600) during a long drain. A single
`-mode agent` run outside the drain still pings itself.

## Rig wrappers (launchd)

All drainers share one host Chrome + one residential IP, so
`housing-crawl-common.sh` holds a **single-drainer lock** — the daily delta
skips cleanly while a full pass holds it.

Exactly **three** LaunchAgents are installed on the rig. The other wrappers
exist in the repo but are **not scheduled** — do not read them as running work.

| Wrapper | Schedule | Runs |
|---|---|---|
| `run-housing-delta.sh` | **10:00 local, daily** | `CRAWL_ENQUEUE_SELECTION=delta` enqueue → drain → `freshness` |
| `run-housing-full.sh` | **1st + 15th, 08:00** | `CRAWL_ENQUEUE_SELECTION=all` enqueue → drain → `freshness` |
| `run-housing-property-resolve.sh` | **21:20 daily** | `property-resolve` |
| `run-housing-rescan.sh` | manual (`nohup`) | Supervised loop re-invoking the full pass past re-warm stops until the queue drains |
| `run-housing-agent.sh` | **not currently installed** | `enqueue` → drain `agent` until empty |
| `run-housing-property.sh` | **not currently installed** | `property` |
| `run-housing-crawl.sh` | **not currently installed** (legacy) | Chrome relaunch/warm + `warmcheck` preflight + `listings` + `crawl` |

Both scheduled drainers open by logging the running binary's `vcs.revision`
(`hc_log_binary_provenance`) and then wait — bounded, non-fatal — for the
BrandBrain agent's loopback control port before enqueueing
(`hc_wait_for_agent`), so a run cannot race the agent's auth mint after a
restart.

### Knobs that set the crawl's throughput and its alarms

These two move **together**. The cap is what the crawl can actually deliver;
the horizon is what we agree to be alarmed about. Setting a horizon the cap
cannot meet produces an alarm that is always on, which is how the catalog
reached a 305h-oldest suburb without anyone treating it as an incident.

| Variable | Default | Why |
|---|---|---|
| `CRAWL_DELTA_MAX_SUBURBS` | **120** | Per-run selection cap = the whole crawl's ceiling. 500 suburbs ÷ 120/day ≈ **4.2-day rotation** (~9.6h crawl/day). Was 60, which implied ~8.3 days. Walk it back if `crawl_run_status` blocked-rate climbs — and walk the horizon back with it |
| `CRAWL_FRESHNESS_ALARM_HOURS` | **120** | Oldest-covered-suburb horizon that trips exit 6. Matches the rotation above with margin. Was 72, which needs ~167 suburbs/day ≈ 13.4h crawl/day — never configured, never reachable |
| `CRAWL_PW_DRIVER_DIR` | `~/.shorted-housing-crawl/pw-driver` | Keeps the Playwright driver out of `~/Library/Caches`, where a disk sweep deleted it and took the crawl down for two days (2026-08-13). Repair with `-mode install-driver` |
| `CRAWL_ALERT_WEBHOOK` | unset | The rig's push channel (`hc_alert`); falls back to `CRAWL_FRESHNESS_WEBHOOK` so one secret serves both. Unset = notification-only, i.e. miss-able |
| `CRAWL_AGENT_WAIT_S` | 120 | Budget for `hc_wait_for_agent` to see the BrandBrain agent's control port before enqueueing. Expiry alerts and **proceeds** — never blocks the schedule |

## Landmines

- **MV refresh has no guard.** `refresh_housing_materialized_views()` (last
  redefined in migration 000092, refreshing `mv_housing_headline`,
  `mv_suburb_price_drops`, `mv_suburb_listing_stats`, `mv_state_price_drops`,
  `mv_agency_stats`, `mv_suburb_crime_latest`) lacks the 000095
  `refresh_all_materialized_views` hardening — known-open, fix in flight.
- **Prod migrations are hand-applied.** The deploy allowlist contains no
  housing files; ship DDL by hand (session pooler 5432, `statement_timeout=0`)
  *before* merging code that reads new columns. See
  [operations.md](operations.md).
- **Committed testdata carries real portal markup** (`testdata/rea-pagemeta.html`,
  `domain-pagemeta.html`, among files flagged by the 2026-08-09 audit) —
  known-open, fix in flight.
- **`CRAWL_TRACE` artifacts hold portal content** — local-only, gitignored,
  never uploaded.
