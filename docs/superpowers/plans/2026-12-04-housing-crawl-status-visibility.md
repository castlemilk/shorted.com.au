# Housing Crawl Status Visibility Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make housing-crawl status truthful in Shorted `/admin`, Paprika, and the BrandBrain macOS agent by separating catalog coverage, queue rows, rig health, and ingest/finalization evidence behind one canonical Shorted read model.

**Architecture:** Move the existing 500-target catalog and freshness query/classifier into `services/pkg/housingcrawl`, keeping collector compatibility wrappers. Extract the MCP status assembly into a Shorted-internal, counts-only read service and call that same service from MCP and a new admin-secret HTTP GET. Paprika consumes only that HTTP contract through fixed connector operations; BrandBrain corrects its local queue/runtime presentation without gaining Shorted credentials or importing Shorted packages.

**Tech Stack:** Go/pgx, Next.js server actions + React/shadcn, Terraform, Paprika Go connector + Insights JSON, BrandBrain Go runtime + Swift 6/SwiftUI.

**Approved spec:** `docs/superpowers/specs/2026-12-04-housing-crawl-status-visibility-design.md`.

**Repository roots used below:**
- Shorted: `/Users/benebsworth/projects/shorted/.worktrees/housing-crawl-status-visibility`
- Paprika: `/Users/benebsworth/projects/paprika`
- BrandBrain: `/Users/benebsworth/projects/brandbrain`

**Execution safeguards:**
- Use `@superpowers:test-driven-development` for every behavior change and `@superpowers:verification-before-completion` before claiming completion.
- These are multi-repo changes. Inspect `git status` before every stage/commit and stage only the paths listed for that task. BrandBrain and Paprika may contain unrelated work; use fresh feature worktrees if necessary and never revert or include it.
- The current catalog contains exactly 500 target literals. Move those literals unchanged; do not regenerate or reorder them.
- No protobuf or database migration is needed. Do not change crawl writers, enqueue/drain behavior, schedules, or portal fetching.
- Local test databases and fixture HTTP servers are allowed. Production deploys, production reads, dashboard writes, credential changes, and app releases are separate, explicitly approved rollout steps in Task 16; none are implied by a green test run.
- JSON `null`, an absent section, an available empty section, and a failed read are different states. Do not coerce unknown numbers/timestamps/booleans to zero, empty strings, or `false`.

## File structure and ownership

1. **Shared catalog/freshness:** `services/pkg/housingcrawl/{types.go,catalog.go,freshness.go}` own the target definition, canonical `CatalogTargets`, the listing-based freshness query, TTL parsing/default, and pure classification. `services/house-price-collector/crawl_{targets,delta,freshness}.go` retain thin wrappers for existing collector behavior and tests.
2. **Shorted status read:** `services/shorts/internal/housingcrawlstatus/` owns the canonical response DTOs and independent source assembly. It may import Shorted's BrandBrain DTO client and shared `housingcrawl`; BrandBrain must never import either Shorted package. Store adapters remain in `services/shorts/internal/{store/shorts,services/shorts}`.
3. **Shorted transports/UI:** MCP remains the OAuth `crawl:read` surface; `GET /api/admin/housing-crawl` uses the existing `adminAuthMiddleware`. The Next.js server action separately calls `requireAdmin()` before using `INTERNAL_SERVICE_SECRET`. `web/src/app/admin/housing-crawl-panel.tsx` is presentation only.
4. **Paprika:** `internal/observabilitygateway/connector/shorted/housing.go` owns strict response decoding and row projection for five fixed operations. `deploy/shorted-observe/dashboards/shorted-platform-health.json` extends the existing dashboard without replacing unrelated widgets or provider IDs.
5. **BrandBrain:** `agent_crawl_jobs_handler.go` owns the missing queue timestamps, `crawl_jobs_view.go` owns housing-only sampling, and the existing Swift model/view files own queue/runtime presentation. No Shorted client or credential is added.

## Canonical contract to implement before any consumer

Use these semantics consistently rather than deriving new meanings in a UI:

- Top level: `generated_at`, `complete`, `sources`, `notes`, `rigs`, `queue`, `coverage`, `ingest`, `schedules`.
- Source names are exactly `brandbrain_rigs`, `brandbrain_queue`, `shorted_db`, and `house_price_collector_schedules`; statuses are only `available`, `degraded`, `unconfigured`, or `unknown`. `complete` is false whenever a required source is not available. A successful HTTP transport can therefore legitimately return `complete:false`.
- `rigs == nil` means unavailable; a non-nil empty slice means a successful empty fleet. `queue`, `coverage`, and `ingest` are nullable objects. Never turn a failed queue read into `by_status_source:[]`.
- Queue: `measure:"queue_rows"`, `current_catalog:false`, and authoritative housing-only `by_status_source` cells. Do not expose queue completion/coverage percentages.
- Coverage: `observed_at`, `ttl_hours`, `catalog_total`, `observed`, `never_observed`, `fresh`, `stale`, nullable `freshest_age_seconds`/`median_age_seconds`/`oldest_age_seconds`, and `by_state`. `observed + never_observed == catalog_total`; `fresh + stale == observed`; every state's catalog/observed/never/fresh/stale totals reconcile to the overall totals. `age >= TTL` is stale/due. With zero observed targets all three ages are null.
- Ingest: nullable dispatch open/expiring/expired counts, receipt cells for the explicit 1h and 24h windows, quarantine reasons for 24h, nullable latest accepted persisted receipt timestamp, and nullable finalizer watermark/update timestamps. Only receipt rows prove accepted ingest outcomes; failed BrandBrain jobs and expired dispatches are not relabeled as receipt rejections.
- Rig optionality: collector revision/modified/drift, drain enablement/hold, last-run dry-run, current job/phase/round/progress, live counts, Chrome/driver, portals, alarms, ingest probe, and last drain preserve presence. Missing dry-run and missing drain job are unknown, not false.
- Timestamps use RFC3339 strings on Shorted's wire and nullable timestamp columns in Paprika. Ages are numeric seconds. No listing row, address, price, URL, portal content, credential, raw error, or free-form BrandBrain detail enters the response.

## Chunk 1: Shorted shared model, canonical read service, and admin UI

### Task 1: Extract the canonical 500-target catalog without changing collector behavior

**Files:**
- Create: `services/pkg/housingcrawl/catalog.go`
- Create: `services/pkg/housingcrawl/catalog_test.go`
- Modify: `services/pkg/housingcrawl/types.go`
- Modify: `services/house-price-collector/crawl_targets.go`
- Modify: `services/house-price-collector/crawl_listings_targets.go`
- Modify: `services/house-price-collector/crawl_listings_diff.go`
- Modify: `services/house-price-collector/crawl_listings_validate.go`
- Modify: `services/house-price-collector/crawl_resume.go`
- Modify: `services/house-price-collector/crawl_warmcheck.go`
- Modify: `services/house-price-collector/crawl_listings.go`
- Modify: `services/house-price-collector/crawl_freshness.go`
- Modify mechanically where methods are referenced: `services/house-price-collector/crawl_{trace,review,listings,ingest,resume,agent_defer}_test.go` and `crawl_listings_integration_test.go`

- [ ] **Step 1: Write catalog identity tests first**

In `catalog_test.go`, assert `len(CatalogTargets) == 500`, every target has suburb/display/postcode/state/capital, dwellings is nonnegative, `(Suburb, State, Postcode)` and `Target.RegionCode()` are unique, and the first/last catalog entries are exactly the existing Bondi and North Perth records. Include a field-preservation check for Chatswood (`Capital:"1GSYD"`, its existing `Dwellings` value), since those fields currently exist only on the collector type.

- [ ] **Step 2: Run the new test and prove the shared catalog is absent**

```bash
cd /Users/benebsworth/projects/shorted/.worktrees/housing-crawl-status-visibility/services
GOWORK=off go test ./pkg/housingcrawl -run '^TestCatalog' -count=1
```

Expected: FAIL to compile because `CatalogTargets` is not defined.

- [ ] **Step 3: Move the catalog and convert collector-only methods to functions**

Add `Capital string` and `Dwellings int` to shared `housingcrawl.Target`. Move the catalog comments and all 500 positional literals unchanged into exported `var CatalogTargets = []Target{...}` in `catalog.go`.

In `crawl_targets.go`, keep only compatibility definitions and ordinary functions:

```go
type CrawlTarget = housingcrawl.Target
var crawlTargets = housingcrawl.CatalogTargets
func regionCode(t CrawlTarget) string { return t.RegionCode() }
func regionName(t CrawlTarget) string { return t.Display + ", " + t.State + " " + t.Postcode }
```

Because an alias cannot have new methods, change `t.regionCode()`/`t.regionName()` to `regionCode(t)`/`regionName(t)`. Convert `domainSearchURL` and `reaSearchURL` to functions taking `CrawlTarget`, then update the existing URL tests and callers mechanically. Remove `CrawlTarget.lib()` and pass the alias directly to `ApplySweep`/`MatchesTarget`; keep `sweepStatus.lib()` unchanged. Do not alter target ordering, sharding, URL text, validation, or write logic.

- [ ] **Step 4: Run compatibility and catalog tests**

```bash
cd /Users/benebsworth/projects/shorted/.worktrees/housing-crawl-status-visibility/services
gofmt -w pkg/housingcrawl/types.go pkg/housingcrawl/catalog.go pkg/housingcrawl/catalog_test.go house-price-collector/crawl_targets.go house-price-collector/crawl_listings_targets.go house-price-collector/crawl_listings_diff.go house-price-collector/crawl_listings_validate.go house-price-collector/crawl_resume.go house-price-collector/crawl_listings.go house-price-collector/crawl_freshness.go
GOWORK=off go test ./pkg/housingcrawl ./house-price-collector -count=1
```

Expected: PASS; existing target, sharding, portal URL, resume, collector, and dry-run tests remain green.

- [ ] **Step 5: Commit only the catalog extraction**

```bash
cd /Users/benebsworth/projects/shorted/.worktrees/housing-crawl-status-visibility
git add services/pkg/housingcrawl/types.go services/pkg/housingcrawl/catalog.go services/pkg/housingcrawl/catalog_test.go services/house-price-collector/crawl_targets.go services/house-price-collector/crawl_listings_targets.go services/house-price-collector/crawl_listings_diff.go services/house-price-collector/crawl_listings_validate.go services/house-price-collector/crawl_resume.go services/house-price-collector/crawl_warmcheck.go services/house-price-collector/crawl_listings.go services/house-price-collector/crawl_freshness.go services/house-price-collector/crawl_trace_test.go services/house-price-collector/crawl_review_test.go services/house-price-collector/crawl_listings_test.go services/house-price-collector/crawl_ingest_test.go services/house-price-collector/crawl_resume_test.go services/house-price-collector/crawl_agent_defer_test.go services/house-price-collector/crawl_listings_integration_test.go
git diff --cached --stat
git commit -m "refactor(housing): share the canonical crawl target catalog"
```

Before committing, inspect the staged name list and remove any unrelated pre-existing collector change from the index with `git restore --staged <path>`; do not discard its working-tree content.

### Task 2: Share listing-based freshness, TTL, and exact-boundary classification

**Files:**
- Create: `services/pkg/housingcrawl/freshness.go`
- Create: `services/pkg/housingcrawl/freshness_test.go`
- Create: `services/pkg/housingcrawl/freshness_integration_test.go`
- Modify: `services/house-price-collector/crawl_delta.go`
- Modify: `services/house-price-collector/crawl_freshness.go`
- Modify: `services/house-price-collector/crawl_delta_test.go`
- Modify: `services/house-price-collector/crawl_freshness_test.go`

- [ ] **Step 1: Write pure freshness and TTL tests**

Cover all of the following with a fixed UTC clock:
- observed targets: fresh below TTL, stale exactly at TTL, stale above TTL; delta selection uses the same `>=` boundary;
- nil `LastCrawled` increments never-observed, never fresh/stale, and deliberately does not fire the existing oldest-covered alarm;
- zero observed targets produce zero fresh/stale and no baseline ages;
- future timestamps clamp age to zero as before;
- default TTL is 24h, a valid override is honored, and invalid/empty values keep the existing default behavior;
- per-state aggregation sums to catalog totals and includes a state whose rows are all never-observed.

Also add a collector regression test named for the boundary: a row exactly `24h` old is both `StaleOverTTL` and selected as stale. Update only the intentionally changed `>` expectation; preserve churn, cap, ordering, and alarm tests.

- [ ] **Step 2: Prove the new shared API tests fail**

```bash
cd /Users/benebsworth/projects/shorted/.worktrees/housing-crawl-status-visibility/services
GOWORK=off go test ./pkg/housingcrawl -run 'Test(ClassifyFreshness|CatalogCoverage|DeltaTTL)' -count=1
```

Expected: FAIL to compile because the shared freshness API does not exist.

- [ ] **Step 3: Move the query/classifier and leave thin collector wrappers**

In shared `freshness.go`, export `FreshnessRow`, `FreshnessConfig`, `FreshnessReport`, `QueryCatalogFreshness`, `ClassifyFreshness`, and a single `DeltaTTL` parser/default helper. Preserve the existing two aggregate SELECTs and normalized `lower(suburb)|upper(state_code)|trim(postcode)` join. Accept a narrow pgx query interface implemented by both `*pgxpool.Pool` and `pgx.Tx`; do not import collector or BrandBrain code. A `churnDays == 0` call must omit the price-event query.

Classification counts only rows with at least one matching persisted `property_listings` entry as observed. Set stale with `age >= ttl`, add `Fresh = observed - stale`, and retain the existing oldest-covered-only alarm behavior. Keep `OldestSuburb`, age calculations, and median behavior unchanged. Add a pure per-state reducer used by the Shorted read service rather than implementing another freshness definition there.

In the collector, alias `suburbFreshness` to the shared row, forward `queryCatalogFreshness` and `classifyFreshness`, and map the existing configs to shared configs. Both `loadDeltaConfig` and `loadFreshnessConfig` obtain TTL through the shared helper. Keep `runFreshness`, webhook behavior, delta ranking, enqueue selection, and smoke-target selection unchanged.

- [ ] **Step 4: Add an isolated database fixture proving work rows are not coverage**

In `freshness_integration_test.go`, use the existing `testpostgres.Admin("HOUSING_TEST_DB_URL", "HOUSING_TESTCONTAINERS")` pattern and skip cleanly when no fixture is configured. Create only the minimal listing/event tables plus empty stand-in `crawl_jobs`/`crawl_dispatch` tables needed for the scenario. Seed one catalog target with a persisted listing and another with only queued/failed/dispatch work. Assert observed=1 and never-observed=1, then insert an accepted-looking work row without a listing and prove it changes neither count. Seed a price event only when churn is requested and verify `churnDays:0` does not require the event table.

- [ ] **Step 5: Run unit and integration verification**

```bash
cd /Users/benebsworth/projects/shorted/.worktrees/housing-crawl-status-visibility/services
gofmt -w pkg/housingcrawl/freshness.go pkg/housingcrawl/freshness_test.go pkg/housingcrawl/freshness_integration_test.go house-price-collector/crawl_delta.go house-price-collector/crawl_freshness.go house-price-collector/crawl_delta_test.go house-price-collector/crawl_freshness_test.go
GOWORK=off go test ./pkg/housingcrawl ./house-price-collector -count=1
# Optional isolated DB run; never point this at production:
HOUSING_TESTCONTAINERS=1 GOWORK=off go test -tags=testcontainers ./pkg/housingcrawl -run 'Freshness.*Integration' -count=1
```

Expected: unit tests PASS; integration PASS with a disposable container or an explicit skip when that environment is unavailable.

- [ ] **Step 6: Commit only the shared freshness change**

```bash
cd /Users/benebsworth/projects/shorted/.worktrees/housing-crawl-status-visibility
git add services/pkg/housingcrawl/freshness.go services/pkg/housingcrawl/freshness_test.go services/pkg/housingcrawl/freshness_integration_test.go services/house-price-collector/crawl_delta.go services/house-price-collector/crawl_freshness.go services/house-price-collector/crawl_delta_test.go services/house-price-collector/crawl_freshness_test.go
git commit -m "refactor(housing): share catalog freshness and TTL semantics"
```

### Task 3: Extend Shorted's BrandBrain DTOs while preserving unknown optional values

**Files:**
- Modify: `services/shorts/internal/brandbrain/fleet.go`
- Modify: `services/shorts/internal/brandbrain/fleet_contract_test.go`
- Modify: `services/shorts/internal/mcp/admin_crawl_ops.go`
- Modify: `services/shorts/internal/mcp/admin_crawl_contract_test.go`

- [ ] **Step 1: Add failing DTO/projection fixtures**

Extend the real rigs-list fixture with `collector:{revision,modified,app_version}` and drain `held:"circuit"`, plus table-driven last-run payloads with `dry_run:true`, `dry_run:false`, and no `dry_run` key. Add a rig with no `jobs.drain`. Assert true, false, and omitted dry-run remain distinguishable; collector presence and modified presence survive; drain hold is retained; a missing drain leaves enablement and last drain unknown. Add in-flight fixtures with `last_progress_at` absent, JSON null, and the legacy zero timestamp `0001-01-01T00:00:00Z`; all three must project as unknown/omitted, never a real timestamp or fresh progress. Include an optional closed collector drift value if present in the fixture, but do not invent `current`/`behind` when neither drift nor modified evidence exists.

- [ ] **Step 2: Run the focused tests and confirm the fields are currently dropped**

```bash
cd /Users/benebsworth/projects/shorted/.worktrees/housing-crawl-status-visibility/services
GOWORK=off go test ./shorts/internal/brandbrain ./shorts/internal/mcp -run 'Test(ContractRigs|RigStatus|Drain|Collector|DryRun)' -count=1
```

Expected: FAIL on absent DTO fields or false-valued projection assertions.

- [ ] **Step 3: Add minimal optional DTO fields and projection**

Add a collector DTO under `HousingCrawl`, `Held` projection from the existing `DrainSched.Held`, and `DryRun *bool` on `DrainRun`. Use pointers for optional booleans in output (`drain_enabled`, collector `modified`, last-run `dry_run`), so omission is not false. Extend rig output with optional collector/drain hold fields and last-drain dry-run. Normalize `InFlight.LastProgressAt` when nil or `IsZero()` to no reported progress. Keep existing in-flight counts, portal breakers, alarms, and ingest projection. Apply closed-value handling to revision/drift/hold; never serialize raw heartbeat text or errors.

- [ ] **Step 4: Run all BrandBrain-client and MCP contract tests**

```bash
cd /Users/benebsworth/projects/shorted/.worktrees/housing-crawl-status-visibility/services
gofmt -w shorts/internal/brandbrain/fleet.go shorts/internal/brandbrain/fleet_contract_test.go shorts/internal/mcp/admin_crawl_ops.go shorts/internal/mcp/admin_crawl_contract_test.go
GOWORK=off go test ./shorts/internal/brandbrain ./shorts/internal/mcp -count=1
```

Expected: PASS, including true/false/omitted and missing-drain cases.

- [ ] **Step 5: Commit only the DTO change**

```bash
cd /Users/benebsworth/projects/shorted/.worktrees/housing-crawl-status-visibility
git add services/shorts/internal/brandbrain/fleet.go services/shorts/internal/brandbrain/fleet_contract_test.go services/shorts/internal/mcp/admin_crawl_ops.go services/shorts/internal/mcp/admin_crawl_contract_test.go
git commit -m "fix(housing-status): preserve optional rig runtime fields"
```

### Task 4: Add bounded read-only store methods for coverage, expired dispatches, and latest receipt

**Files:**
- Modify: `services/shorts/internal/store/shorts/postgres_crawl_ops.go`
- Modify: `services/shorts/internal/store/shorts/postgres_crawl_ops_integration_test.go`
- Modify: `services/shorts/internal/services/shorts/adapters_crawl_ops.go`
- Modify: `services/shorts/internal/services/shorts/mcp_admin_crawl_ops.go`
- Modify: `services/shorts/internal/services/shorts/serve_wiring_test.go`

- [ ] **Step 1: Write store contract/integration tests first**

Add fixtures for one unexpired open dispatch, one open dispatch expiring within 24h, one expired unclosed dispatch, and one closed dispatch. Assert `CrawlDispatchStatus` returns only the intended three counts and that existing `CrawlDispatchOpen` retains its old two-count behavior. Insert two receipt rows at different times and assert latest accepted receipt is the maximum persisted `created_at`; an empty receipt table returns no timestamp, not epoch. Add a catalog read test proving the store invokes shared `QueryCatalogFreshness` over `housingcrawl.CatalogTargets` inside the existing read-only/5s `crawlOpsRead` path.

- [ ] **Step 2: Run the non-integration contract test and the tagged integration red test**

```bash
cd /Users/benebsworth/projects/shorted/.worktrees/housing-crawl-status-visibility/services
# Compile/run the adapter contract without integration-only fakes:
GOWORK=off go test ./shorts/internal/services/shorts -run 'Test(CrawlStatus|CrawlOpsReachable)' -count=1
# Red integration proof, using this exact same tagged command again after implementation:
GOWORK=off CRAWL_OPS_TESTCONTAINERS=1 go test -v -tags='integration testcontainers' ./shorts/internal/store/shorts -run 'Test(CrawlDispatchStatus|CrawlLatestAcceptedReceipt|CrawlCatalogFreshness)' -count=1
```

Expected: the non-integration adapter test FAILs to compile on the new interface/methods. The integration command FAILs to compile on the new store methods; its verbose output is retained so the later green run can prove each named test was `RUN`/`PASS`, not `SKIP`. The integration file already has `//go:build integration`, and its fixture already reads `CRAWL_OPS_TESTCONTAINERS`; do not substitute the unrelated `HOUSING_TESTCONTAINERS` switch or an untagged command.

- [ ] **Step 3: Implement a separate additive status-store view**

Do not widen `CrawlOpsAdminStore` and break every existing fake. Add a small `CrawlStatusAdminStore` interface with `CrawlCatalogFreshness`, `CrawlDispatchStatus`, and `CrawlLatestAcceptedReceipt`. Implement it on `postgresStore`, forward it through `StoreAdapter`, and add a compile-time assertion in `serve_wiring_test.go`.

`CrawlDispatchStatus` is one SELECT using filtered counts: open = unclosed and unexpired, expiring = open with expiry within 24h, expired = unclosed with `expires_at <= now()`. Keep `CrawlDispatchOpen` as a wrapper for compatibility. Latest receipt is `max(created_at)` from `crawl_ingest_receipts`; no failed-job table is consulted. Catalog read uses `churnDays:0`, shared targets/query, and no listing fields leave the store.

Expose the new view through `adminMCPSource` alongside `CrawlOps()`. A missing view must return nil/unconfigured; it must not panic or produce zeros.

- [ ] **Step 4: Run unit and non-skipped disposable-database tests**

```bash
cd /Users/benebsworth/projects/shorted/.worktrees/housing-crawl-status-visibility/services
gofmt -w shorts/internal/store/shorts/postgres_crawl_ops.go shorts/internal/store/shorts/postgres_crawl_ops_integration_test.go shorts/internal/services/shorts/adapters_crawl_ops.go shorts/internal/services/shorts/mcp_admin_crawl_ops.go shorts/internal/services/shorts/serve_wiring_test.go
GOWORK=off go test ./shorts/internal/store/shorts ./shorts/internal/services/shorts -count=1
# Green integration proof: exactly the red command's env, tags, package and test selector.
GOWORK=off CRAWL_OPS_TESTCONTAINERS=1 go test -v -tags='integration testcontainers' ./shorts/internal/store/shorts -run 'Test(CrawlDispatchStatus|CrawlLatestAcceptedReceipt|CrawlCatalogFreshness)' -count=1
```

Expected: unit tests PASS. The tagged integration command starts only a disposable testcontainer and prints `=== RUN` and `--- PASS` for every selected test, with no selected test reporting `--- SKIP`; inspect that verbose evidence rather than accepting a zero-test/skip success. No production DB access.

- [ ] **Step 5: Commit only the read-store additions**

```bash
cd /Users/benebsworth/projects/shorted/.worktrees/housing-crawl-status-visibility
git add services/shorts/internal/store/shorts/postgres_crawl_ops.go services/shorts/internal/store/shorts/postgres_crawl_ops_integration_test.go services/shorts/internal/services/shorts/adapters_crawl_ops.go services/shorts/internal/services/shorts/mcp_admin_crawl_ops.go services/shorts/internal/services/shorts/serve_wiring_test.go
git commit -m "feat(housing-status): add bounded catalog and ingest reads"
```

### Task 5: Extract the canonical independent-source read service

**Files:**
- Create: `services/shorts/internal/housingcrawlstatus/types.go`
- Create: `services/shorts/internal/housingcrawlstatus/read.go`
- Create: `services/shorts/internal/housingcrawlstatus/read_test.go`
- Modify: `services/shorts/internal/mcp/admin_crawl_ops.go`
- Modify: `services/shorts/internal/mcp/admin_crawl_ops_test.go`

- [ ] **Step 1: Write the source-availability and coverage matrix as failing tests**

Use a fixed `now` and independent fakes with separate rig and queue errors. At minimum:
1. all sources available => `complete:true`, non-nil sections, effective TTL and generated time present;
2. rig success + queue failure => rigs retained, queue null, `brandbrain_rigs:available`, `brandbrain_queue:degraded`, `complete:false`;
3. rig failure + queue success => queue retained, rigs null, rig source degraded, queue available;
4. missing fleet credential => both BrandBrain sources unconfigured while Shorted coverage/ingest still populate;
5. catalog failure + ingest success => coverage null with ingest retained and `shorted_db:degraded`;
6. scheduler failure => schedules null/unavailable while other sections remain;
7. successful empty queue => non-nil queue with empty cells, still explicitly queue rows/not catalog;
8. failed queue => null, never an empty successful queue;
9. no observed targets => null age fields and explicit coverage-gap note, without changing the deliberately quiet collector alarm;
10. fresh full coverage + empty queue has no false degradation based on queue inactivity; busy queue + stale coverage has an explicit stale-coverage note.

Assert state reconciliation, accepted latest receipt/finalizer timestamps, and dispatch expired counts. Validate response JSON with recursive, per-section key allowlists rather than substring prohibition: numeric `counts.listings` is an allowed count. Reject listing-row arrays and structured keys named `property_listings`, `listing_rows`, `display_address`, `listing_url`, `price_display`, `addresses`, `prices`, `credentials`, or raw error fields; also reject portal content and raw fixture error values. Assert no fabricated `not_dispatched`/`target_mismatch`/`dispatch_expired` receipt counts. The allowlist must permit all intended scalar count/timestamp/enum fields while rejecting unexpected nesting.

- [ ] **Step 2: Run the new package test and confirm there is no service yet**

```bash
cd /Users/benebsworth/projects/shorted/.worktrees/housing-crawl-status-visibility/services
GOWORK=off go test ./shorts/internal/housingcrawlstatus -count=1
```

Expected: FAIL because the package/API is absent.

- [ ] **Step 3: Implement DTOs and independent bounded assembly**

Define the contract from the beginning of this plan in `types.go`. Define narrow read-only interfaces for the two BrandBrain calls, catalog read, ingest reads, and scheduler read. `Read` receives already-resolved dependencies, `now`, and effective TTL; it does not read environment or perform writes.

Start rig and queue reads independently, not inside one another's success branch. Read Shorted catalog/ingest and scheduler independently as well. Give each result its own section/source status and merge results without shared mutable map/slice races; either use indexed results with `sync.WaitGroup` or keep sequential calls bounded by the caller context. Preserve per-source existing timeouts (BrandBrain 10s, crawl DB 5s) and the outer MCP/HTTP deadline.

Move `rigStatus`, portal clock logic, receipt aggregation, and closed-word handling into this package. Preserve existing portal behavior (`unknown_clock`, no empty-list-is-clear) and use the new optional fields from Task 3. Queue calls explicitly request `Kind:"housing", Limit:1` and consume only summary counts. Latest accepted receipt evidence remains separate from catalog freshness.

- [ ] **Step 4: Adapt MCP as a thin wrapper, not a second assembler**

Alias the public MCP status output types to the new package where practical so the SDK schema still reflects the response. Replace `crawlStatus`'s assembly with dependency resolution plus `housingcrawlstatus.Read`; keep `crawlStatusTool`, scope `crawl:read`, timeout, and text summary behavior. Update existing MCP fakes to have separate rig/queue failures rather than one shared `listErr`, and keep failures/job/logs/smoke tools unchanged.

- [ ] **Step 5: Run the service and MCP suites**

```bash
cd /Users/benebsworth/projects/shorted/.worktrees/housing-crawl-status-visibility/services
gofmt -w shorts/internal/housingcrawlstatus/*.go shorts/internal/mcp/admin_crawl_ops.go shorts/internal/mcp/admin_crawl_ops_test.go
GOWORK=off go test ./shorts/internal/housingcrawlstatus ./shorts/internal/mcp -count=1
GOWORK=off go test -race ./shorts/internal/housingcrawlstatus -count=1
```

Expected: PASS, including both independent-failure directions and race detection.

- [ ] **Step 6: Commit only the canonical read-service extraction**

```bash
cd /Users/benebsworth/projects/shorted/.worktrees/housing-crawl-status-visibility
git add services/shorts/internal/housingcrawlstatus services/shorts/internal/mcp/admin_crawl_ops.go services/shorts/internal/mcp/admin_crawl_ops_test.go
git commit -m "refactor(housing-status): share the canonical crawl read model"
```

### Task 6: Serve the same model over admin HTTP and prove MCP/HTTP parity

**Files:**
- Create: `services/shorts/internal/services/shorts/housing_crawl_admin.go`
- Create: `services/shorts/internal/services/shorts/housing_crawl_admin_test.go`
- Modify: `services/shorts/internal/services/shorts/mcp_admin_crawl_ops.go`
- Modify: `services/shorts/internal/services/shorts/serve.go`
- Modify: `services/shorts/internal/mcp/admin_crawl_ops_test.go`

- [ ] **Step 1: Write failing handler/auth/parity tests**

Test the handler through `adminAuthMiddleware` with a fixed secret:
- no/wrong secret => 401 and no source read;
- production + missing secret => 403 and no source read;
- correct Bearer or `x-internal-secret` => 200 JSON with `Cache-Control:no-store`;
- POST => 405;
- an HTTP-200 partial response retains `complete:false`, null failed sections, and source warnings.

For parity, invoke MCP `crawlStatus` and the HTTP handler with the same fixed fake dependencies and clock, decode both, and require identical canonical sections. Use the same recursive per-section allowlists as Task 5. The hostile fixture must include a valid numeric `counts.listings:512` and prove it survives, alongside forbidden `property_listings`/`listing_rows` arrays and `display_address`, `listing_url`, `price_display`, `addresses`, `prices`, `credentials`, and raw-error members; assert every forbidden member/value is absent without rejecting the allowed numeric count. Include raw address/price/URL/error strings in those hostile members so value leakage is checked too. Use a closed `generated_at` and injected clock so comparison is deterministic.

- [ ] **Step 2: Run and prove the route is missing**

```bash
cd /Users/benebsworth/projects/shorted/.worktrees/housing-crawl-status-visibility/services
GOWORK=off go test ./shorts/internal/services/shorts ./shorts/internal/mcp -run 'Test(HousingCrawlAdmin|HousingCrawlHTTP|CrawlStatus.*Parity)' -count=1
```

Expected: FAIL because the handler/registration does not exist.

- [ ] **Step 3: Add one shared source builder and the fixed GET handler**

In `mcp_admin_crawl_ops.go`, add a helper on `adminMCPSource` that resolves fleet, status store, catalog, ingest, and schedules into the read service. MCP passes the OAuth user ID for operator attribution. HTTP passes a fixed internal operator identity or no verified email; do not pretend an internal-secret request is a Firebase user.

The handler accepts only GET, sets JSON/no-store headers, applies an outer deadline compatible with existing BrandBrain/DB bounds, obtains TTL via shared `CRAWL_DELTA_TTL_HOURS` parsing, and encodes `housingcrawlstatus.Read`. It returns partial data with HTTP 200 when a source fails; only malformed invocation/auth failures use non-200. Register exactly `/api/admin/housing-crawl` with `adminAuthMiddleware` in `serve.go`. No OPTIONS writer, arbitrary path, MCP proxy, cache, or mutation endpoint is added.

- [ ] **Step 4: Run transport, auth, and regression tests**

```bash
cd /Users/benebsworth/projects/shorted/.worktrees/housing-crawl-status-visibility/services
gofmt -w shorts/internal/services/shorts/housing_crawl_admin.go shorts/internal/services/shorts/housing_crawl_admin_test.go shorts/internal/services/shorts/mcp_admin_crawl_ops.go shorts/internal/services/shorts/serve.go shorts/internal/mcp/admin_crawl_ops_test.go
GOWORK=off go test ./shorts/internal/services/shorts ./shorts/internal/mcp -count=1
```

Expected: PASS; existing admin route auth tests and MCP registry tests stay green.

- [ ] **Step 5: Commit only the HTTP/MCP wiring**

```bash
cd /Users/benebsworth/projects/shorted/.worktrees/housing-crawl-status-visibility
git add services/shorts/internal/services/shorts/housing_crawl_admin.go services/shorts/internal/services/shorts/housing_crawl_admin_test.go services/shorts/internal/services/shorts/mcp_admin_crawl_ops.go services/shorts/internal/services/shorts/serve.go services/shorts/internal/mcp/admin_crawl_ops_test.go
git commit -m "feat(housing-status): expose the shared admin HTTP read"
```

### Task 7: Correct generic crawl job labels, nil-finish health, and read-failure visibility

**Files:**
- Modify: `services/shorts/internal/services/shorts/crawl_jobs.go`
- Modify: `services/shorts/internal/services/shorts/crawl_jobs_test.go`
- Modify: `services/shorts/internal/services/shorts/serve.go`
- Modify: `web/src/app/actions/getJobsOverview.ts`
- Modify: `web/src/app/admin/jobs-overview.tsx`
- Create: `web/src/app/admin/__tests__/jobs-overview.test.tsx`

- [ ] **Step 1: Add failing generic-mapping tests**

Pin all of these:
- `host:"server"` delta/full rows are named server-enqueue operations, not drains;
- `runType:"agent"` non-server rows are named agent/rig drains;
- rig cadence says fleet/server managed and does not claim static launchd cadence;
- `status:"ok", finishedAt:nil` yields both `HealthUnknown` and `lastRunStatus:"unknown"`, with no last-success timestamp;
- a finished fresh `ok` row retains existing health/success behavior;
- a crawl status store read failure sets response `incomplete:true` and a fixed note rather than silently omitting the rows;
- other job rows and GCP `stale` behavior are unchanged.

On the web side, render an overview with `incomplete:true` and assert the warning/notes are visible; do not turn missing rows into healthy jobs.

- [ ] **Step 2: Run the focused Go/Jest tests before implementation**

```bash
cd /Users/benebsworth/projects/shorted/.worktrees/housing-crawl-status-visibility/services
GOWORK=off go test ./shorts/internal/services/shorts -run 'TestCrawl' -count=1
cd ../web
npm test -- --runInBand src/app/admin/__tests__/jobs-overview.test.tsx
```

Expected: FAIL on the old nil-finish behavior/missing response fields; the new Jest file fails until the warning exists.

- [ ] **Step 3: Make the minimal mapping and response changes**

Make the nil-finish check explicit for `ok` in both health and last-run mapping. Change only the labels/cadence text named in the spec; retain cutover/retirement logic. Change `crawlJobStatuses` to return an error to `/api/admin/jobs`, log it server-side, and add `incomplete` plus fixed `notes` to that response while leaving other jobs available. Mirror those fields in `JobsOverview` and display a warning in `JobsOverview`.

Do not expose new raw error/detail/host/log URL fields. The dedicated housing panel provides the corrected operational detail.

- [ ] **Step 4: Run backend and frontend regression tests**

```bash
cd /Users/benebsworth/projects/shorted/.worktrees/housing-crawl-status-visibility/services
gofmt -w shorts/internal/services/shorts/crawl_jobs.go shorts/internal/services/shorts/crawl_jobs_test.go shorts/internal/services/shorts/serve.go
GOWORK=off go test ./shorts/internal/services/shorts -count=1
cd ../web
npm test -- --runInBand src/app/admin/__tests__/jobs-overview.test.tsx
```

Expected: PASS.

- [ ] **Step 5: Commit only generic-job corrections**

```bash
cd /Users/benebsworth/projects/shorted/.worktrees/housing-crawl-status-visibility
git add services/shorts/internal/services/shorts/crawl_jobs.go services/shorts/internal/services/shorts/crawl_jobs_test.go services/shorts/internal/services/shorts/serve.go web/src/app/actions/getJobsOverview.ts web/src/app/admin/jobs-overview.tsx web/src/app/admin/__tests__/jobs-overview.test.tsx
git commit -m "fix(admin): correct generic housing crawl job status"
```

### Task 8: Add the admin-only Housing crawl panel and shared Terraform TTL value

**Files:**
- Create: `web/src/app/actions/getHousingCrawl.ts`
- Create: `web/src/app/actions/__tests__/getHousingCrawl.test.ts`
- Create: `web/src/app/admin/housing-crawl-panel.tsx`
- Create: `web/src/app/admin/__tests__/housing-crawl-panel.test.tsx`
- Modify: `web/src/app/admin/page.tsx`
- Modify: `terraform/environments/prod/main.tf`
- Modify: `terraform/modules/house-price-collector/main.tf`
- Modify: `terraform/modules/house-price-collector/variables.tf`
- Modify: `terraform/modules/house-price-collector/server-jobs.test.mjs`
- Modify: `terraform/modules/shorts-api/main.tf`
- Modify: `terraform/modules/shorts-api/variables.tf`
- Create: `terraform/modules/shorts-api/housing-crawl-status.test.mjs`

- [ ] **Step 1: Write failing server-action and panel tests**

Mock `requireAdmin`, `SHORTS_API_URL`, and `fetch` following the existing admin action tests. Assert the action calls `requireAdmin()` before fetch, sends both Bearer and `x-internal-secret`, uses GET/no-store to exactly `/api/admin/housing-crawl`, preserves nulls/optional booleans, and returns an explicit error state on transport/non-2xx failure.

Panel fixtures must prove:
- true dry-run renders a visible `DRY RUN` badge; false renders not-dry-run; omitted renders unknown/`—`, never false;
- stale catalog + busy queue reads degraded because coverage is stale, not because queue rows are called coverage;
- fresh full coverage + empty queue can read healthy;
- source degraded/unconfigured/unavailable states render a visible warning beside the affected data;
- observed/fresh/stale/never-observed and per-state counts, evidence TTL, queue measure, portal breakers, accepted/blocked/partial receipts, quarantine, latest accepted receipt, and finalizer timestamps appear;
- null ages, counts, timestamps, in-flight values, and drain enablement render `—`, not zero/false;
- action failure renders an explicit unavailable card.

Add source-level Terraform tests that fail until both modules accept a numeric `crawl_delta_ttl_hours` default 24, prod supplies one local to both modules, and each deployment sets `CRAWL_DELTA_TTL_HOURS` from that same value. Keep the schedule set, pause flags, and property-resolve overrides unchanged.

- [ ] **Step 2: Run all new tests before implementation**

```bash
cd /Users/benebsworth/projects/shorted/.worktrees/housing-crawl-status-visibility/web
npm test -- --runInBand src/app/actions/__tests__/getHousingCrawl.test.ts src/app/admin/__tests__/housing-crawl-panel.test.tsx
cd ..
node --test terraform/modules/house-price-collector/server-jobs.test.mjs terraform/modules/shorts-api/housing-crawl-status.test.mjs
```

Expected: FAIL because the action/panel and Terraform wiring are absent.

- [ ] **Step 3: Implement the read action and presentation-only panel**

Create typed nullable TypeScript interfaces matching the canonical JSON. Use `cache`, `requireAdmin`, `SHORTS_API_URL`, `retryWithBackoff`, and the same internal-secret headers/no-store/browser-compatible UA pattern as `getJobsOverview`; no secret reaches a client component. Return either data or an explicit error state rather than fabricating an empty healthy response.

Build `HousingCrawlPanel` with existing shadcn `Card`, `Badge`, and `Table` primitives. Keep it server-renderable/pure: no crawl controls and no queue percentage. Show source warnings first, then rig state/current operation/dry-run/progress, catalog overall/per-state coverage, queue cells labeled `queue rows`, portal breakers, and ingest/finalization with their 1h/24h evidence windows. Centralize a `displayUnknown`/`formatCount` helper so null becomes `—`.

In `page.tsx`, add `getHousingCrawl()` to the existing `Promise.all` and render the dedicated panel near `JobsOverview` without changing the generic fleet-health computation.

- [ ] **Step 4: Wire one Terraform TTL value without changing writers/schedules**

Add validated positive-integer module inputs (whole hours, default 24; zero and negative values are rejected), set `CRAWL_DELTA_TTL_HOURS` on the existing collector Cloud Run Job and shorts API Cloud Run Service, and pass one prod local to both modules. Do not add it only to a scheduler override: both the API and every collector freshness/delta invocation must agree. Do not change `server_crawl_schedules`, cadence, paused values, or `CRAWL_DRY_RUN`.

- [ ] **Step 5: Run focused and broader checks**

```bash
cd /Users/benebsworth/projects/shorted/.worktrees/housing-crawl-status-visibility/web
npm test -- --runInBand src/app/actions/__tests__/getHousingCrawl.test.ts src/app/admin/__tests__/housing-crawl-panel.test.tsx src/app/admin/__tests__/jobs-overview.test.tsx
npm run lint -- --no-cache
cd ..
node --test terraform/modules/house-price-collector/server-jobs.test.mjs terraform/modules/shorts-api/housing-crawl-status.test.mjs
terraform -chdir=terraform/environments/prod fmt -check
terraform -chdir=terraform/environments/prod init -backend=false -input=false
terraform -chdir=terraform/environments/prod validate
```

Expected: tests/lint/validate PASS. Terraform init/validate are local only; do not plan or apply against production in this task.

- [ ] **Step 6: Commit only the admin panel and TTL wiring**

```bash
cd /Users/benebsworth/projects/shorted/.worktrees/housing-crawl-status-visibility
git add web/src/app/actions/getHousingCrawl.ts web/src/app/actions/__tests__/getHousingCrawl.test.ts web/src/app/admin/housing-crawl-panel.tsx web/src/app/admin/__tests__/housing-crawl-panel.test.tsx web/src/app/admin/page.tsx terraform/environments/prod/main.tf terraform/modules/house-price-collector/main.tf terraform/modules/house-price-collector/variables.tf terraform/modules/house-price-collector/server-jobs.test.mjs terraform/modules/shorts-api/main.tf terraform/modules/shorts-api/variables.tf terraform/modules/shorts-api/housing-crawl-status.test.mjs
git commit -m "feat(admin): add truthful housing crawl visibility"
```

## Chunk 2: Paprika connector/dashboard and BrandBrain agent accuracy

### Task 9: Add Paprika's five fixed, schema-checked housing operations

**Files:**
- Create: `internal/observabilitygateway/connector/shorted/housing.go`
- Create: `internal/observabilitygateway/connector/shorted/housing_test.go`
- Create: `internal/observabilitygateway/connector/shorted/testdata/housing_status_full.json`
- Create: `internal/observabilitygateway/connector/shorted/testdata/housing_status_partial.json`
- Modify: `internal/observabilitygateway/connector/shorted/application.go`
- Modify: `internal/observabilitygateway/connector/shorted/frame.go`
- Modify: `internal/observabilitygateway/connector/shorted/application_test.go`
- Modify: `docs/guides/shorted-provider.md`

- [ ] **Step 1: Record full and HTTP-200-partial fixtures and failing operation tests**

The full fixture contains two rigs/portals, queue cells, overall/per-state coverage, dispatch/receipt/quarantine/finalizer evidence, all source states, true/false dry-run values, and real zero counts. The partial fixture has `complete:false`, absent/null rigs/queue/coverage, null measurements, a degraded `brandbrain_queue`, and an available Shorted ingest section.

For each operation assert the request is GET with no body to exactly `/api/admin/housing-crawl`, uses `adminToken` (never `apiToken`), and returns `StateOK` for valid HTTP-200 partial data:
- `admin_housing_rigs`: one row per rig/portal, plus one rig row with null portal fields when no portals are reported;
- `admin_housing_queue`: one row per status/source with `measure=queue_rows` and `current_catalog=false`;
- `admin_housing_coverage`: one overall plus per-state rows;
- `admin_housing_ingest`: summary plus explicit 1h/24h receipt rows;
- `admin_housing_sources`: one row per source with generated time and complete flag.

Every row carries `generated_at`, `complete`, `section_status`, and its relevant source status. For a null/absent section emit exactly one explicit `section_status:"unknown"` row with null measurements, never zero rows and never zero-valued measurements. Preserve false versus null dry-run and zero versus null counts.

- [ ] **Step 2: Add rejection/regression tests**

Reject malformed JSON, duplicate keys, wrong scalar types, missing/invalid `generated_at` or `complete`, invalid source statuses, invalid receipt windows/statuses, and non-finite numbers without returning raw backend text. Add the five operation names with arbitrary `args`, paths, headers, and unsupported operations to the denied-shape tests and prove no backend call occurs. Re-run the existing `admin_jobs`/`admin_issues`/`admin_fleet` tests unchanged to prove they still work.

- [ ] **Step 3: Run the new tests before implementation**

```bash
cd /Users/benebsworth/projects/paprika
GOWORK=off go test ./internal/observabilitygateway/connector/shorted -run 'Test(AdminHousing|DeniedShapes|AdminReads)' -count=1
```

Expected: FAIL because the operations/projections are absent.

- [ ] **Step 4: Implement strict housing response decode and row projection in a focused file**

Register all five operations with the same fixed path, `admin:true`, no args, and explicit field schemas. Add a narrow `operation` discriminator and an early `decodeFrame` branch to `decodeHousingFrame`; leave public Connect and generic admin projections untouched.

Use the existing bounded response/strict unique-key helpers plus typed DTOs. Require the top-level envelope and source vocabulary, but allow nullable/absent data sections as the partial contract requires. Build rows only from allowlisted scalar fields. Use `frameBuilder.add` so timestamps, nulls, cell caps, and row truncation retain existing dataframe semantics. Do not expose notes as untrusted instructions, raw error text, listing fields, or collector free text.

For `admin_fleet` compatibility, make the new generic-job `incomplete` response flag produce degraded rather than healthy status and add an allowlisted `incomplete:boolean` field to generic job frames; do not start serializing the previously omitted free-form `message`, host, execution identity, or log URL.

- [ ] **Step 5: Document and run connector/regression checks**

Add the fixed endpoint, credential behavior, five operations, queue-versus-catalog meaning, evidence windows, and unknown-row semantics to `docs/guides/shorted-provider.md`. Then run:

```bash
cd /Users/benebsworth/projects/paprika
gofmt -w internal/observabilitygateway/connector/shorted/{housing.go,housing_test.go,application.go,application_test.go,frame.go}
GOWORK=off go test ./internal/observabilitygateway/connector/shorted -count=1
GOWORK=off go test ./internal/observabilitygateway/... -count=1
go vet ./internal/observabilitygateway/...
```

Expected: PASS; existing admin operations and arbitrary-path denials remain intact.

- [ ] **Step 6: Commit only the Paprika connector/docs change**

```bash
cd /Users/benebsworth/projects/paprika
git add internal/observabilitygateway/connector/shorted docs/guides/shorted-provider.md
git commit -m "feat(observe): add truthful Shorted housing crawl reads"
```

### Task 10: Extend `shorted-platform-health` with coverage and explicit source warnings

**Files:**
- Modify: `deploy/shorted-observe/dashboards/shorted-platform-health.json`
- Modify: `deploy/shorted-observe/README.md`
- Create: `hack/shorted-queries/housing-dashboard.test.mjs`
- Create: `hack/shorted-queries/fixtures/housing-dashboard-cases.json`

**Required skills/procedure:** read and follow Paprika's `.agents/skills/paprika-dashboard-design/SKILL.md` and `plugins/paprika-observe/skills/paprika-observe/SKILL.md`; use the served `get_insights_schema` guidance before authoring. Do not replace the dashboard wholesale or invent provider/saved-query IDs.

- [ ] **Step 1: Write dashboard contract tests before editing the document**

Parse the JSON and require:
- existing IDs/widgets/variables/provider IDs remain, including `admin_jobs`;
- new widgets use only the five new operations on the existing Shorted admin provider;
- coverage observed/fresh/stale/never-observed and freshness/run-age widgets exist;
- rig state/dry-run/current operation, portal breakers, queue activity, ingest outcomes, quarantine/finalizer evidence exist;
- a source-status warning table is present beside the data widgets and includes `complete`, source name/status, and generated time;
- queue titles/descriptions say queue rows/activity, never catalog coverage or completion;
- no layout overlaps, duplicate IDs, missing columns, undeclared variables, or new hardcoded credentials are introduced;
- fixture cases cover fresh, stale, active, failed, expired, partial, unknown, true-zero, and null values with expected widget evidence rather than a synthetic claim of live health.

- [ ] **Step 2: Run the failing dashboard test and baseline lint**

```bash
cd /Users/benebsworth/projects/paprika
node --test hack/shorted-queries/housing-dashboard.test.mjs
go run ./cmd/paprika-insights lint deploy/shorted-observe/dashboards/shorted-platform-health.json
```

Expected: the new test FAILs on missing widgets; record any pre-existing lint findings so they are not mistaken for regressions.

- [ ] **Step 3: Extend the existing dashboard minimally**

Keep all current platform/API/enrichment/generic-job widgets. Add a compact housing section with:
1. source-status warning panel;
2. catalog observed/fresh/stale/never-observed and TTL/run-age stats;
3. current rig state/current job/last progress/dry-run table and portal breaker table;
4. queue status/source counts explicitly labeled queue rows;
5. COMPLETE/PARTIAL/BLOCKED receipt windows, dispatch expiry, quarantine, latest accepted receipt, and finalizer freshness.

Use existing `stat` and `plugin/record-table` families, compact density, measured heights, status-badge mappings, and null-preserving values. Do not create history from a current snapshot, draw decorative percentages, or label an empty queue as unhealthy by itself. Update `deploy/shorted-observe/README.md` to describe the four evidence classes and the fixed admin read.

- [ ] **Step 4: Run document, connector, and local visual verification**

```bash
cd /Users/benebsworth/projects/paprika
node --test hack/shorted-queries/*.test.mjs
go run ./cmd/paprika-insights lint deploy/shorted-observe/dashboards/shorted-platform-health.json
go run ./cmd/paprika-insights lint --served-schema-examples ui/src/features/insights/repository-examples/catalog.json internal/insights/starters
GOWORK=off go test ./internal/observabilitygateway/connector/shorted -count=1
bash deploy/shorted-observe/check.sh
```

Expected: PASS with no new lint errors. Then render the reviewed dashboard/fixtures in the Insights playground or isolated renderer at 1512, 1024, 768, and 390 px in light and dark; open the screenshots and check clipping, overflow, empty bands, table height, and null/unknown display. Record unrun visual gates honestly rather than claiming a JSON lint proves rendering.

- [ ] **Step 5: Commit only the reviewed dashboard/source documentation/tests**

```bash
cd /Users/benebsworth/projects/paprika
git add deploy/shorted-observe/dashboards/shorted-platform-health.json deploy/shorted-observe/README.md hack/shorted-queries/housing-dashboard.test.mjs hack/shorted-queries/fixtures/housing-dashboard-cases.json
git commit -m "feat(observe): show housing coverage and crawl evidence"
```

Do not apply the dashboard in this task; live authoring is in Task 16 and requires the exact current ETag and explicit approval.

### Task 11: Serialize BrandBrain agent queue timestamps through the Go runtime

**Files:**
- Modify: `backend/internal/adapters/http/agent_crawl_jobs_handler.go`
- Modify: `backend/internal/adapters/http/agent_crawl_jobs_handler_test.go`
- Modify: `backend/cmd/agent/crawl_jobs_view.go`
- Modify: `backend/cmd/agent/crawl_jobs_view_test.go`
- Modify: `backend/cmd/agent/diag.go`

- [ ] **Step 1: Add failing backend DTO and runtime forwarding tests**

Construct a domain crawl job with distinct created/updated/started/completed times and assert `toCrawlJobDTO` emits RFC3339 `started_at`/`completed_at`; nil values remain absent/null and are not epoch. Add a `crawlJobView` JSON decode test and a `DiagServer.crawlJobsInfo` test proving both timestamps survive the backend DTO -> runtime cache -> `/status` map path. Include a pending job with neither timestamp.

- [ ] **Step 2: Run focused tests and confirm the current drop**

```bash
cd /Users/benebsworth/projects/brandbrain/backend
GOWORK=off go test ./internal/adapters/http ./cmd/agent -run 'Test(CrawlJob.*Timestamp|CrawlJobView.*Timestamp|CrawlJobsInfo)' -count=1
```

Expected: FAIL because `crawlJobDTO`/`crawlJobView`/`crawlJobsInfo` omit the fields.

- [ ] **Step 3: Add only the two existing domain timestamps**

Add optional string fields to `crawlJobDTO` and populate them with the existing time formatting helper style. Add optional `time.Time` fields to `crawlJobView`, then format them in `crawlJobsInfo` only when non-nil/non-zero. Do not change the public Google-service-account DTO, fleet DTO, queue summary, lease behavior, or auth.

- [ ] **Step 4: Run backend/runtime suites**

```bash
cd /Users/benebsworth/projects/brandbrain/backend
gofmt -w internal/adapters/http/agent_crawl_jobs_handler.go internal/adapters/http/agent_crawl_jobs_handler_test.go cmd/agent/crawl_jobs_view.go cmd/agent/crawl_jobs_view_test.go cmd/agent/diag.go
GOWORK=off go test ./internal/adapters/http ./cmd/agent -count=1
```

Expected: PASS.

- [ ] **Step 5: Commit only timestamp forwarding**

```bash
cd /Users/benebsworth/projects/brandbrain
git add backend/internal/adapters/http/agent_crawl_jobs_handler.go backend/internal/adapters/http/agent_crawl_jobs_handler_test.go backend/cmd/agent/crawl_jobs_view.go backend/cmd/agent/crawl_jobs_view_test.go backend/cmd/agent/diag.go
git commit -m "fix(agent): preserve crawl queue start and finish times"
```

This backend change must deploy before the macOS release that depends on it; do not release anything in this task.

### Task 12: Restrict Go runtime sample-derived metrics to housing rows and label sample completeness

**Files:**
- Modify: `backend/cmd/agent/crawl_jobs_view.go`
- Modify: `backend/cmd/agent/crawl_jobs_view_test.go`
- Modify: `backend/cmd/agent/diag.go`

- [ ] **Step 1: Add mixed-kind failing tests**

Use housing and brand-discovery rows with different states, statuses, result summaries, and expired leases. Assert:
- `ByKindStatus` still retains separate server kinds;
- `ByStateStatus`, result totals, and expired-claim count include only `kind:"housing"`;
- `TotalSampled` counts only decoded housing rows, not all rows;
- recent rows shown by the real-estate view contain only housing work;
- nil leases and terminal rows are not expired claims;
- `SampleComplete` is true only when an authoritative server summary exists and the housing sample covers the whole housing queue; it is false/unknown when summary is absent or the sample is truncated;
- sample-derived expired claims are never subtracted from whole-queue `in_progress` counts.

- [ ] **Step 2: Run the focused tests before implementation**

```bash
cd /Users/benebsworth/projects/brandbrain/backend
GOWORK=off go test ./cmd/agent -run 'Test(AggregateCrawlJobs|ComputeByStateStatus|ComputeCrawlJobsTotals|CountStaleActive|BuildCrawlJobsSummary)' -count=1
```

Expected: FAIL on mixed-kind contamination/sample-completeness assertions.

- [ ] **Step 3: Filter once at the sample boundary and preserve authoritative counts**

In `buildCrawlJobsSummary`/`aggregateCrawlJobs`, derive a housing-only sample for `ByStateStatus`, `Recent`, `Totals`, `StaleActive`, and `TotalSampled`; preserve the existing whole-server `ByKindStatus` map. Add an explicit optional/known sample-completeness field to the cached/wire summary and set it only from server-summary presence plus `TotalSampled >= wholeHousingQueueTotal`. Do not infer a complete sample from the fallback counts generated from that same sample.

Keep expired claims as a separate sampled measurement. Remove any live-active derivation from this Go model rather than subtracting sampled expiries from whole-queue counts. Do not change `crawlJobsListLimit`, polling cadence, queue requests, or backend status filters.

- [ ] **Step 4: Run runtime tests including race detection**

```bash
cd /Users/benebsworth/projects/brandbrain/backend
gofmt -w cmd/agent/crawl_jobs_view.go cmd/agent/crawl_jobs_view_test.go cmd/agent/diag.go
GOWORK=off go test ./cmd/agent -count=1
GOWORK=off go test -race ./cmd/agent -run 'CrawlJobs' -count=1
```

Expected: PASS.

- [ ] **Step 5: Commit only housing-sample corrections**

```bash
cd /Users/benebsworth/projects/brandbrain
git add backend/cmd/agent/crawl_jobs_view.go backend/cmd/agent/crawl_jobs_view_test.go backend/cmd/agent/diag.go
git commit -m "fix(agent): keep housing queue samples housing-only"
```

### Task 12A: Preserve tri-state dry-run and optional progress at the BrandBrain producer boundary

**Files:**
- Modify: `backend/internal/domain/housing_crawl_heartbeat.go`
- Modify: `backend/internal/domain/housing_crawl_heartbeat_test.go`
- Modify: `backend/internal/domain/housing_crawl_alarms_test.go`
- Modify: `backend/cmd/agent/housing_crawl_policy.go`
- Modify: `backend/cmd/agent/housing_crawl_policy_test.go`
- Modify: `backend/cmd/agent/housing_crawl_controller.go`
- Modify: `backend/cmd/agent/housing_crawl_state.go`
- Modify: `backend/cmd/agent/housing_crawl_commands_test.go`
- Modify: `backend/cmd/agent/housing_crawl_review_test.go`
- Modify: `backend/cmd/agent/housing_crawl_test.go`
- Modify: `backend/internal/adapters/http/fleet_housing_heartbeat_test.go`
- Modify: `backend/internal/adapters/http/housing_crawl_handler.go`
- Modify: `backend/internal/adapters/http/housing_crawl_handler_test.go`
- Modify: `backend/internal/adapters/postgres/housing_crawl_repository.go`
- Modify: `backend/internal/adapters/postgres/housing_crawl_repository_pg_test.go`

- [ ] **Step 1: Add failing presence and Go serialization round-trip tests**

Test `json.Marshal` + `json.Unmarshal` and `ParseHousingCrawlHeartbeat` for each distinct last-run state: `DryRun:nil` omits `dry_run`, `DryRun:&true` emits `true`, and `DryRun:&false` emits explicit `false`. Decode each result again and compare pointer presence/value; a false value must not disappear through `omitempty`. Extend `SanitizeHousingCrawlResource` tests to prove canonicalization preserves all three states, and drive the existing fleet rig heartbeat/list path to prove `resources.housing_crawl.jobs.drain.last.dry_run` reaches fleet output unchanged.

Add `housingPersisted.save`/`loadHousingPersisted` round trips for nil/true/false, then reload the controller and assert its heartbeat retains the same state. Existing on-disk records without `dry_run` remain legacy unknown; do not migrate them to false. A newly completed live scheduled or manual run records explicit false, a new dry run records true, and a failed-to-start record with no effective run keeps unknown. Keep the state schema at 1 because pointer presence is backward-compatible.

For progress, round-trip in-flight `last_progress_at` present, absent, and zero. The domain producer type must permit absence, and zero time must never serialize as fresh evidence. Controller tests cover a running phase reporting `time.Time{}` and prove the heartbeat omits/nulls the field instead of emitting year 1. Orphan/controller-failure heartbeat tests continue to carry their diagnostic phase without implying executable work.

Add explicit server-boundary tests in the HTTP and PostgreSQL owners. `housingFingerprint` must be deterministic for the same input and encode nil, false, and true as three different fixed tokens (`unknown`, `false`, `true`), so a legacy unknown and a new live run cannot collapse into the same write-suppression fingerprint. Never format a `*bool` with `%t`. Repository fixtures must apply nil/true/false heartbeats to isolated schemas and prove: nil writes the legacy non-dry `dry_run:false` SQL value and retains legacy newest-run/alarm behavior; explicit false does the same; only non-nil true is treated as dry and excluded from alarm clearing/raising and non-dry newest-run evidence. No test may pass a nil pointer into the `BOOLEAN NOT NULL` column. Update `dryRunOf` and existing PG fixtures to use pointer helpers, and keep the existing run-history DTO/alarm assertions covered.

- [ ] **Step 2: Run the producer contract tests before implementation**

```bash
cd /Users/benebsworth/projects/brandbrain/backend
GOWORK=off go test ./internal/domain ./cmd/agent ./internal/adapters/http ./internal/adapters/postgres -run 'Test(HousingCrawl.*(Presence|RoundTrip|DryRun|Progress)|DryFlagIsRecordedAndReported)' -count=1
```

Expected: FAIL on the current non-pointer dry-run fields and non-optional `last_progress_at`, including the explicit-false and zero-time assertions.

- [ ] **Step 3: Change presence at the existing producer seams only**

Change `domain.HousingCrawlResult.DryRun` and the collector's persisted `housingLastRun.DryRun` to `*bool` with `json:"dry_run,omitempty"`. At `finishLocked`, allocate a pointer from the known `dry` argument for every newly finished run so live=false is explicit; copy the pointer through `Heartbeat` without collapsing nil. `recordFailedStartLocked` leaves it nil because no effective run completed. Keep `runningDry`, `cycleStartDry`, spawn arguments, and portal suppression as known booleans for the current process; this task changes reporting/persistence, not execution policy.

Change `domain.HousingCrawlInFlight.LastProgressAt` to `*time.Time` with `json:"last_progress_at,omitempty"`. In `Heartbeat`, populate it only when the running phase's timestamp is non-zero; nil/zero stays unknown. Do not change the phase/job values used to diagnose orphans or controller failures. Update domain validation and all Go call sites for pointer presence.

Define one explicit server-boundary conversion for the pointer rather than relying on formatting or pgx inference: `dry := last.DryRun != nil && *last.DryRun`, so only non-nil true is dry. In `housing_crawl_handler.go`, use a separate deterministic fingerprint switch for nil/false/true (`unknown`/`false`/`true`), never `%t` on the pointer. In `housing_crawl_repository.go`, pass the converted non-pointer bool to `housingRunInsertSQL` and use that same bool in the alarm/newest-run branch. This preserves legacy nil behavior at the existing server run-history/alarm boundary: nil stores false and is handled as non-dry exactly as the pre-pointer producer behaved, while nil and false remain distinct in the heartbeat fingerprint so a new explicit-live result is not suppressed as unchanged. Do not pass nil into `rig_housing_crawl_runs.dry_run` (`BOOLEAN NOT NULL`), and do not turn the separate server-side run-history DTO/alarm models into tri-state types in this change.

- [ ] **Step 4: Run the producer and full affected-package suites**

```bash
cd /Users/benebsworth/projects/brandbrain/backend
gofmt -w internal/domain/housing_crawl_heartbeat.go internal/domain/housing_crawl_heartbeat_test.go internal/domain/housing_crawl_alarms_test.go cmd/agent/housing_crawl_policy.go cmd/agent/housing_crawl_policy_test.go cmd/agent/housing_crawl_controller.go cmd/agent/housing_crawl_state.go cmd/agent/housing_crawl_commands_test.go cmd/agent/housing_crawl_review_test.go cmd/agent/housing_crawl_test.go internal/adapters/http/fleet_housing_heartbeat_test.go internal/adapters/http/housing_crawl_handler.go internal/adapters/http/housing_crawl_handler_test.go internal/adapters/postgres/housing_crawl_repository.go internal/adapters/postgres/housing_crawl_repository_pg_test.go
GOWORK=off go test ./internal/domain ./cmd/agent ./internal/adapters/http ./internal/adapters/postgres -count=1
GOWORK=off go test -race ./cmd/agent -run 'Test(HousingCrawl|DryRun|DryFlag)' -count=1
```

Expected: PASS, with nil/true/false and present/absent/zero progress preserved by every round trip. HTTP fingerprint and server conversion cases pass; PostgreSQL fixtures prove nil and explicit false preserve legacy non-dry behavior, only true is dry, and no nil reaches `BOOLEAN NOT NULL`. The existing dry-run alarm exclusion and dry-run portal-event suppression remain green.

- [ ] **Step 5: Commit only the producer contract correction**

```bash
cd /Users/benebsworth/projects/brandbrain
git add backend/internal/domain/housing_crawl_heartbeat.go backend/internal/domain/housing_crawl_heartbeat_test.go backend/internal/domain/housing_crawl_alarms_test.go backend/cmd/agent/housing_crawl_policy.go backend/cmd/agent/housing_crawl_policy_test.go backend/cmd/agent/housing_crawl_controller.go backend/cmd/agent/housing_crawl_state.go backend/cmd/agent/housing_crawl_commands_test.go backend/cmd/agent/housing_crawl_review_test.go backend/cmd/agent/housing_crawl_test.go backend/internal/adapters/http/fleet_housing_heartbeat_test.go backend/internal/adapters/http/housing_crawl_handler.go backend/internal/adapters/http/housing_crawl_handler_test.go backend/internal/adapters/postgres/housing_crawl_repository.go backend/internal/adapters/postgres/housing_crawl_repository_pg_test.go
git commit -m "fix(agent): preserve dry-run and progress presence"
```

This producer/backend change is a prerequisite for consumer Tasks 13–14 and is included in Task 16's backend-before-app rollout gate. Older persisted records and older producers remain unknown rather than being rewritten as live=false.

### Task 13: Rename Swift queue presentation and remove lease-derived live activity

**Files:**
- Modify: `desktop/macos/BrandBrainAgent/Sources/BrandBrainAgent/Models/RuntimeModels.swift`
- Modify: `desktop/macos/BrandBrainAgent/Sources/BrandBrainAgent/Views/RealEstateView.swift`
- Modify: `desktop/macos/BrandBrainAgent/Sources/BrandBrainAgent/Views/CrawlStateCoverageView.swift`
- Modify: `desktop/macos/BrandBrainAgent/Sources/BrandBrainAgent/Views/CrawlProgressBar.swift`
- Modify: `desktop/macos/BrandBrainAgent/Tests/BrandBrainAgentTests/RealEstateProgressTests.swift`
- Create: `desktop/macos/BrandBrainAgent/Tests/BrandBrainAgentTests/RealEstatePresentationTests.swift`

- [ ] **Step 1: Write failing model/presentation tests**

Update the math tests to assert terminal share is `succeeded+failed` but is named terminal queue share, success is `succeeded/(succeeded+failed)` only when terminal rows exist, and failed rows never appear in a covered count. Add presentation tests for exact user-facing labels: `Terminal queue share`, `terminal queue rows`, `Terminal queue success`, `Queue rows by state`, `claimed`, and `expired claims (sampled)` when incomplete. Assert no queue view calls `liveActiveCount` or renders `LivePulse` based on queue rows, and no accessibility label calls terminal rows “suburbs done” or “coverage”.

Add decode tests for `started_at`, `completed_at`, optional stale-active count, and sample completeness. An older runtime with no expired-claim field renders unknown, not zero; an incomplete sample never presents expired claims as a whole-queue total.

- [ ] **Step 2: Run the focused Swift tests before implementation**

```bash
cd /Users/benebsworth/projects/brandbrain/desktop/macos/BrandBrainAgent
swift test --filter RealEstateProgressTests
swift test --filter RealEstatePresentationTests
```

Expected: FAIL on the old coverage/live-active names and behavior.

- [ ] **Step 3: Make the minimal model/view corrections**

Keep the existing terminal math but rename presentation, not the underlying queue statuses. Show `in_progress` as claimed. Remove `liveActiveCount` and the queue-only pulse; do not subtract sampled expired claims from authoritative claimed counts, and do not draw sampled expired claims as extra queue segments (they are already part of the claimed whole-queue count). Render expired claims separately with `(sampled)` unless the sample is complete, and keep missing values unknown. Rename state coverage comments/accessibility to queue-row language and failed/terminal segments accurately. Keep started/completed rendering, now backed by Task 11, and remove obsolete “always nil” comments.

Do not add catalog coverage to the macOS app and do not add Shorted credentials/imports.

- [ ] **Step 4: Run focused and full Swift verification**

```bash
cd /Users/benebsworth/projects/brandbrain/desktop/macos/BrandBrainAgent
swift test --filter RealEstateProgressTests
swift test --filter RealEstatePresentationTests
swift test
swift build
```

Expected: PASS.

- [ ] **Step 5: Commit only queue presentation changes**

```bash
cd /Users/benebsworth/projects/brandbrain
git add desktop/macos/BrandBrainAgent/Sources/BrandBrainAgent/Models/RuntimeModels.swift desktop/macos/BrandBrainAgent/Sources/BrandBrainAgent/Views/RealEstateView.swift desktop/macos/BrandBrainAgent/Sources/BrandBrainAgent/Views/CrawlStateCoverageView.swift desktop/macos/BrandBrainAgent/Sources/BrandBrainAgent/Views/CrawlProgressBar.swift desktop/macos/BrandBrainAgent/Tests/BrandBrainAgentTests/RealEstateProgressTests.swift desktop/macos/BrandBrainAgent/Tests/BrandBrainAgentTests/RealEstatePresentationTests.swift
git commit -m "fix(agent-ui): describe housing queue rows accurately"
```

### Task 14: Decode/render Swift runtime evidence and enforce the progress clock rules

**Files:**
- Modify: `desktop/macos/BrandBrainAgent/Sources/BrandBrainAgent/Models/HousingCrawlModels.swift`
- Modify: `desktop/macos/BrandBrainAgent/Sources/BrandBrainAgent/State/HousingCrawlStore.swift` only if an injectable fetch clock is needed
- Modify: `desktop/macos/BrandBrainAgent/Sources/BrandBrainAgent/Views/HousingCrawlRuntimeCard.swift`
- Modify: `desktop/macos/BrandBrainAgent/Tests/BrandBrainAgentTests/HousingCrawlRuntimeTests.swift`
- Modify: `desktop/macos/BrandBrainAgent/Tests/BrandBrainAgentTests/HousingCrawlStoreTests.swift` only for fetch-clock injection

- [ ] **Step 1: Add failing decode and clock-matrix tests**

Extend heartbeat fixtures with in-flight `counts` and portal objects. Assert all live counts and portal source/state/consecutive/backoff/open-until/updated-at fields decode, while older runtimes omitting them still decode. Cover dry-run true, explicit false, and omitted from Task 12A without conflating omitted with false. Decode `last_progress_at` when absent/null, and normalize the legacy zero timestamp `0001-01-01T00:00:00Z` to unknown before activity/presentation logic.

Add a pure activity-classification matrix evaluated at the card's local fetch clock. Running requires BOTH a genuine executable job/phase and fresh progress:
- no in-flight job => idle, not running;
- in-flight + missing/null/legacy-zero progress => stalled/unknown;
- a real job in an allowed working phase with age 0 or exactly 5m => running;
- the same real work with age over 5m => stalled/unknown;
- any future progress is not running; more than 60s in the future remains explicitly stalled/unknown/clock-skew, never live;
- `job:"unknown"` with `orphan_finishing`, `orphan_stuck`, or `controller_failed` is never running, even with fresh `last_progress_at`;
- unknown jobs, unknown phases, stopping phases, and job/phase combinations outside the explicit working allowlist are never running;
- an expired queue claim elsewhere never influences this runtime activity result.

- [ ] **Step 2: Run focused tests before implementation**

```bash
cd /Users/benebsworth/projects/brandbrain/desktop/macos/BrandBrainAgent
swift test --filter HousingCrawlRuntimeTests
```

Expected: FAIL because counts/portals/activity rules are missing.

- [ ] **Step 3: Add optional runtime models and one pure activity helper**

Add `InFlight.counts`, `HousingCrawlStatus.portals`, and make missing `last_progress_at` representable. Normalize absent/null and legacy zero progress to the same unknown state. Define a small closed activity enum/helper taking `inFlight` and `now`; running requires an allowed executable job/phase (`drain` in `startup`/`round`/`cooldown`, `repair` in `startup`/`install_driver`/`repair`, or `preflight` in `preflight`/`startup`) AND `0 <= age <= 5m`. Explicitly reject `orphan_finishing`, `orphan_stuck`, `controller_failed`, `stopping`, `unknown`, and mismatched job/phase pairs even when their timestamps are fresh. Future timestamps and stale/missing progress are not running. Do not infer running from a warm Chrome, unexpired lease, enabled drain, or queue count.

In the runtime card, use the existing `.reported(status, fetchedAt:)` timestamp as `now`, show running only for the helper's running result, and otherwise label stalled/unknown honestly. Render live counts and portal breakers. Show a prominent `DRY RUN` badge when the relevant drain last-run flag is true, show false as not dry-run, and omitted as unknown. Do not relabel an in-flight run as dry-run solely from a previous finished run; place/label the last-run badge so its timing is clear.

- [ ] **Step 4: Run Swift tests/build and inspect the real local app path**

```bash
cd /Users/benebsworth/projects/brandbrain/desktop/macos/BrandBrainAgent
swift test --filter HousingCrawlRuntimeTests
swift test
swift build
cd /Users/benebsworth/projects/brandbrain
make agent-ui-install
```

Expected: tests/build/install PASS. Open Real Estate against the local runtime and capture before/after screenshots for fresh in-flight, stale progress, future progress, dry-run true/false/omitted, and open portal cases using fixture/local control responses. Never use a personal Chrome profile; the app's own isolated runtime/browser rules remain unchanged. Stop any local servers/processes started solely for verification.

- [ ] **Step 5: Commit only runtime model/card changes**

```bash
cd /Users/benebsworth/projects/brandbrain
git add desktop/macos/BrandBrainAgent/Sources/BrandBrainAgent/Models/HousingCrawlModels.swift desktop/macos/BrandBrainAgent/Sources/BrandBrainAgent/State/HousingCrawlStore.swift desktop/macos/BrandBrainAgent/Sources/BrandBrainAgent/Views/HousingCrawlRuntimeCard.swift desktop/macos/BrandBrainAgent/Tests/BrandBrainAgentTests/HousingCrawlRuntimeTests.swift desktop/macos/BrandBrainAgent/Tests/BrandBrainAgentTests/HousingCrawlStoreTests.swift
git diff --cached --name-only
git commit -m "fix(agent-ui): ground runtime activity in fresh progress"
```

If a listed optional file was not needed, do not stage an empty/artificial edit.

## Chunk 3: Cross-surface verification and rollout

### Task 15: Verify one fixture and the live read-only cross-surface matrix

**Files:**
- Modify only if verification exposes a defect: the exact owning source/test file from Tasks 1–14 or Task 12A
- Optional operator documentation: `docs/feature/housing/operations.md` in Shorted, limited to the new read endpoint and verification matrix

- [ ] **Step 1: Run all offline gates from clean, correctly identified checkouts**

Shorted:

```bash
cd /Users/benebsworth/projects/shorted/.worktrees/housing-crawl-status-visibility/services
GOWORK=off go test ./pkg/housingcrawl ./house-price-collector ./shorts/internal/brandbrain ./shorts/internal/housingcrawlstatus ./shorts/internal/mcp ./shorts/internal/services/shorts ./shorts/internal/store/shorts -count=1
GOWORK=off go test -race ./shorts/internal/housingcrawlstatus -count=1
GOWORK=off CRAWL_OPS_TESTCONTAINERS=1 go test -v -tags='integration testcontainers' ./shorts/internal/store/shorts -run 'Test(CrawlDispatchStatus|CrawlLatestAcceptedReceipt|CrawlCatalogFreshness)' -count=1
cd ../web
npm test -- --runInBand src/app/actions/__tests__/getHousingCrawl.test.ts src/app/admin/__tests__/housing-crawl-panel.test.tsx src/app/admin/__tests__/jobs-overview.test.tsx
cd ..
node --test terraform/modules/house-price-collector/server-jobs.test.mjs terraform/modules/shorts-api/housing-crawl-status.test.mjs
```

Paprika:

```bash
cd /Users/benebsworth/projects/paprika
GOWORK=off go test ./internal/observabilitygateway/... -count=1
go vet ./internal/observabilitygateway/...
node --test hack/shorted-queries/*.test.mjs
go run ./cmd/paprika-insights lint deploy/shorted-observe/dashboards/shorted-platform-health.json
bash deploy/shorted-observe/check.sh
```

BrandBrain:

```bash
cd /Users/benebsworth/projects/brandbrain/backend
GOWORK=off go test ./internal/domain ./cmd/agent ./internal/adapters/http ./internal/adapters/postgres -count=1
GOWORK=off go test -race ./cmd/agent -run 'CrawlJobs|HousingCrawl|DryRun|DryFlag' -count=1
cd ../desktop/macos/BrandBrainAgent
swift test
swift build
```

Expected: all PASS. Do not hide pre-existing unrelated failures; identify their owning baseline separately and do not fix them in this feature.

- [ ] **Step 2: Verify the running Shorted `/admin` page in a browser**

Run the web app and a fixture Shorted API locally with test-only admin identity. Confirm the listener PID belongs to the process just started (`lsof -nP -iTCP:3020 -sTCP:LISTEN` or the chosen port) before testing. Use the existing Playwright Chromium bundled browser, never a personal browser profile. Exercise the authenticated admin path with:

```bash
cd /Users/benebsworth/projects/shorted/.worktrees/housing-crawl-status-visibility/web
RUN_AUTH_TESTS=1 npm run test:e2e -- e2e/admin.authenticated.spec.ts --project=chromium-authenticated
```

Add a focused `admin-housing-crawl.authenticated.spec.ts` only if a reusable local fixture can be wired without bypassing production auth; it should assert the same dry-run, stale/busy, unknown, and degraded-source cases as the component tests. Capture desktop/mobile screenshots and check unknowns are `—`, queue rows are not coverage, and source warnings remain visible. Stop only the verification servers started for this run.

- [ ] **Step 3: Compare all surfaces against one controlled fixture/read**

Build a matrix with columns Agent, Shorted MCP, Shorted HTTP, Shorted `/admin`, Paprika connector, Paprika dashboard. The Agent has only kind→status totals, not authoritative status×source cells. Check:
- for each housing status, Agent's `by_kind_status["housing"][status]` equals the sum over source of the corresponding Shorted/Paprika queue cells; never require a per-source Agent value it does not possess;
- Shorted and Paprika agree on every individual status×source cell, and no surface derives catalog coverage from queue rows;
- identical shared rig state, current job/phase/round, normalized progress timestamp/unknown state, in-flight counts, portal breakers, and dry-run true/false/unknown;
- only genuinely executable job/phase pairs with fresh progress show running; orphan/controller-failure diagnostics never do;
- identical Shorted/Paprika catalog totals, per-state reconciliation, accepted receipt counts/latest timestamp, dispatch counts, quarantine, and finalizer timestamps;
- a rig failure does not suppress queue data and a queue failure does not mark rigs available;
- absent fleet credential leaves BrandBrain sections unconfigured while Shorted coverage/ingest remain available;
- generated/read timestamps and polling skew are recorded rather than hiding a mismatch.

Any correction goes back to the owning task's test first; do not patch a UI to match another UI's mistake.

- [ ] **Step 4: Independently verify persisted evidence with read-only SQL only after approval**

With explicit approval for the target environment and a read-only credential, run a single read-only transaction against the intended Shorted DB (not a dashboard's own output):

```sql
BEGIN TRANSACTION READ ONLY;
SELECT max(created_at) AS latest_accepted_receipt_at FROM crawl_ingest_receipts;
SELECT response->>'appliedStatus' AS applied_status, count(*)
FROM crawl_ingest_receipts
WHERE created_at >= now() - interval '24 hours'
GROUP BY 1 ORDER BY 1;
SELECT count(*) FILTER (WHERE closed_at IS NULL AND expires_at > now()) AS open,
       count(*) FILTER (WHERE closed_at IS NULL AND expires_at > now()
                        AND expires_at <= now() + interval '24 hours') AS expiring,
       count(*) FILTER (WHERE closed_at IS NULL AND expires_at <= now()) AS expired
FROM crawl_dispatch;
SELECT watermark, updated_at FROM crawl_finalize_state WHERE name = 'crawl-finalize';
SELECT max(observed_at), max(created_at) FROM property_price_events;
COMMIT;
```

Compare those values/timestamps with the API and Paprika, accounting for `generated_at` and each poller's fetch time. Compare `latest_price_event_observed_at` and `latest_price_event_created_at` with catalog/ingest evidence as an independent corroborating bound: an accepted receipt at or before the response's generated time should not imply newer catalog freshness than persisted listing sightings, and event evidence newer than the finalizer watermark is a lag signal to investigate, not proof that the dashboard is current. Allow only the measured `generated_at`/polling skew; do not demand equality between different read clocks. Independently sample catalog max `property_listings.last_seen_at` by normalized suburb/state/postcode if coverage disagrees. Never use a write-capable session for this check and never change crawl rows to manufacture a test case.

- [ ] **Step 5: Record verification evidence and commit only actual fixes/docs**

Record commands, commits/build identities, timestamps, screenshots, live-vs-fixture provenance, and unverified gates in the implementation handoff. If `docs/feature/housing/operations.md` is updated, include only durable operator instructions, not secrets or transient counts. Commit any such fix/docs with only its exact owning paths; do not commit screenshots containing sensitive data.

### Task 16: Roll out in dependency order with explicit production gates

**Files:**
- No new production files. Use the reviewed commits from Tasks 1–14 and Task 12A and existing deployment procedures.

- [ ] **Step 1: Confirm prerequisites and reviewed build identities**

Confirm each repo's intended commit, clean feature diff, CI checks, and no unrelated work in the release. Confirm the Shorted API/web contain the same TTL value and read model, BrandBrain backend contains the queue timestamp DTO plus Task 12A's tri-state dry-run/optional-progress producer contract, and Paprika connector contains the fixed operations. If `BRANDBRAIN_FLEET_OPS_TOKEN` is absent on Shorted, verify by fixture that rigs/queue report unconfigured while Shorted-owned evidence remains available; do not create/rotate a credential as part of this plan.

- [ ] **Step 2: Deploy Shorted Terraform/API/web before Paprika**

Obtain explicit approval for the production target. Review a Terraform plan showing only `CRAWL_DELTA_TTL_HOURS` wiring and no schedule/writer changes before apply. Use the named GCP profile required by the environment (`CLOUDSDK_ACTIVE_CONFIG_NAME=shorted-prod` for production commands); never mutate the global gcloud configuration. Deploy API and web through the repository's normal reviewed release path, then verify:
- unauthenticated/wrong-secret GET is refused;
- authorized GET returns the canonical no-store response;
- `/admin` renders it with admin auth;
- absent/partial sources remain visibly incomplete;
- API and collector report/read the same effective TTL.

Do not run a crawl, enqueue, drain, cache purge, migration, or scheduler change as verification.

- [ ] **Step 3: Release the compatibility-tolerant macOS app before deploying the BrandBrain backend**

Task 12A review proved that older macOS builds require `last_progress_at` and reject a payload that omits it. Therefore the original backend-first order is unsafe. Build/release the reviewed macOS app first through `docs/deployment/releasing.md` and confirm against the older backend that omitted `started_at`, `completed_at`, and `last_progress_at` decode as unknown without failing the whole status read. The app treats all three as optional and does not require them for execution or health decisions.

Then use BrandBrain's normal reviewed CI/VKE deployment process for the backend, not a local/manual production shortcut. Verify the agent queue read carries started/completed timestamps and existing fleet/public DTOs are otherwise unchanged. Verify Task 12A through the deployed fleet output and run-history/alarm reads: new live runs emit `dry_run:false`, dry runs emit `true`, legacy heartbeat records omit it, absent/zero progress remains unknown, and legacy nil retains its established non-dry server run-history/alarm behavior without any nil SQL boolean write. No Shorted credential is added to the agent.

- [ ] **Step 4: Deploy Paprika connector, then author the dashboard through exact-ETag flow**

Deploy Paprika through its reviewed immutable-image/VKE process and verify the five operations with the existing Shorted provider and admin credential. Do not make Paprika call MCP.

For the dashboard, obtain explicit authoring approval and use the Paprika Observe procedure:
1. `get_dashboard` `shorted-platform-health`; record the document and exact current ETag.
2. `get_insights_schema`; compare the reviewed JSON with the live document and preserve concurrent/unrelated edits.
3. `validate_dashboard` with the candidate document, then `execute:true` to dry-run each query.
4. Apply only the intended edit using `update_dashboard`/reviewed import or `patch_dashboard.widget_edits` with that exact ETag. On conflict, reread and review; never use a wildcard or blind retry.
5. Read back and compare the intended document, then `query_dashboard` for all housing widgets.
6. `render_dashboard` at 1512 and 390 in both themes (plus 1024/768 where available), open the screenshots, and report visual QA separately from query success.

The source warning panel must remain beside the data widgets. An unavailable source is not a successful empty frame. Record the UI URL, new ETag, query outcomes, and render status.

- [ ] **Step 5: Run the live matrix and define rollback**

Repeat Task 15's live matrix after all components are deployed and independently compare persisted evidence using read-only SQL. Check existing generic `admin_jobs` operations and unrelated platform-health widgets still return data.

Rollback is component-local and ordered by dependency:
- restore the prior Paprika dashboard via a fresh exact-ETag revision/restore if only presentation is wrong;
- roll back Paprika connector without touching Shorted;
- keep the additive Shorted HTTP read available during consumer rollback; revert Shorted UI/API only through the normal release path if its canonical contract is wrong;
- do not roll back BrandBrain backend before clients if doing so would remove fields they expect—optional decode should allow an app rollback first;
- never roll back by changing crawl writers/schedules or deleting data.

Done only when all applicable surfaces agree, independent DB evidence agrees, unknown/degraded states remain visible, and every production action has its target, build identity, timestamp, and verification recorded.
