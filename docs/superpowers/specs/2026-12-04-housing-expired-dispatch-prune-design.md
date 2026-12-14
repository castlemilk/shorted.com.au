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

### Serialize every enqueue writer

All real delta, full and smoke enqueues share one PostgreSQL
`pg_advisory_xact_lock`, replacing the smoke-only lock. The transaction begins
and acquires the lock **before** target selection or expiry reading and stays
open through prune, BrandBrain enqueue and the final ledger commit. The existing
transaction pooler supports this transaction-scoped pattern already used by
smoke.

This closes the TOCTOU case where run B extends a pending job's `expires_at`
while run A prunes an older expiry snapshot. With the shared lock, B's selection,
extension and ledger commit occur wholly before or after A's prune. The lock also
prevents smoke from deduplicating onto an expired pending job that a scheduled
run is about to delete.

The lock transaction holds only the advisory lock; it does not carry normal
delta/full dispatch writes. `enqueueServer` keeps its existing per-batch dispatch
commits on the pool while the separate lock transaction remains open across the
whole prune/enqueue operation. Smoke can retain its existing single-transaction
write. If a later BrandBrain batch fails, earlier accepted batches keep their
committed ledger rows and remain ingestible; unwritten later batches are retried
on the next run. This also avoids holding dispatch row locks across subsequent
network batches.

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

For real `-mode server-enqueue -selection delta|full|smoke` runs:

1. Begin the shared transaction and acquire the shared enqueue advisory lock.
2. Complete read-only target selection and read all `crawl_dispatch.job_id`
   values where `closed_at IS NULL` and `expires_at <= now()`. The query runs
   after the lock, while that lock prevents every other new enqueue writer from
   changing expiry or dedup state. BrandBrain queue status is never used to infer
   expiry.
3. Zero expired IDs sends **no purge request**. Otherwise purge the IDs in
   batches of 500 with `statuses=["pending"]`, `kind="housing"`,
   `dry_run=false`.
4. If the ledger read or any purge batch fails, release the lock and return the
   existing non-zero enqueue failure without enqueueing. Earlier deleted batches are
   idempotent and safe; the next scheduled run retries the remaining IDs. This
   avoids extending an expired pending job's ledger TTL through partial cleanup
   followed by enqueue deduplication.
5. After all batches succeed, execute the existing enqueue with its existing
   per-batch ledger commits while continuing to hold the lock. Delta recreates
   only currently due/churning/never-crawled targets; expired targets not selected
   remain absent. Full recreates the whole catalog. Smoke selects its target after
   the prune, so `queuedSuburbSlugs` cannot select an expired pending job.
6. Include selected, expired-found and expired-pruned counts in the existing
   structured run log/detail. No new health writer or migration is needed.

An empty delta still reads and prunes expired IDs before recording its empty
selection. Move the current `len(targets)==0` success return after successful
pruning; a purge failure never records an `ok` empty run.

A `-dry-run` performs no writes. It may call the purge dry-run to report how many
expired IDs remain pending, then logs those and the selected-job counts without
enqueueing. `-auth-check` and unrelated modes never prune or take the lock.

## Races and fallback

An expired pending job can be claimed between the ledger read and purge. The
`status="pending"` predicate then excludes it, so an active claim is never
deleted. If it reaches ingest after expiry, the existing `dispatch_expired` →
terminal `failed` + `no_retry` path remains the race-safe fallback. It is not a
success and does not increase coverage.

A job deleted by the prune cannot be claimed later. A terminal BrandBrain row
does not match `pending`. The shared enqueue transaction prevents another new
enqueue from extending an ID after the expiry snapshot and before its prune.
Replaying the same prune is idempotent.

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
- A purge error stops before enqueue, releases the lock and returns the existing
  non-zero code; a successful prune preserves the enqueue request/result contract.
  `TestServerEnqueue_LaterBatchRefused_KeepsEarlierBatch_Integration` still proves
  an earlier accepted batch keeps its committed dispatch row and remains
  ingestible when a later batch fails.
- Zero selected targets with non-zero expired IDs still prunes before recording
  the empty delta. Zero expired IDs sends no purge request.
- The exact expiry-extension interleaving is serialized: run B cannot extend a
  pending job between run A's expiry read and purge. Delta/full/smoke all take
  the same lock before selection.
- Smoke-versus-scheduled-prune cannot deduplicate onto an expired pending job;
  smoke selects after the shared-lock prune and commits under the same lock.
- A pending-to-active claim race is covered by the BrandBrain predicate test and
  the existing collector `dispatch_expired` no-retry mapping test.
- Run the existing server-enqueue integration/contract suites with the separate
  lock transaction and unchanged per-batch ledger commits.

## Recovery and rollout

Deploy BrandBrain's backend first, verify the bounded purge endpoint with a
read-only dry-run, then wait for every pre-deploy server-enqueue execution to
finish before deploying the Shorted collector image. Old executions do not honor
the new shared lock. Confirm no old execution is still running before enabling
the new schedules.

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
