# Targeted pruning of expired housing crawl jobs

## Problem

Shorted's `crawl_dispatch` ledger expires work that has not been applied, but
BrandBrain's queue can still return the corresponding pending job. A rig crawls
the portal first and learns `dispatch_expired` only when it pushes the sweep. The
current no-retry fallback correctly prevents endless retry, but it wastes a portal
request and records a failure for work that should have been pruned.

At investigation time prod had 504 expired open dispatch rows beside live work.
A coarse purge of every pending housing job is not acceptable: it would discard
valid queued work as well as expired work.

## Chosen design

Prune verified expired dispatches by **explicit job ID** before every real
server-side enqueue. BrandBrain deletes only matching rows that are still
`pending` and `kind="housing"`. The collector then runs its normal delta/full
selection and enqueue, recreating only currently needed targets with fresh
dispatch records.

No protobuf, public Shorted API, listing payload or database-schema change is
required. Only opaque BrandBrain job UUIDs cross the service boundary.

## BrandBrain bounded ID purge

Extend the existing `POST /api/v1/agent/crawl-jobs/purge` request with optional
`job_ids: []string` and `ports.CrawlJobPurgeOptions.IDs`.

- Preserve the required non-empty `statuses` guard and existing kind/source/tier
  filters. An omitted ID list retains current behavior for existing callers.
- Validate every ID as a UUID, reject duplicates, empty values and an over-cap
  list. The collector batches at 500 IDs; the endpoint enforces the same cap.
  The existing 1 MiB body cap remains.
- Add `id = ANY(...)` in the PostgreSQL repository and the equivalent exact-ID
  predicate in the memory adapter. Dry-run counts and real deletion use the same
  complete predicate.
- A Google service-account caller remains restricted to pending housing jobs.
  The existing audit line records the bounded ID count, not an unbounded ID list.
- Legacy `-mode purge` and callers without `job_ids` remain unchanged.

## Shorted server-enqueue flow

For `-mode server-enqueue -selection delta|full`:

1. Complete the existing auth/configuration and read-only target selection.
2. Read all `crawl_dispatch.job_id` values where `closed_at IS NULL` and
   `expires_at <= now()`. This read is consistent with the enqueue's server
   clock and uses no BrandBrain queue status to infer expiry.
3. A `-dry-run` performs no writes. It may call the existing purge dry-run to
   report how many of those IDs are still pending, then logs the count and the
   normal selected-job counts without enqueueing.
4. A real run purges the expired IDs in batches of 500 with
   `statuses=["pending"]`, `kind="housing"`, `dry_run=false`.
5. If the ledger read or any purge batch fails, return the existing non-zero
   enqueue failure and do not start the enqueue. Earlier deleted batches are
   idempotent and safe; the next scheduled run retries the remaining IDs. This
   avoids silently extending an expired pending job's ledger TTL through a
   partial cleanup followed by enqueue deduplication.
6. After all batches succeed, execute the existing enqueue unchanged. Delta
   recreates only currently due/churning/never-crawled targets; expired targets
   not selected remain absent. Full recreates the whole catalog.
7. Include selected, expired-found and expired-pruned counts in the existing
   structured run log/detail. No new health writer or migration is needed.

`-auth-check` and unrelated modes never prune.

## Races and fallback

An expired pending job can be claimed between the ledger read and purge. The
`status="pending"` predicate then excludes it, so an active claim is never
deleted. If it reaches ingest after expiry, the existing `dispatch_expired` →
terminal `failed` + `no_retry` path remains the race-safe fallback. It is not a
success and does not increase coverage.

A job deleted by the prune cannot be claimed later. A live dispatch is never in
the ID set, and a terminal BrandBrain row does not match `pending`. Replaying the
same prune is idempotent.

## Tests

### BrandBrain

- HTTP request validation: valid IDs, malformed/non-UUID IDs, duplicates,
  over-cap lists and omitted IDs.
- PostgreSQL and memory adapters: ID + pending + housing predicates compose;
  same-ID active, succeeded, failed, live-pending and other-kind rows survive.
- Dry-run returns the identical candidate count without deleting.
- Google service-account restriction and audit still apply, with bounded ID
  count logging.
- Existing purge tests remain green without `job_ids`.

### Shorted

- Expired ledger selection excludes closed and unexpired rows.
- Dry-run/auth-check perform no deletes or enqueues.
- Batching covers 0, 1, 500 and 501 IDs without duplication or omission.
- A purge error stops before enqueue and returns the existing non-zero code;
  a successful prune preserves the existing enqueue request/result contract.
- A pending-to-active race is covered by the BrandBrain predicate test and the
  existing collector `dispatch_expired` no-retry mapping test.
- Run the existing server-enqueue integration/contract suites.

## Recovery and rollout

Deploy BrandBrain's backend first, verify the bounded purge endpoint with a
read-only dry-run, then deploy the Shorted collector image.

Run one normal `-mode server-enqueue -selection delta` after both deployments.
That run prunes every currently expired pending ID, not only the selected
suburbs, then enqueues the current delta. Do not run a full catalog enqueue just
for cleanup.

Verify afterward:

- BrandBrain pending count falls by the reported pruned count, with the active
  claim count unchanged apart from normal claim/completion transitions.
- Shorted read-only SQL shows no expired open row whose BrandBrain job remains
  pending. Expired rows can remain in the audit ledger; only the queue entries
  are removed.
- New valid jobs are accepted by ingest and produce fresh property events.
- The current rig's subsequent failure rate stops being dominated by
  `dispatch_expired`; historical failed rows remain historical and are not
  rewritten.

No current drain needs to be stopped. The running rig can finish its active job
while the targeted pending prune occurs.
