# Housing Expired-Dispatch Prune Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Delete only verified expired, still-pending BrandBrain housing jobs before each real Shorted server enqueue, while preserving live/active work and the existing ingest safety contract.

**Architecture:** BrandBrain's existing dry-run-capable purge endpoint gains a bounded UUID allowlist. Shorted reads expired open dispatch IDs, holds one transaction-scoped advisory lock shared by delta/full/smoke enqueue writers, prunes in batches, then keeps its existing per-batch dispatch commits. The current `dispatch_expired` terminal no-retry mapping remains the pending-to-active race fallback.

**Tech Stack:** Go, pgx/PostgreSQL, `net/http`, BrandBrain memory/PostgreSQL adapters, Shorted house-price-collector integration tests.

**Design:** `docs/superpowers/plans/2026-12-04-housing-expired-dispatch-prune.md` is the execution plan; the reviewed source design is `docs/superpowers/specs/2026-12-04-housing-expired-dispatch-prune-design.md`.

---

## Chunk 1: BrandBrain bounded ID purge

### Task 1: Add and validate `job_ids` on the existing purge endpoint

**Files (repo `/Users/benebsworth/projects/brandbrain`):**
- Modify: `backend/internal/adapters/http/agent_crawl_jobs_handler.go`
- Modify: `backend/internal/ports/brand.go`
- Test: `backend/internal/adapters/http/agent_crawl_jobs_handler_test.go`

- [ ] **Step 1: Write failing HTTP validation and forwarding tests**

Add table-driven tests around the existing `purge` helper for:

1. `job_ids=["<valid uuid>"]` reaches `PurgeCrawlJobs` as `IDs` together with pending + housing.
2. Malformed IDs, empty IDs, duplicate canonical UUIDs and 501 IDs return 400 without a repository write.
3. Omitted `job_ids` keeps the existing filter-only behavior.
4. The Google service-account path still forces pending + housing and audits `id_count=1`, not an unbounded ID list.

Use two known UUIDs in different valid textual forms only if the implementation normalizes through `uuid.Parse(...).String()`; duplicate detection must occur after normalization.

- [ ] **Step 2: Run the focused tests and prove they fail**

Run from `backend/`:

```bash
go test ./internal/adapters/http -run 'CrawlJobsPurge.*ID|GooglePurge' -count=1
```

Expected: FAIL because `job_ids` is not decoded/validated and `CrawlJobPurgeOptions.IDs` does not exist.

- [ ] **Step 3: Implement the bounded request field and options**

In `crawlJobPurgeRequest` add:

```go
JobIDs []string `json:"job_ids,omitempty"`
```

Add `const crawlPurgeIDBatch = 500`. Before calling the repository:

```go
seen := make(map[string]struct{}, len(req.JobIDs))
ids := make([]string, 0, len(req.JobIDs))
for _, raw := range req.JobIDs {
    id, err := uuid.Parse(strings.TrimSpace(raw))
    if err != nil {
        writeJSONError(w, "job_ids must contain unique UUIDs", http.StatusBadRequest)
        return
    }
    canonical := id.String()
    if _, exists := seen[canonical]; exists {
        writeJSONError(w, "job_ids must contain unique UUIDs", http.StatusBadRequest)
        return
    }
    seen[canonical] = struct{}{}
    ids = append(ids, canonical)
}
if len(ids) > crawlPurgeIDBatch {
    writeJSONError(w, "job_ids exceeds the 500-ID batch limit", http.StatusBadRequest)
    return
}
```

Pass `IDs: ids` in `ports.CrawlJobPurgeOptions`. Add `IDs []string` to that struct with a comment that empty means no ID filter. Keep `Statuses` mandatory. Audit `id_count=len(req.JobIDs)`; never log the full list.

- [ ] **Step 4: Run tests and commit**

```bash
go test ./internal/adapters/http -run 'CrawlJobsPurge|GooglePurge' -count=1
git add backend/internal/adapters/http/agent_crawl_jobs_handler.go backend/internal/adapters/http/agent_crawl_jobs_handler_test.go backend/internal/ports/brand.go
git commit -m "feat(queue): accept bounded IDs for crawl purge"
```

Expected: PASS.

### Task 2: Apply exact-ID predicates in memory and PostgreSQL adapters

**Files:**
- Modify: `backend/internal/adapters/memory/crawl_job_repository.go`
- Modify: `backend/internal/adapters/postgres/crawl_job_repository.go`
- Test: `backend/internal/adapters/memory/crawl_job_repository_test.go`
- Test: `backend/internal/adapters/postgres/crawl_job_repository_pg_test.go`
- Modify CI selection: `scripts/ci/go-test-packages.sh`
- Test CI selection: `scripts/ci/test_changes.py`

- [ ] **Step 1: Write failing adapter tests**

Use independent subtests/fresh repositories for pending, active, succeeded, failed and other-kind variants (a UUID is the primary key/map key and cannot coexist on multiple rows). Include one live pending housing control outside the requested ID set. With the variant UUID requested and `Statuses=[pending]`, `Kind=housing`:

- the pending variant's dry-run returns 1 and deletes nothing; its real purge deletes only that row and a repeat returns 0;
- active/succeeded/failed/other-kind variants return 0 and survive;
- the live pending control survives every variant.

Run the equivalent memory test without a database and the PostgreSQL integration test under the package's existing test-DB guard.

- [ ] **Step 2: Run tests and prove the ID filter is missing**

```bash
go test ./internal/adapters/memory -run 'Purge.*ID' -count=1
go test ./internal/adapters/postgres -run 'Purge.*ID' -count=1
```

Expected: memory FAIL and PostgreSQL FAIL when its test DB is configured. Before merge/deploy, require a non-skipped `TestPurgeCrawlJobsByIDs_SimpleProtocol` PASS against throwaway PostgreSQL; a SKIP is not verification for deletion SQL.

- [ ] **Step 3: Implement exact-ID filtering**

Memory: build an ID set only when `len(opts.IDs)>0`, and skip any job whose ID is absent.

PostgreSQL: replace the fixed argument calls with a purge-local slice used by both COUNT and DELETE:

```go
args := []any{statuses, opts.Kind, opts.Source, opts.Tier}
if len(opts.IDs) > 0 {
    where += " AND id = ANY($5::uuid[])"
    args = append(args, opts.IDs)
}
// QueryRow(ctx, ..., args...) and Exec(ctx, ..., args...).
```

Do not call `ListFleet`'s local `add` helper; it is not in purge scope. Run the test under SimpleProtocol so the UUID-array cast is exercised.

- [ ] **Step 4: Run adapter tests and commit**

```bash
go test ./internal/adapters/memory ./internal/adapters/postgres -count=1
git add backend/internal/adapters/memory/crawl_job_repository.go backend/internal/adapters/memory/crawl_job_repository_test.go backend/internal/adapters/postgres/crawl_job_repository.go backend/internal/adapters/postgres/crawl_job_repository_pg_test.go scripts/ci/go-test-packages.sh scripts/ci/test_changes.py
git commit -m "feat(queue): constrain crawl purge by job IDs"
```

Add `TestPurgeCrawlJobsByIDs_SimpleProtocol` to `PG_AUTHZ_TESTS` and update the CI-selection test so the live-PostgreSQL workflow's `require-passes.py` gate includes it. Run that CI selection locally against throwaway PostgreSQL before commit. Expected: memory PASS and the named PostgreSQL test is observed PASS, never SKIP.

## Chunk 2: Shorted prune and serialized enqueue

### Task 3: Add the Shorted purge request contract and batching helper

**Files (repo/worktree `/Users/benebsworth/projects/shorted/.worktrees/housing-expired-dispatch-prune`):**
- Modify: `services/house-price-collector/crawl_agent.go`
- Create: `services/house-price-collector/crawl_server_prune.go`
- Modify: `services/house-price-collector/crawl_server_test.go`
- Modify: `services/house-price-collector/crawl_purge_test.go`

- [ ] **Step 1: Write failing JSON and batching tests**

Add `TestServerPurgeJSONContract`: decode the HTTP body and assert `job_ids`, `statuses=["pending"]`, `kind="housing"`, and `dry_run` are sent with the existing bearer credential.

Add `TestPruneExpiredDispatches_BatchesAndEmpty` against an `httptest` server:

- zero IDs performs zero HTTP calls;
- 1 and 500 IDs produce one request;
- 501 IDs produce requests of 500 and 1 in stable input order;
- response counts sum to `pruned`;
- any non-2xx stops later batches and returns the count from earlier successful batches plus an error.

- [ ] **Step 2: Run focused tests and prove failure**

Run from `services/`:

```bash
GOWORK=off go test ./house-price-collector -run 'ServerPurgeJSON|PruneExpiredDispatches' -count=1
```

Expected: FAIL because `JobIDs` and the pruning helper do not exist.

- [ ] **Step 3: Implement the client field and helper**

Add `JobIDs []string 'json:"job_ids,omitempty"'` to `crawlPurgeRequest` (using the Go tag syntax, not the quotes shown here only as prose).

In `crawl_server_prune.go` define:

```go
const expiredDispatchPruneBatch = 500

func pruneExpiredDispatches(ctx context.Context, client *brandbrainAgentClient, ids []string) (int, error) {
    pruned := 0
    for start := 0; start < len(ids); start += expiredDispatchPruneBatch {
        end := min(start+expiredDispatchPruneBatch, len(ids))
        resp, err := client.purge(ctx, crawlPurgeRequest{
            Kind: "housing", Statuses: []string{"pending"},
            JobIDs: ids[start:end], DryRun: false,
        })
        if err != nil {
            return pruned, fmt.Errorf("expired dispatch purge batch %d-%d: %w", start, end, err)
        }
        pruned += resp.Purged
    }
    return pruned, nil
}
```

Keep legacy `-mode purge` and MCP callers unchanged; omitted IDs retain their old behavior.

- [ ] **Step 4: Run tests and commit**

```bash
GOWORK=off go test ./house-price-collector -run 'ServerPurgeJSON|PruneExpiredDispatches|Purge' -count=1
git add services/house-price-collector/crawl_agent.go services/house-price-collector/crawl_server_prune.go services/house-price-collector/crawl_server_test.go services/house-price-collector/crawl_purge_test.go
git commit -m "feat(housing): batch expired dispatch pruning"
```

Expected: PASS.

### Task 4: Select expired open dispatch IDs and hold the shared enqueue lock

**Files:**
- Modify: `services/house-price-collector/crawl_server_prune.go`
- Modify: `services/house-price-collector/crawl_server.go`
- Modify: `services/house-price-collector/crawl_server_integration_test.go`

- [ ] **Step 1: Write failing selection and lock tests**

Add integration coverage proving `expiredOpenDispatchIDs`:

- returns only `closed_at IS NULL AND expires_at <= now()`;
- orders IDs for deterministic batches;
- excludes closed and unexpired rows.

Add `TestServerEnqueueLock_SerializesDeltaFullSmoke_Integration`: hold the lock in one transaction and prove a second delta/full/smoke lock attempt does not proceed until the first transaction commits/rolls back. Use context deadlines, not sleeps, for synchronization.

Add a regression in which a second writer cannot extend `crawl_dispatch.expires_at` between the first writer's expiry read and prune while the first holds the lock.

- [ ] **Step 2: Run integration tests and prove failure**

```bash
HOUSING_TESTCONTAINERS=1 CGO_ENABLED=0 GOWORK=off go test -tags=testcontainers ./house-price-collector -run 'ExpiredOpenDispatch|ServerEnqueueLock' -count=1 -v
```

Expected: FAIL because the query/lock helpers do not exist. If the container runtime is unavailable, report the infrastructure failure and run the test in CI before merging.

- [ ] **Step 3: Implement selection and the shared lock**

In `crawl_server_prune.go`:

```go
func expiredOpenDispatchIDs(ctx context.Context, pool *pgxpool.Pool) ([]string, error) {
    rows, err := pool.Query(ctx, `SELECT job_id FROM crawl_dispatch
        WHERE closed_at IS NULL AND expires_at <= now() ORDER BY job_id`)
    // scan, close, and check rows.Err; return a non-nil empty slice on no rows.
}
```

In `crawl_server.go` define one shared lock expression and retain the existing smoke name as an alias so `crawl_smoke_integration_test.go` continues to refer to the same lock:

```go
const serverEnqueueAdvisoryLock = "hashtext('crawl-server-enqueue')"
const smokeAdvisoryLock = serverEnqueueAdvisoryLock

func lockServerEnqueue(ctx context.Context, pool *pgxpool.Pool) (pgx.Tx, error) {
    tx, err := pool.Begin(ctx)
    if err != nil { return nil, err }
    if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock("+serverEnqueueAdvisoryLock+")"); err != nil {
        _ = tx.Rollback(ctx)
        return nil, err
    }
    return tx, nil
}
```

The returned transaction holds only the advisory lock. Callers defer `Rollback`; normal dispatch batches continue using their existing committed transactions on the pool. Smoke's existing single write transaction may also be the lock transaction.

- [ ] **Step 4: Run integration tests and commit**

Run the Step 2 command, then:

```bash
git add services/house-price-collector/crawl_server.go services/house-price-collector/crawl_server_prune.go services/house-price-collector/crawl_server_integration_test.go
git commit -m "fix(housing): serialize enqueue expiry pruning"
```

Expected: PASS in a real throwaway PostgreSQL.

### Task 5: Wire prune-before-enqueue, including empty delta and smoke

**Files:**
- Modify: `services/house-price-collector/crawl_server.go`
- Modify: `services/house-price-collector/crawl_server_test.go`
- Modify: `services/house-price-collector/crawl_server_integration_test.go`

- [ ] **Step 1: Add failing orchestration tests**

Introduce a narrow client-factory test seam so `runServerEnqueue` can use the existing fake BrandBrain server without Google credentials. Cover:

1. Real delta/full/smoke acquire the shared lock before selection, read expired IDs, purge, then enqueue and commit ledger rows.
2. Empty delta with expired IDs still prunes and records the empty successful run.
3. Empty delta with zero expired IDs sends no purge or enqueue request.
4. Purge failure returns 7 before enqueue and a dedicated pre-enqueue failure recorder writes `status="error"` with selected/expired counts, including an empty delta. It must not call the current `recordServerRun(..., err)` guard blindly: that guard deliberately writes nothing when zero jobs were accepted. `TestServerEnqueue_RefusedWritesNothing_Integration` must still prove a first-batch enqueue refusal leaves no status row.
5. Dry-run and auth-check do not prune, enqueue, write, or acquire the lock.
6. Smoke selects after pruning, so an expired deduplicated pending job is removed before `queuedSuburbSlugs` and a fresh job is created.
7. `TestServerEnqueue_LaterBatchRefused_KeepsEarlierBatch_Integration` remains unchanged and proves earlier accepted batches stay ledgered/ingestible when a later batch fails.

Assert operation order in the fake (`lock` cannot be observed by HTTP, so assert lock state through the DB while the fake request is blocked). Do not replace synchronization with arbitrary sleeps.

- [ ] **Step 2: Run orchestration tests and prove failure**

```bash
GOWORK=off go test ./house-price-collector -run 'ServerEnqueue.*Prune|EmptyDelta|Smoke.*Expired' -count=1
HOUSING_TESTCONTAINERS=1 CGO_ENABLED=0 GOWORK=off go test -tags=testcontainers ./house-price-collector -run 'ServerEnqueue|Smoke' -count=1
```

Expected: FAIL on the missing orchestration.

- [ ] **Step 3: Implement the run flow**

For real delta/full:

1. Acquire `lockServerEnqueue` immediately after config/auth-check handling and defer rollback.
2. Select targets and read `expiredOpenDispatchIDs` after the lock.
3. Build `run` before the empty-selection return so cleanup/error status uses the correct run ID.
4. If expired IDs exist, create the ID-token client and call `pruneExpiredDispatches` before enqueue. On error call a new `recordServerEnqueuePreflightFailure(pool, run, selected, expiredFound, err)` that directly writes a `crawlRunStatusRecord` with `Status:"error"` and bounded counts/detail, then return 7. Do not remove `recordServerRun`'s existing zero-accepted guard globally.
5. If targets are empty, call `recordEmptySelection` only after successful pruning and return 0.
6. Otherwise run `enqueueServer` unchanged, preserving per-batch dispatch commits while the lock remains held.
7. Log selected, expired-found and pruned counts in the existing run detail/log.

For smoke, use the same shared lock and perform the same real prune before `selectSmokeTarget`; keep `insertDispatchIfAbsentSQL` and the 6h smoke TTL unchanged.

Dry-run logs the number of expired IDs found but performs no purge request. Auth-check and unrelated modes never lock/prune.

- [ ] **Step 4: Run focused and full package tests**

```bash
GOWORK=off go test ./house-price-collector -count=1
HOUSING_TESTCONTAINERS=1 CGO_ENABLED=0 GOWORK=off go test -tags=testcontainers ./house-price-collector -run 'Server|Smoke' -count=1
```

Expected: PASS, with no skipped integration test represented as a live verification.

- [ ] **Step 5: Commit**

```bash
git add services/house-price-collector/crawl_server.go services/house-price-collector/crawl_server_test.go services/house-price-collector/crawl_server_integration_test.go
git commit -m "fix(housing): prune expired jobs before enqueue"
```

## Chunk 3: Documentation and controlled recovery

### Task 6: Update the operator runbook and verify both repositories

**Files:**
- Modify: `docs/feature/housing/operations.md`
- Modify: `docs/feature/housing/pipeline.md`

- [x] **Step 1: Document the new invariant**

State that every real server enqueue takes the shared lock, prunes only expired open IDs that remain pending, and then enqueues selected work. Document that dry-run/auth-check never prune, empty delta still cleans, active claims use the existing terminal `dispatch_expired` fallback, and accepted dispatch batches keep their existing commits.

- [x] **Step 2: Run final verification**

Shorted:

```bash
GOWORK=off go test ./house-price-collector -count=1
HOUSING_TESTCONTAINERS=1 CGO_ENABLED=0 GOWORK=off go test -tags=testcontainers ./house-price-collector -run 'Server|Smoke' -count=1
```

BrandBrain from `backend/`:

```bash
go test ./internal/adapters/http ./internal/adapters/memory ./internal/adapters/postgres -count=1
python3 ../scripts/ci/test_changes.py -v
```

Run the `PG_AUTHZ_TESTS` JSON/require-passes path against throwaway PostgreSQL and confirm `TestPurgeCrawlJobsByIDs_SimpleProtocol` is a recorded PASS. Also run both repositories' normal format/lint hooks through their commit path. Review `git diff origin/main...HEAD` in Shorted and the equivalent base diff in BrandBrain for unrelated changes.

- [x] **Step 3: Commit documentation**

```bash
git add docs/feature/housing/operations.md docs/feature/housing/pipeline.md docs/superpowers/plans/2026-12-04-housing-expired-dispatch-prune.md
git commit -m "docs: record expired crawl queue recovery"
```

### Task 7: Deploy and clear the existing backlog

**Files:** none; this is the outward-facing production step and requires the owner's release/push approval.

- [ ] **Step 1: Deploy BrandBrain backend first**

Use its reviewed normal merge/deploy path. Select one UUID verified by read-only Shorted SQL to be expired-open and by BrandBrain to be currently pending while other pending housing jobs exist. Call the real purge endpoint with exactly that UUID, `statuses=["pending"]`, `kind="housing"`, and `dry_run=true`. Assert the response is exactly `purged=1`, `dry_run=true`, then re-read the job and controls to confirm nothing was deleted. Do not proceed on zero, a count above one, or an unexplained response: an old backend would ignore `job_ids` and return a broad count.

- [ ] **Step 2: Pause producers and drain old Shorted enqueue executions**

With `CLOUDSDK_ACTIVE_CONFIG_NAME=shorted-prod`, pause `house-price-collector-enqueue-delta` and `house-price-collector-enqueue-full` before the image swap, then list `house-price-collector` executions and wait until no pre-deploy `server-enqueue` execution is running. Old executions do not honor the new shared lock. Do not change the global gcloud configuration. Terraform owns the reviewed schedule state (`server_schedules_paused=false`), so these pauses are only a cutover bridge; the next Terraform apply may resume them.

- [ ] **Step 3: Deploy Shorted collector, recheck, run one delta, then resume**

Deploy the reviewed collector image while the producers remain paused. Reconfirm after deployment that no pre-deploy enqueue execution is running, then execute only:

```text
-mode server-enqueue -selection delta
```

Do not use full merely for cleanup. Read the execution log for expired-found/pruned and normal enqueue counts. Resume delta/full only after the manual run and verification complete; do not leave Terraform's intended enabled state undocumented.

- [ ] **Step 4: Verify health without rewriting history**

- Use read-only Shorted SQL to obtain the expired-open ID set, then query those exact IDs through BrandBrain and assert none remains pending. Do not infer this from a global pending-count delta while the delta creates jobs and rigs claim/complete work.
- Separately verify the targeted active-claim and live-pending controls survived. Interpret aggregate counts only after accounting for jobs created by the delta.
- New valid jobs receive accepted ingest receipts and fresh `property_price_events`.
- Subsequent rig rounds are no longer dominated by `dispatch_expired`.
- Historical failed rows remain untouched.
- Keep the current drain enabled and verify its next scheduled run starts normally.
