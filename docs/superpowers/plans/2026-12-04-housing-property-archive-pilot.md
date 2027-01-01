# Housing Property Archive Pilot Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a standalone, private, resumable Go archive for exactly one explicitly selected active REA listing and one explicitly selected active Domain listing, with all implementation and tests offline before a separately authorized live smoke.

**Architecture:** Add `services/housing-archive` to the existing `services` Go module, with internal Go-only protobuf records, a pinned private filesystem, a one-writer SQLite ledger, durable SHA-256/zstd content addressing, and small fetch/browser interfaces. Synthetic fixtures drive the complete archive/resume/verify/delete lifecycle; only `run` and `resume` with all explicit live flags construct the CDP and HTTP adapters, and each invocation processes one persisted exploration member.

**Tech Stack:** Go 1.27, `database/sql`, `github.com/mattn/go-sqlite3`, `github.com/klauspost/compress/zstd`, `google.golang.org/protobuf`, Buf with local `protoc-gen-go`, `goquery`, Playwright Go/CDP, standard-library HTTP/TLS/DNS controls, synthetic offline fixtures.

**Approved design:** `docs/superpowers/specs/2026-12-04-housing-property-archive-pilot-design.md`. This plan implements its decisions without adding a scheduler, public API, production deployment, automatic target discovery, BrandBrain integration, or expansion beyond two targets/500 MiB.

---

## Current-code map and constraints

- `services/go.mod` is module `github.com/castlemilk/shorted.com.au/services`, Go 1.27. It already directly requires `goquery`, Playwright Go and `google.golang.org/protobuf`; `klauspost/compress` is currently indirect and must become direct. There is no SQLite driver. `services/go.work` exists, so **every Shorted Go command below uses `GOWORK=off`**.
- `services/housing-archive` does not exist. `services/house-price-collector` is `package main`, so the archive must not import it.
- `house-price-collector/crawl_details.go` and `crawl_details_store.go` implement an active-listing Postgres worklist and overwrite one detail row. `detailRecord` retains `ImageCount`, not media bytes or immutable attempts. This is not a storage or resume substrate for the archive.
- `crawl_details_extract.go` walks embedded JSON but picks the richest candidate without exact listing identity; `crawl_listings_price.go` has useful AU price semantics but is also in `package main`. Build archive-local, presence-aware extraction with synthetic behavior tests rather than moving collector code.
- `crawl_cdp.go`/`crawl_playwright.go` currently return `page.Content()` (serialized DOM), may reconnect/retry, and log raw URLs/errors. The ordinary Playwright path refuses REA/Domain through `restrictedConsumerPublisher`; the archive must not change or bypass that path. `crawl_lock.go` permits parent passthrough. `crawl_chrome.go` explicitly fails open on some `lsof`/`ps` failures and has auto-warm/recovery behavior. None of those behaviors satisfies this spec; leave the collector unchanged and implement fail-closed archive adapters.
- `crawl_chrome_lifecycle.go` contains useful exact dedicated-profile matching, no-symlink cache pruning and dedicated-only shutdown semantics. The archive-local takedown adapter must preserve those safety properties, including never touching a personal profile; it must not invoke collector crawl modes.
- `proto/buf.yaml` includes only `proto/shortedapi` and `proto/shortedtypes`. `proto/buf.gen.yaml` emits Go, TypeScript, Java and OpenAPI into `services/gen`, `web/src/gen`, `sdks/java` and `api/schema/generated`. The internal archive proto therefore gets its own module/config below `services/housing-archive/internal/proto/housingarchive/v1`, with local Go generation only.
- `scripts/check-portal-content-provenance.mjs` and `scripts/tests/portal-content-provenance.test.mjs` guard against committing real portal content. Keep all fixtures synthetic and run this gate; do not add captured pages, real listing URLs, addresses, media or ledger/object files.
- The existing `.gitignore` ignores `*.tmp` and logs but is not a secrecy boundary. The only live root is hard-coded as `/Volumes/gamma-systems-2/shorted-crawl/housing-property-archive`; no CLI root override, repository fallback, `/tmp` fallback, public bucket or BrandBrain path is permitted.

## Planned file structure

- `services/housing-archive/main.go`: process entry point only.
- `services/housing-archive/internal/app/{app,selection,status}.go` and tests: strict commands, live gates, seed/status, dependency construction and exit mapping.
- `services/housing-archive/internal/proto/housingarchive/v1/{buf.yaml,buf.gen.yaml,archive.proto,archive.pb.go,proto_test.go}`: internal records and hermetic generation/drift/isolation tests.
- `services/housing-archive/internal/privatefs/{root,atomic}.go` and tests: exact root/mode/no-symlink enforcement and durable atomic files/directories.
- `services/housing-archive/internal/ledger/{schema.sql,db,seed,lease,commit,delete}.go` and tests: schema, one-writer SQLite, durable membership, fencing, transactional relationships and takedown.
- `services/housing-archive/internal/cas/{store,allowance}.go` and tests: streaming SHA-256/zstd objects, existing-object validation, dedup and exploration reservations.
- `services/housing-archive/internal/extract/{document,identity,metadata,price,media}.go`, tests and `testdata/synthetic-*`: exact identity, recognized metadata, asking prices, media discovery and property relations.
- `services/housing-archive/internal/fetch/{types,errors,limits,media,transport}.go` and tests: bounded/cancellable interfaces, closed errors, media validation and safe transport.
- `services/housing-archive/internal/testfixture/{fixture.go,fixture_test.go}`: reusable in-memory synthetic detail/media adapters and CDP events, imported only by test code and never wired into production.
- `services/housing-archive/internal/browser/{guard,lock,capture,policy,watchdog,lifecycle}.go` and tests: dedicated-only CDP guard, independent drainer lock, final-body capture, subresource policy and hard watchdog.
- `services/housing-archive/internal/archive/{runner,resume,outcome,manifest,verify}.go` and tests: one-target orchestration, per-asset resume, caps, smoke evidence, manifests/done markers and verification.
- `services/housing-archive/internal/volume/{volume_test.go,volume_harness_test.go}`: explicitly enabled synthetic crash/resume verification on the actual private volume.
- `services/housing-archive/README.md`: private operations, exact commands, stop signals and outcome/exit matrix; no real targets or captured content.

## Global implementation rules

1. Use table-driven tests and `t.TempDir()` for ordinary tests. No test may contact a portal, attach to a browser, read a personal profile, or write the live root. The sole actual-volume test requires its own explicit environment gate and uses synthetic IDs/content.
2. Production errors crossing a log/status boundary are closed classes, never `%v` on driver/HTTP/filesystem errors that may contain private values. Logs and metrics contain internal exploration/run/target/observation IDs and counts only.
3. Use `crypto/rand` IDs, lowercase 64-character SHA-256 hex, UTC times, SQL `NULL`/protobuf `optional` for absent numerics, and parser versions on every snapshot.
4. Never infer a property.com.au PID. Create `PropertyRelation` rows only for actually known address/profile identities, preserving ambiguity and exact/building qualifiers.
5. At each task, run the listed red command before implementation and the green command after it. Commit only that task's listed files. Do not amend earlier commits or include unrelated worktree changes.

## Chunk 1: Internal records, private storage and durable primitives

### Task 1: Add the standalone command shell and strict offline/live gates

**Files:**
- Create: `services/housing-archive/main.go`
- Create: `services/housing-archive/internal/app/app.go`
- Create: `services/housing-archive/internal/app/app_test.go`

- [ ] **Step 1: Write failing command-gate tests**

Test `Run(ctx, args, Dependencies) int` with dependency factories that panic if called. Cover `seed`, `verify`, `status` and dry-run `delete` constructing no network/browser factory; `run`/`resume` without `--live`, either ID, or with an unknown extra positional target returning non-zero; both commands with all flags constructing exactly one-target live dependencies. Pin constants `10 MiB` detail, `5` redirects, `120s` navigation, `60m` invocation, `25 MiB` media, `100` discovered entries and `500 MiB` exploration bytes. Test that `--root`, `--fixture`, `--auto-warm`, `--all` and scheduler flags are rejected.

- [ ] **Step 2: Run the tests and verify the missing package fails**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/app -run 'TestRunGate|TestArchiveLimits' -count=1
```

Expected: FAIL because `./housing-archive/internal/app` does not exist.

- [ ] **Step 3: Implement the minimal parser and dependency seams**

Use a fresh `flag.FlagSet` per subcommand with `ContinueOnError` and output routed to a counts/classes-only writer. Define:

```go
type Dependencies struct {
    Seed       func(context.Context, SelectionRequest) error
    NewLive    func(context.Context, LiveRequest) (LiveRunner, error)
    Verify     func(context.Context, VerifyRequest) error
    Delete     func(context.Context, DeleteRequest) (DeleteSummary, error)
    Status     func(context.Context, string) (StatusSummary, error)
}
type LiveRequest struct {
    ExplorationID, TargetID string
    Resume, Live           bool
    Limits                 Limits
}
```

Define the small request/summary types and `LiveRunner` interface in `app.go` so this task compiles independently. `NewLive` is called only when `Live && ExplorationID != "" && TargetID != ""`; it receives exactly one target. `main.go` exits with `app.Run(...)`. Refused invocations must leave the root and ledger absent. Do not add any web, SDK, BrandBrain or collector dependency; SQLite/zstd module changes belong to the first tasks that import them.

- [ ] **Step 4: Run focused tests and compile the command**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/app -run 'TestRunGate|TestArchiveLimits' -count=1
cd services && GOWORK=off go build ./housing-archive
```

Expected: PASS and a successful build with no browser/network factory call in offline tests.

- [ ] **Step 5: Commit**

```bash
git add services/housing-archive/main.go services/housing-archive/internal/app/app.go services/housing-archive/internal/app/app_test.go
git commit -m "feat(housing-archive): add fail-closed command shell"
```

### Task 2: Define Go-only internal protobuf records and prove drift isolation

**Files:**
- Create: `services/housing-archive/internal/proto/housingarchive/v1/buf.yaml`
- Create: `services/housing-archive/internal/proto/housingarchive/v1/buf.gen.yaml`
- Create: `services/housing-archive/internal/proto/housingarchive/v1/archive.proto`
- Create: `services/housing-archive/internal/proto/housingarchive/v1/archive.pb.go`
- Create: `services/housing-archive/internal/proto/housingarchive/v1/proto_test.go`

- [ ] **Step 1: Write failing generation and public-surface isolation tests**

`TestArchiveProtoGenerationDrift` copies `archive.proto`, `buf.yaml` and `buf.gen.yaml` to `t.TempDir()`, runs local `buf generate`, and byte-compares the regenerated `archive.pb.go` with the committed file. Fail clearly if `buf` or `protoc-gen-go` is absent; do not skip drift. `TestArchiveProtoStaysInternal` walks `proto/`, `services/gen/`, `web/`, `sdks/`, `api/` and `web/public/` and rejects `housingarchive`, `ArchiveTarget` and `housing-property-archive`. Also parse root `proto/buf.yaml`/`buf.gen.yaml` and prove they do not reference the internal directory. Add a round-trip test proving absent and explicit-zero optional numeric fields remain distinguishable.

- [ ] **Step 2: Run the isolation test red**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/proto/housingarchive/v1 -run 'TestArchiveProto' -count=1
```

Expected: FAIL because the proto, generated Go package and messages are absent.

- [ ] **Step 3: Add the internal module and generate only Go**

Use package `housingarchive.v1` and `go_package = "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1;housingarchivev1"`. `buf.gen.yaml` has exactly one local `protoc-gen-go` plugin, `out: .`, `paths=source_relative`; no remote plugin or public output. Define enums for source, body kind, fetch/download outcome, media kind, codec and media-discovery state. Define:

- `ArchiveTarget`: target/source/listing ID and PK, address key, requested/canonical private URLs, active status, licence and identity warnings.
- `FetchObservation`: observation/run/target/request-correlation IDs, requested/final URLs, start/finish Unix milliseconds, HTTP status/outcome, body kind, content encoding, CDP base64/cache provenance, decoded SHA-256 and closed error class.
- `ListingSnapshot`: source/listing identity, parser version, detail observation ID, recognized metadata message, raw-body and metadata artifact hashes; all optional numerics use `optional`.
- `AskingPriceObservation`: snapshot ID, observation/source-vintage times, display/range/kind/currency and optional low/high/single numeric values.
- `Artifact`, `MediaLink` and `PropertyRelation`: all fields named in the spec, including original/compressed sizes, relative path, ordinal/caption/variant/dimensions, ambiguity and exact/building qualifiers.
- `Exploration` and `RunManifest`: durable two-target membership, all caps, per-target smoke evidence, completion revision, manifest run/exploration IDs, exactly two ordered contributing target-run IDs (first and second successful target runs) and counts by outcome.

Use integers for timestamps to keep the module dependency-free. Generate with:

```bash
cd services/housing-archive/internal/proto/housingarchive/v1 && GOWORK=off buf generate
```

- [ ] **Step 4: Run generation, round-trip and isolation tests green**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/proto/housingarchive/v1 -run 'TestArchiveProto|TestOptional' -count=1
```

Expected: PASS; regenerated Go is identical and no archive output appears in public generation trees.

- [ ] **Step 5: Commit**

```bash
git add services/housing-archive/internal/proto/housingarchive/v1
git commit -m "feat(housing-archive): add internal Go-only archive records"
```

### Task 3: Enforce the exact private root, modes and no-symlink atomic writes

**Files:**
- Create: `services/housing-archive/internal/privatefs/root.go`
- Create: `services/housing-archive/internal/privatefs/root_test.go`
- Create: `services/housing-archive/internal/privatefs/atomic.go`
- Create: `services/housing-archive/internal/privatefs/atomic_test.go`

- [ ] **Step 1: Write failing root and durability tests**

Test the live constant byte-for-byte and absence of a configurable root. Using an internal test helper bound to a temporary expected path, cover relative/non-clean paths, symlink root and every ancestor/descendant, non-directory components, foreign ownership and modes other than `0700`/`0600`. Verify all newly created directories are `0700`, regular files `0600`, no umask broadening, no `/tmp`/repository fallback, and safe extension/path validation rejects traversal, absolute paths, backslashes and unexpected suffixes. For `WriteAtomic`, inject file sync, rename and directory-sync hooks and pin temporary-file `0600` → write → fsync → close → atomic rename → fsync parent and every newly created parent. Failure cases must leave no destination and only a classified temporary file.

- [ ] **Step 2: Run the tests red**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/privatefs -run 'TestLiveRoot|TestRoot|TestWriteAtomic|TestSafe' -count=1
```

Expected: FAIL with undefined `LiveRoot`, `OpenLiveRoot` and `WriteAtomic`.

- [ ] **Step 3: Implement root pinning and atomic primitives**

Define exactly:

```go
const LiveRoot = "/Volumes/gamma-systems-2/shorted-crawl/housing-property-archive"
```

`OpenLiveRoot` creates/opens only that path; internal `openRoot(root, expected string)` supports tests. Resolve and compare the exact path, `Lstat` every component, reject symlinks and non-directories, require current-user ownership, and enforce `0700` on the archive root and descendants without chmodding `/Volumes` or other ancestors. Never follow final-file symlinks. `SecurePath` accepts only generated relative object/manifest/run paths. `WriteAtomic` uses a same-directory temporary file, explicit modes, fsync and rename, and fsyncs all newly created parents plus the destination parent. Expose sync/rename hooks only through package-internal test dependencies.

- [ ] **Step 4: Run all private filesystem tests green**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/privatefs -count=1
```

Expected: PASS, including symlink and fsync-order tests.

- [ ] **Step 5: Commit**

```bash
git add services/housing-archive/internal/privatefs
git commit -m "feat(housing-archive): pin durable private archive storage"
```

### Task 4: Add the one-writer SQLite schema and immutable relationships

**Files:**
- Create: `services/housing-archive/internal/ledger/schema.sql`
- Create: `services/housing-archive/internal/ledger/db.go`
- Create: `services/housing-archive/internal/ledger/db_test.go`
- Modify: `services/go.mod`
- Modify: `services/go.sum`

- [ ] **Step 1: Write failing schema and connection tests**

Open a temporary private ledger and assert `PRAGMA foreign_keys=ON`, `journal_mode=wal`, non-zero `busy_timeout`, `secure_delete=ON`, `MaxOpenConns=1`, and `BEGIN IMMEDIATE` write transactions. Assert all spec tables exist: `targets`, `explorations`, `exploration_targets`, `runs`, `fetch_observations`, `listing_snapshots`, `asking_price_observations`, `artifacts`, `media_links`, `property_relations`, `target_media_state`. Add support tables `exploration_artifacts` for per-exploration dedup accounting, `byte_reservations` for crash-recoverable cap reservations, and `run_finalizations` binding the second successful target run to its exploration and exactly two contributing run IDs. Test foreign keys, unique artifact hash, unique exploration membership, presence-preserving nullable numerics, raw-body/metadata hashes linked to one detail observation, repeated-byte references, immutable observation/snapshot updates, and target deletion cascades without deleting shared artifacts automatically.

During an active write transaction and again around WAL checkpoint/truncate, inspect `ledger.sqlite`, `ledger.sqlite-wal` and `ledger.sqlite-shm`: each present path must be a regular file owned by the current UID with mode `0600`, opened without following symlinks. Create all three in the active-write test so the WAL sidecars are not vacuously absent. Repeat with a symlink at each path and prove opening/checkpointing refuses without reading, modifying or deleting the symlink target. A post-checkpoint absent WAL/SHM is valid; an unsafe present sidecar is not.

- [ ] **Step 2: Run schema tests red**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/ledger -run 'TestOpen|TestSchema|TestObservation|TestArtifact|TestLedgerSidecar' -count=1
```

Expected: FAIL because `Open`, `schema.sql` and the tables are absent.

- [ ] **Step 3: Implement SQLite opening and schema**

Use `//go:embed schema.sql`, blank-import `github.com/mattn/go-sqlite3`, and open `ledger.sqlite` through `privatefs` with `0600`. After the import exists, run `GOWORK=off go get github.com/mattn/go-sqlite3@v1.14.32` and `GOWORK=off go mod tidy` so the driver is a direct dependency. Set one open/idle connection, `_txlock=immediate`, `_foreign_keys=on`, `_busy_timeout=5000`, `_secure_delete=on`, and WAL; re-check pragmas after opening. Add a private `checkLedgerFiles` helper using `Lstat`/no-follow opens, current-UID ownership and exact `0600` checks for the ledger and any present `-wal`/`-shm`; invoke it before the SQLite driver can open the ledger or sidecars, again after SQLite creates them, around active writes and around checkpoint/truncate, never following or deleting an unsafe sidecar. Use text internal IDs and lowercase hash checks, integer byte sizes/times, nullable numeric fields, explicit outcome/body/media enums as constrained text, and foreign keys matching the proto relationships. `fetch_observations` is insert-only and carries immutable attempt data; `runs` carries owner ID, monotonically increasing fencing token, PID, process-start/boot identity, heartbeat/expiry, state and completion revision. `run_finalizations` has exploration/final-run/first-run/second-run IDs, manifest hash and revision, with the final run equal to the second successful target run and cascades for either contributing run's deletion. `target_media_state` keys stable target/media identity separately from per-observation `media_links`, enabling resume without losing immutable links. Artifacts use `ON DELETE RESTRICT` while referenced; target-owned rows cascade for takedown.

- [ ] **Step 4: Run all ledger schema tests green**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/ledger -count=1
```

Expected: PASS; a second writer receives a bounded busy/fenced error rather than an unbounded wait.

- [ ] **Step 5: Commit**

```bash
git add services/housing-archive/internal/ledger/schema.sql services/housing-archive/internal/ledger/db.go services/housing-archive/internal/ledger/db_test.go services/go.mod services/go.sum
git commit -m "feat(housing-archive): add one-writer SQLite ledger"
```

### Task 5: Seed exactly two durable targets without network access

**Files:**
- Create: `services/housing-archive/internal/app/selection.go`
- Create: `services/housing-archive/internal/app/selection_test.go`
- Create: `services/housing-archive/internal/ledger/seed.go`
- Create: `services/housing-archive/internal/ledger/seed_test.go`
- Create: `services/housing-archive/testdata/synthetic-selection.json`

- [ ] **Step 1: Write failing selection and seed tests**

Use synthetic source identities and invalid/synthetic hosts in committed JSON through an internal test-only host-policy seam. Production `Seed` must require the exact REA/Domain portal hosts and listing-ID agreement with each URL; the test-only seam must not be reachable from a CLI flag or environment variable. Reject duplicate targets, missing/extra targets, two from one source, missing listing IDs/canonical URLs, inactive targets, malformed IDs, cap overrides, non-predeclared media hosts and any property.com.au PID. `Seed` must persist one exploration with exactly one REA and one Domain member, fixed caps, target-local expected photo/floorplan requirements, target licence/identity warnings and exact media-host allowlist. Persist each target's expectations independently, including a photos-only target with `expect_floorplan=false`; do not make a pair-wide floorplan decision during seed. The pair-wide at-least-one-floorplan assertion occurs only in Task 17 finalization. Repeated identical seed is idempotent and changed membership is refused; a replacement therefore requires a new explicitly authorized exploration ID and selection, never mutation or evidence transfer. A factory spy proves seed performs no HTTP, CDP, DNS or browser calls and never prints addresses/URLs.

- [ ] **Step 2: Run seed tests red**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/app ./housing-archive/internal/ledger -run 'TestSelection|TestSeed' -count=1
```

Expected: FAIL with undefined selection parsing and `SeedExploration`.

- [ ] **Step 3: Implement local selection import**

Define a versioned JSON selection carrying exploration ID, exactly two targets, per-target `expect_photos`/`expect_floorplan` requirements and a predeclared exact CDN-host list; no real example is committed. Validate source/listing identity independently of URL substring matching, require HTTPS plus the production source's exact portal host, normalize URL host/path without credentials or fragments, and preserve the private requested/canonical URLs only in the internal proto/SQLite ledger. Keep the synthetic-host policy injection package-internal and test-only. Store fixed limits from Task 1, two durable `exploration_targets` rows, empty smoke evidence and completion revision zero. `seed --selection <private-json-path>` is the only selection input; there is no discovery, worklist import or automatic replacement.

- [ ] **Step 4: Run seed and no-network tests green**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/app ./housing-archive/internal/ledger -run 'TestSelection|TestSeed' -count=1
```

Expected: PASS with zero factory/network calls and exactly two members.

- [ ] **Step 5: Commit**

```bash
git add services/housing-archive/internal/app/selection.go services/housing-archive/internal/app/selection_test.go services/housing-archive/internal/ledger/seed.go services/housing-archive/internal/ledger/seed_test.go services/housing-archive/testdata/synthetic-selection.json
git commit -m "feat(housing-archive): seed an explicit two-target exploration"
```

### Task 6: Add process-start-aware leases and fencing tokens

**Files:**
- Create: `services/housing-archive/internal/ledger/lease.go`
- Create: `services/housing-archive/internal/ledger/lease_test.go`
- Create: `services/housing-archive/internal/browser/process_darwin.go`
- Create: `services/housing-archive/internal/browser/process_unsupported.go`
- Create: `services/housing-archive/internal/browser/process_test.go`
- Modify: `services/go.mod`
- Modify: `services/go.sum`

- [ ] **Step 1: Write failing fencing and recovery tests**

With injected clock, random owner IDs and process inspector, cover a live owner heartbeat, dead owner, expired lease, reboot, PID reuse and an old suspended owner. Every state transition and commit must compare exploration/run/owner/fencing token in the same `BEGIN IMMEDIATE` transaction. A newer recovery increments the token; the old token gets `ErrFenced` and cannot heartbeat, write media state, finalize or delete. In that same newer-fencing-token recovery transaction, release every `byte_reservations` row belonging to the interrupted owner's older token while preserving reservations of unrelated live owners and any newer owner. Test multiple interrupted reservations, one unrelated live-owner reservation, and a suspended old owner's failed release attempt after recovery. Process identity must include PID plus OS start time and boot identity, not PID alone. Non-macOS production inspection fails closed while unit tests use fakes.

- [ ] **Step 2: Run fencing tests red**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/ledger ./housing-archive/internal/browser -run 'TestLease|TestFence|TestProcessIdentity|TestRecoveryReservation' -count=1
```

Expected: FAIL with undefined lease/process identity methods.

- [ ] **Step 3: Implement lease acquisition, heartbeat and commit guards**

Define `Owner{ID, FencingToken, PID, ProcessStart, BootID}` and `Lease` with injected `Now`, heartbeat interval and expiry. Acquire/fence in one transaction, heartbeat long fetches/writes, and expose `CheckOwner(ctx, tx, runID, owner)` for every mutation. On macOS, use `golang.org/x/sys/unix` process information for start seconds/microseconds and `kern.boottime` for boot identity; lookup errors are closed `process_unknown` failures. Run `GOWORK=off go mod tidy` after the import so the existing `x/sys` requirement becomes direct. Recovery marks interrupted attempts incomplete/retryable without changing immutable observations, deletes only reservation rows whose run/owner/token match the recovered older owner, and leaves their CAS files for classified recovery. Reservation cleanup is part of the fenced recovery transaction, so a newer token cannot accidentally release another live owner's allowance.

- [ ] **Step 4: Run fencing tests green**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/ledger ./housing-archive/internal/browser -run 'TestLease|TestFence|TestProcessIdentity|TestRecoveryReservation' -count=1
```

Expected: PASS; stale/suspended owners cannot commit in any tested transition.

- [ ] **Step 5: Commit**

```bash
git add services/housing-archive/internal/ledger/lease.go services/housing-archive/internal/ledger/lease_test.go services/housing-archive/internal/browser/process_darwin.go services/housing-archive/internal/browser/process_unsupported.go services/housing-archive/internal/browser/process_test.go services/go.mod services/go.sum
git commit -m "feat(housing-archive): fence interrupted archive writers"
```

### Task 7: Implement durable SHA-256/zstd CAS with dedup and allowance reservations

**Files:**
- Create: `services/housing-archive/internal/cas/store.go`
- Create: `services/housing-archive/internal/cas/store_test.go`
- Create: `services/housing-archive/internal/cas/allowance.go`
- Create: `services/housing-archive/internal/cas/allowance_test.go`
- Modify: `services/go.mod`
- Modify: `services/go.sum`

- [ ] **Step 1: Write failing CAS, cap and crash-order tests**

Cover decoded SHA-256 and path `objects/sha256/<aa>/<bb>/<full-hash>.<safe-ext>.zst`, original/compressed sizes, round-trip zstd, duplicate content, same bytes from multiple observations, existing valid destination reuse, and fatal existing-destination hash/size/content mismatch. Inject sync/rename hooks to pin original temp fsync → decoded size/hash check → zstd temp write/fsync → atomic rename → all parent-directory fsyncs → only then ledger commit. Test cumulative 500 MiB accounting across detail/metadata/media and repeated runs, known-artifact resume charging zero, newly discovered dedup releasing its reservation, over-cap non-zero outcome, and removal of only the current temporary file.

Use an injected small exploration allowance for a deterministic failure-then-retry test: reserve nearly all remaining bytes, inject mid-read failure, caller cancellation, zstd write/sync failure, rename failure and SQLite commit failure in separate subtests, then verify the failed owner's reservation is released and the identical retry succeeds under the same small cap. Repeat with a concurrent live owner's reservation present and prove neither failure cleanup nor retry changes it. Simulate a crash immediately before CAS rename (classified temp, no artifact commit) and immediately after rename but before SQLite commit (classified orphan, no artifact commit); in both cases the crashed owner's reservation remains for Task 6's newer-token recovery, live-owner reservations remain protected, and a recovered retry succeeds without double charging.

- [ ] **Step 2: Run CAS tests red**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/cas -run 'TestStore|TestCAS|TestAllowance|TestReservation' -count=1
```

Expected: FAIL with undefined `Store`, `Put` and reservation methods.

- [ ] **Step 3: Implement streaming CAS and transactional reservations**

Define:

```go
type PutRequest struct {
    ExplorationID, RunID, SafeExt, MediaType string
    Owner ledger.Owner
    Limit int64
}
type Result struct { SHA256, RelativePath string; Original, Compressed int64; Reused bool }
func (s *Store) Put(ctx context.Context, src io.Reader, req PutRequest, commit CommitFunc) (Result, error)
```

`CommitFunc` receives the open fenced SQLite transaction and durable `Result`, allowing the caller to insert the artifact plus its observation/snapshot/media references in that same transaction. Before streaming, a fenced transaction checks committed `exploration_artifacts` bytes plus active `byte_reservations` and reserves the applicable per-file/remaining allowance under a unique reservation ID and the current owner/token. Stream through SHA-256 to a same-filesystem original temp with context checks and hard read limits. After hashing, validate/reuse an existing artifact or write zstd with `klauspost/compress`, following the exact fsync/rename order. Run `GOWORK=off go mod tidy` after that import so `klauspost/compress` moves from indirect to direct at the existing pinned version. Only then invoke one transaction that commits the artifact, caller-supplied relationships, exploration accounting and reservation release with the current fencing token. Never return a successful `Result` before parent fsync and that commit; never overwrite an existing destination.

Every ordinary post-reservation failure or cancellation must run a deferred, short-bounded cleanup with `context.WithoutCancel`: `ReleaseReservation` uses `DELETE ... WHERE reservation_id=? AND exploration_id=? AND run_id=? AND owner_id=? AND fencing_token=?` inside a fenced transaction. It must not delete by run or exploration alone, and `ErrFenced` must not trigger a broad fallback; Task 6's newer-token recovery owns interrupted reservations after fencing. Cleanup failure is surfaced as a closed retryable error and never hides the original outcome. Successful commit releases only its own reservation in the same transaction. Resume by a known artifact hash validates and reuses bytes without a new allowance charge.

- [ ] **Step 4: Run CAS and ledger integration tests green**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/cas ./housing-archive/internal/ledger -count=1
```

Expected: PASS, including dedup, corruption, cap and crash-point tests.

- [ ] **Step 5: Commit**

```bash
git add services/housing-archive/internal/cas services/go.mod services/go.sum
git commit -m "feat(housing-archive): add durable deduplicated zstd CAS"
```

## Chunk 2: Extraction, bounded fetch and fail-closed browser capture

### Task 8: Add bounded fetch interfaces, closed errors and synthetic fixtures

**Files:**
- Create: `services/housing-archive/internal/fetch/types.go`
- Create: `services/housing-archive/internal/fetch/errors.go`
- Create: `services/housing-archive/internal/fetch/limits.go`
- Create: `services/housing-archive/internal/fetch/limits_test.go`
- Create: `services/housing-archive/internal/fetch/errors_test.go`
- Create: `services/housing-archive/internal/testfixture/fixture.go`
- Create: `services/housing-archive/internal/testfixture/fixture_test.go`

- [ ] **Step 1: Write failing cancellation, bounds and sanitization tests**

Define fake readers/driver calls that block, trickle, exceed limits and return errors containing synthetic URLs, addresses, credentials and wrapped driver WebSocket URLs. Prove context cancellation stops HTTP reads, the independent watchdog path is separately represented, detail bodies stop above 10 MiB, media above 25 MiB, navigation above five redirects/120 seconds, and a whole target above 60 minutes. `PublicError` must expose only a closed class and retryable/terminal/category bits; logs/status must never contain the injected secrets or private strings.

- [ ] **Step 2: Run fetch contract tests red**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/fetch ./housing-archive/internal/testfixture -run 'TestLimit|TestCancellation|TestPublicError|TestFixture' -count=1
```

Expected: FAIL because the interfaces, fixture adapters and error classifier are absent.

- [ ] **Step 3: Implement interfaces and test-only synthetic adapters**

Define:

```go
type DetailRequest struct { RunID, TargetID, RequestID, URL string }
type DetailCapture struct {
    Observation proto.FetchObservation
    Body io.ReadCloser
    MediaDiscovery string
}
type DetailFetcher interface { FetchDetail(context.Context, DetailRequest) (DetailCapture, error) }
type MediaRequest struct { RunID, TargetID, ObservationID, URL, Referer, DeclaredMIME string }
type MediaResult struct { Status int; MIME, ContentEncoding string }
type MediaFetcher interface { FetchMedia(context.Context, MediaRequest, io.Writer) (MediaResult, error) }
```

Keep request/response URLs in private structs, never in `PublicError`. Closed classes include `blocked`, `timeout`, `body_empty`, `body_unavailable`, `body_ambiguous`, `body_too_large`, `too_many_redirects`, `identity_mismatch`, `identity_ambiguous`, `media_discovery_uncertain`, `host_refused`, `dns_refused`, `http_status`, `mime_mismatch`, `malformed_media`, `oversize`, `cap_exceeded`, `fenced`, `cas_corrupt`, `sqlite_failure` and `verification_failed`.

Build reusable `testfixture.DetailFetcher`, `testfixture.MediaFetcher` and synthetic CDP event scripts in non-`_test.go` files under `internal/testfixture`, backed only by in-memory synthetic events and bytes. Add compile-time assertions against the production `fetch` interfaces and deterministic fixture tests there. Only test files in other packages may import `internal/testfixture`; production commands/adapters must not import it, and there is no production `--fixture` flag or live portal content. This package is the shared fixture source for Tasks 12 and 20, not definitions hidden in another package's `_test.go` files.

- [ ] **Step 4: Run all fetch contract tests green**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/fetch ./housing-archive/internal/testfixture -count=1
```

Expected: PASS with deterministic offline fixtures and sanitized public errors.

- [ ] **Step 5: Commit**

```bash
git add services/housing-archive/internal/fetch services/housing-archive/internal/testfixture
git commit -m "feat(housing-archive): add bounded synthetic fetch contracts"
```

### Task 9: Extract exact identity, metadata, asking prices and property relations

**Files:**
- Create: `services/housing-archive/internal/extract/document.go`
- Create: `services/housing-archive/internal/extract/identity.go`
- Create: `services/housing-archive/internal/extract/metadata.go`
- Create: `services/housing-archive/internal/extract/price.go`
- Create: `services/housing-archive/internal/extract/extract_test.go`
- Create: `services/housing-archive/internal/extract/testdata/synthetic-rea-detail.json`
- Create: `services/housing-archive/internal/extract/testdata/synthetic-domain-detail.json`

- [ ] **Step 1: Write failing synthetic extraction tests**

Cover REA double-stringified JSON and Domain `__NEXT_DATA__` synthetic derivatives; exact seed/final/embedded source+listing ID agreement; wrong source, redirect to another listing, related-property-only object, multiple equal candidates and ambiguous identity; non-empty metadata; absent versus zero bedrooms/land/building/geo; timestamps and source vintage; fixed, range, offers-over, under, auction, POA and unknown prices with currency/numeric presence. Test that property relations require actual address/profile evidence, preserve exact/building/ambiguity qualifiers, and never derive a property.com.au PID from an address.

- [ ] **Step 2: Run extraction tests red**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/extract -run 'TestExtract|TestIdentity|TestPrice|TestRelation' -count=1
```

Expected: FAIL because the archive parser and `ParseDetail` are absent.

- [ ] **Step 3: Implement fail-closed candidate selection and presence-aware harvest**

Walk script JSON and stringified JSON with depth/node caps, but select only candidates whose source+listing identity exactly matches both seed and final canonical URL. Unlike the collector, never let a richer related object win over identity. Return a typed `Detail{Snapshot, Price, Media, Relations, Discovery}` or a closed ambiguity/mismatch error. Marshal only recognized metadata into the metadata artifact, use explicit optional fields, record parser version and observation timestamps, and port the documented AU price classifications into archive-local code without importing `package main`. Keep raw body bytes outside the extractor and link both artifact hashes to the same detail observation in the runner.

- [ ] **Step 4: Run extraction and existing collector regression tests green**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/extract -count=1
cd services && GOWORK=off go test ./house-price-collector -run 'TestExtractDetail|TestParseAUPrice' -count=1
```

Expected: both PASS; the second command proves the untouched collector behavior remains intact.

- [ ] **Step 5: Commit**

```bash
git add services/housing-archive/internal/extract
git commit -m "feat(housing-archive): extract exact listing metadata and prices"
```

### Task 10: Discover ordered media and retain terminal policy outcomes

**Files:**
- Create: `services/housing-archive/internal/extract/media.go`
- Create: `services/housing-archive/internal/extract/media_test.go`
- Create: `services/housing-archive/internal/extract/testdata/synthetic-media-unknown.json`

- [ ] **Step 1: Write failing media-discovery tests**

Cover REA/Domain photos and at least one floorplan across the synthetic two-target set, stable ordering, captions, variants, dimensions, PDF documents, video and virtual-tour metadata, duplicate URLs with distinct relationships, malformed entries and unknown container/entry shapes. `media_discovery=complete` only when every recognized container and entry is understood; unknown shapes make it `uncertain`. Zero discovered assets and missing expected photo/floorplan evidence cannot produce a smoke pass. Video/virtual-tour bytes become `policy_skip`; a verified exact-target 404 can become terminal `asset_not_found`; neither erases metadata.

- [ ] **Step 2: Run media tests red**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/extract -run 'TestMedia|TestDiscovery|TestSmokeEvidence' -count=1
```

Expected: FAIL with undefined media discovery and outcome types.

- [ ] **Step 3: Implement strict media normalization**

Return one `MediaLink` per discovered relationship with detail observation ID, kind, ordinal, original URL, caption/variant/dimensions and a stable per-target media key. Preserve duplicate-source relationships even when their eventual artifact hash is shared. Reject more than 100 current discovered entries before any media request. Classify photo/floorplan/document downloads separately from policy-skipped video/tours; discovery state and positive smoke expectations travel with the parsed detail. Do not add a host to any allowlist from page data.

- [ ] **Step 4: Run all extraction tests green**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/extract -count=1
```

Expected: PASS, including non-vacuous photo/floorplan and unknown-shape cases.

- [ ] **Step 5: Commit**

```bash
git add services/housing-archive/internal/extract/media.go services/housing-archive/internal/extract/media_test.go services/housing-archive/internal/extract/testdata/synthetic-media-unknown.json
git commit -m "feat(housing-archive): preserve discovered media relationships"
```

### Task 11: Implement exact-host, rebinding-safe media HTTP and MIME/magic validation

**Files:**
- Create: `services/housing-archive/internal/fetch/transport.go`
- Create: `services/housing-archive/internal/fetch/transport_test.go`
- Create: `services/housing-archive/internal/fetch/media.go`
- Create: `services/housing-archive/internal/fetch/media_test.go`

- [ ] **Step 1: Write failing transport and content-validation tests**

Use fake resolver/dialer/round-tripper only; do not open external sockets. Cover exact host matching (including trailing-dot/case normalization and suffix lookalikes), HTTPS and no userinfo, every redirect revalidated, unknown hosts refused, and DNS answers/connection-time destinations rejecting loopback, private, link-local and unspecified IPv4/IPv6. Prove a DNS answer changed between validation and dial cannot bypass the dial check. Reject browser cookies and authorization headers; permit a normal Referer only for a predeclared host policy that requires it. Require HTTP 200 and declared-MIME plus detected-magic agreement for synthetic JPEG, PNG, WebP, GIF and PDF; reject HTML/challenge/error bodies, malformed data, mismatches, non-identity/uncertain content encoding, short reads and read errors.

- [ ] **Step 2: Run transport tests red**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/fetch -run 'TestTransport|TestRedirect|TestDNS|TestMediaMIME|TestMediaReject' -count=1
```

Expected: FAIL with undefined safe transport and media fetcher.

- [ ] **Step 3: Implement the fail-closed media adapter**

Construct an `http.Transport` with injected `net.Resolver`, controlled redirects, no proxy, no cookie jar, `DisableCompression=true`, `Accept-Encoding: identity`, response-header/read timeouts and the 25 MiB streaming limit. Validate every request and redirect against the exploration's predeclared exact hosts, and validate every resolved IP again inside `DialContext` immediately before dialing. Never copy browser headers/cookies. Detect magic from buffered leading bytes, compare it to a normalized declared MIME, then stream only validated decoded entity bytes to CAS. Any HTML/challenge/malformed/read/decompression uncertainty returns non-zero and non-complete without escalating headers or re-warming.

- [ ] **Step 4: Run the complete fetch suite green**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/fetch -count=1
```

Expected: PASS with no live network; all accepted formats and all refusal classes have tests.

- [ ] **Step 5: Commit**

```bash
git add services/housing-archive/internal/fetch/transport.go services/housing-archive/internal/fetch/transport_test.go services/housing-archive/internal/fetch/media.go services/housing-archive/internal/fetch/media_test.go
git commit -m "feat(housing-archive): secure bounded media downloads"
```

### Task 12: Orchestrate offline detail commit, per-asset resume and outcome mapping

**Files:**
- Create: `services/housing-archive/internal/ledger/commit.go`
- Create: `services/housing-archive/internal/ledger/commit_test.go`
- Create: `services/housing-archive/internal/archive/runner.go`
- Create: `services/housing-archive/internal/archive/resume.go`
- Create: `services/housing-archive/internal/archive/outcome.go`
- Create: `services/housing-archive/internal/archive/runner_test.go`
- Create: `services/housing-archive/internal/archive/resume_test.go`
- Create: `services/housing-archive/internal/archive/outcome_test.go`

- [ ] **Step 1: Write failing end-to-end synthetic runner tests**

Import `github.com/castlemilk/shorted.com.au/services/housing-archive/internal/testfixture` in the archive `_test.go` files and drive the runner with its reusable fixture fetchers plus a temporary ledger/CAS; do not reference helpers from another package's `_test.go` files. Assert detail CAS durability precedes one transaction containing observation, raw artifact, snapshot, metadata artifact, price and relations. Then exercise all media links, required downloads, dedup and policy skips. Interrupt after every injected commit/download point and resume with the same explicit exploration/target: completed assets are not refetched, immutable observations remain, retryable states retry, terminal not-found/policy-skip states do not, and new observations can link an existing artifact. Test identity/unknown-shape/zero-evidence failures, delisted classification without smoke pass, block/timeout retryability, caps and stale fencing.

Persist and assert target-local `photos_expected`/`photos_satisfied` and `floorplan_expected`/`floorplan_satisfied` evidence. A first target seeded with photos expected/satisfied and no floorplan expected/discovered must complete its own target smoke pass and return zero. Runner completion must not inspect the other target or require pair-wide floorplan coverage. Pin the full outcome/exit matrix from the spec, including non-zero verification/CAS/SQLite/media errors and zero only for complete requested work or a classified delisted target.

- [ ] **Step 2: Run runner tests red**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/archive ./housing-archive/internal/ledger -run 'TestRunner|TestResume|TestOutcome|TestCommit' -count=1
```

Expected: FAIL with undefined `Runner`, resume state and transactional commit methods.

- [ ] **Step 3: Implement one-target orchestration and fenced commits**

`Runner.Run(ctx, explorationID, targetID, owner)` loads and verifies one durable member, creates one run/attempt, and never enumerates remaining targets. Persist the non-empty final `http_entity` observation and raw body before extraction commit; store recognized metadata as a separate artifact; then commit snapshot/price/relation state. Discover and cap all entries before media downloads. For each asset, check `target_media_state` and validate a known artifact for zero-network resume, otherwise reserve/download/CAS/commit with heartbeat and current fencing token. Mark only the current target's smoke evidence and persist its successful `smoke_run_id` plus an exploration-local `smoke_sequence` (`1` for the first distinct target pass, `2` for the second) assigned in the fenced evidence transaction: exact identity, non-empty metadata/body, complete media discovery, satisfied target-local expected photos, satisfied floorplan only when this target was seeded `expect_floorplan=true`, and all required assets terminal. A photos-only target passes without a floorplan; pair-wide at-least-one-floorplan evidence is deliberately deferred to Task 17 finalization. Preserve delisted and every asset outcome distinctly. Return sanitized outcome counts and the matrix exit code.

- [ ] **Step 4: Run all archive, CAS and ledger tests green**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/archive ./housing-archive/internal/cas ./housing-archive/internal/ledger -count=1
```

Expected: PASS; repeated synthetic runs are resumable and no stale owner can commit.

- [ ] **Step 5: Commit**

```bash
git add services/housing-archive/internal/archive services/housing-archive/internal/ledger/commit.go services/housing-archive/internal/ledger/commit_test.go
git commit -m "feat(housing-archive): add resumable one-target archiving"
```

### Task 13: Capture the final main-frame decoded HTTP entity through CDP

**Files:**
- Create: `services/housing-archive/internal/browser/capture.go`
- Create: `services/housing-archive/internal/browser/capture_test.go`

- [ ] **Step 1: Write failing CDP event-correlation tests**

Use synthetic Playwright/CDP sessions and event sequences; do not attach to Chrome. Cover `Network.requestWillBeSent` redirect chains, frame/target/request correlation, `responseReceived`, loading finished/failed, final response selection, and `Network.getResponseBody`. Assert intermediate redirect/subframe/related-request bodies are never selected. Test plain and `base64Encoded=true` bodies, decoded SHA-256, content-encoding provenance, disk/prefetch/service-worker cache flags, non-empty `http_entity`, empty/unavailable/ambiguous/timed-out bodies, body over 10 MiB, more than five redirects and 120-second navigation. A serialized DOM may produce `serialized_dom` diagnostics but never raw-detail completion; `metadata_only` and `unknown` are also non-complete for raw-detail evidence. Pin exact identity handoff and `media_discovery` uncertainty from Task 9/10.

- [ ] **Step 2: Run capture tests red**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/browser -run 'TestCapture|TestMainFrame|TestResponseBody|TestBodyKind' -count=1
```

Expected: FAIL with undefined capture tracker and CDP fetcher.

- [ ] **Step 3: Implement the final-response capture state machine**

Create one archive-owned page and CDP session. Enable Network before navigation, track only the main-frame Document request and its redirect chain, and select the final response only after the matching finished event. Disable browser cache. Call `Network.getResponseBody` for that final request ID, record `base64Encoded`, base64-decode when flagged, and stream the decoded bytes to the bounded reader/CAS; CDP has already performed HTTP content decoding, so do not decompress again or hash serialized DOM. Record response cache provenance and request correlation. Empty, missing, conflicting or timed-out capture is retryable non-complete. Optionally save `page.Content()` as `serialized_dom`, but never substitute it for the detail artifact. Close only the owned page/session.

- [ ] **Step 4: Run browser capture and archive integration tests green**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/browser ./housing-archive/internal/archive -run 'TestCapture|TestMainFrame|TestResponseBody|TestBodyKind|TestRunner' -count=1
```

Expected: PASS for both sources' synthetic body/identity/media cases without a browser or network.

- [ ] **Step 5: Commit**

```bash
git add services/housing-archive/internal/browser/capture.go services/housing-archive/internal/browser/capture_test.go
git commit -m "feat(housing-archive): capture final decoded CDP response bodies"
```

### Task 14: Add the independent drainer lock, fail-closed CDP guard and hard watchdog

**Files:**
- Create: `services/housing-archive/internal/browser/lock.go`
- Create: `services/housing-archive/internal/browser/lock_test.go`
- Create: `services/housing-archive/internal/browser/guard.go`
- Create: `services/housing-archive/internal/browser/guard_test.go`
- Create: `services/housing-archive/internal/browser/policy.go`
- Create: `services/housing-archive/internal/browser/policy_test.go`
- Create: `services/housing-archive/internal/browser/watchdog.go`
- Create: `services/housing-archive/internal/browser/watchdog_test.go`

- [ ] **Step 1: Write failing lock, ownership, subresource and watchdog tests**

For the existing `HOUSING_CRAWL_LOCKDIR` mkdir protocol, prove the archive must acquire the lock itself, parent/child passthrough is refused, a live holder returns busy before any driver/request factory call, and only the acquired lock is released. For CDP, require an explicit loopback HTTP endpoint, exact dedicated profile path, native macOS Chrome, successful non-empty `lsof`, successful `ps`, listener/profile ownership agreement and no personal-profile path. Every absent/failed/ambiguous lookup refuses attachment. Pin no launch, re-warm, reconnect-after-challenge or foreign-process kill. Synthetic request events prove browser cache is disabled and automatic image, media, video and non-main-frame document subresources are blocked while main-frame document, scripts and styles remain allowed. A driver call ignoring context must still hit an independent wall-clock watchdog, close only archive-owned resources, release the lock, return retryable non-zero, and never auto-rewarm.

- [ ] **Step 2: Run guard and watchdog tests red**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/browser -run 'TestArchiveLock|TestCDPGuard|TestSubresource|TestWatchdog' -count=1
```

Expected: FAIL because archive lock/guard/policy/watchdog implementations are absent.

- [ ] **Step 3: Implement fail-closed browser controls**

Implement the mkdir/pid lock locally with an `owned` flag and no passthrough branch; use process-start identity for stale recovery rather than PID alone. Build a `Guard` with injected bounded `lsof`, `ps`, endpoint and profile inspectors; any error is a closed refusal with no raw argv/URL log. Require the existing dedicated profile, never a personal Chrome directory. Start Playwright only after lock and guard success. Apply `Network.setCacheDisabled` and Fetch interception before navigation, allowing only the main-frame Document navigation among document resources and blocking automatic media retrieval. Run each navigation and the 60-minute invocation under independent timers; on timeout abandon the stuck call, stop only the archive driver and owned page, and release the independently acquired lock. A block stops that source's live work and leaves retryable state.

- [ ] **Step 4: Run the complete browser suite green**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/browser -count=1
```

Expected: PASS, including fail-closed lookup failures, no passthrough and independent timeout cleanup.

- [ ] **Step 5: Commit**

```bash
git add services/housing-archive/internal/browser/lock.go services/housing-archive/internal/browser/lock_test.go services/housing-archive/internal/browser/guard.go services/housing-archive/internal/browser/guard_test.go services/housing-archive/internal/browser/policy.go services/housing-archive/internal/browser/policy_test.go services/housing-archive/internal/browser/watchdog.go services/housing-archive/internal/browser/watchdog_test.go
git commit -m "feat(housing-archive): fail closed on browser ownership and stalls"
```

## Chunk 3: Live gating, verification, takedown and rollout

### Task 15: Wire the explicitly gated one-target live command and stop signals

**Files:**
- Modify: `services/housing-archive/internal/app/app.go`
- Create: `services/housing-archive/internal/app/live.go`
- Create: `services/housing-archive/internal/app/live_test.go`
- Modify: `services/housing-archive/main.go`
- Create: `services/housing-archive/README.md`

- [ ] **Step 1: Write failing production-wiring tests**

Use subprocess/factory fakes to prove `run` and `resume` require `--live --exploration-id E --target-id T`, load exactly that member, acquire the independent lock before any CDP/HTTP request, and construct no adapter for seed/verify/status/delete dry-run. Test non-member, duplicate/extra target, busy lock, non-loopback/foreign/unknown Chrome, block, timeout, body uncertainty, unknown host, media failure, cap, fencing and verification outcomes. Assert a block stops that source without re-warm/retry, a delisted target is not smoke evidence and needs an explicitly seeded replacement, and no remaining-target/38-job/scheduler path exists. Capture logs and reject synthetic addresses, URLs, source text, media, driver WebSocket URLs and credentials.

- [ ] **Step 2: Run live-gate tests red**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/app -run 'TestLive|TestStop|TestSanitized|TestNoScheduler' -count=1
```

Expected: FAIL because production adapter construction and complete stop-signal mapping are absent.

- [ ] **Step 3: Wire live adapters without changing other commands**

`NewLive` opens the exact root/ledger, validates membership and persisted host allowlist, acquires the archive lock, validates the dedicated warmed Chrome, then constructs the CDP detail fetcher and safe HTTP media fetcher. The invocation deadline is 60 minutes including media and cleanup. Offline commands never call it. Document exact command syntax, private-root prerequisites, predeclared CDN hosts, no auto-warm policy, closed log classes and the spec's outcome/exit matrix in README without real listing examples. Do not change collector publisher refusal, public schemas, deployment files or BrandBrain configuration.

- [ ] **Step 4: Run app and full archive tests green**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/app ./housing-archive/internal/... -count=1
cd services && GOWORK=off go build ./housing-archive
```

Expected: PASS and build success; only explicit live requests invoke network/browser factories.

- [ ] **Step 5: Commit**

```bash
git add services/housing-archive/main.go services/housing-archive/internal/app services/housing-archive/README.md
git commit -m "feat(housing-archive): gate live acquisition to one persisted target"
```

### Task 16: Verify SQLite, CAS, paths, modes, orphans and temporary files offline

**Files:**
- Create: `services/housing-archive/internal/archive/verify.go`
- Create: `services/housing-archive/internal/archive/verify_test.go`
- Create: `services/housing-archive/internal/ledger/verify.go`
- Create: `services/housing-archive/internal/ledger/verify_test.go`

- [ ] **Step 1: Write failing verification and recovery tests**

Cover SQLite `integrity_check` and `foreign_key_check`, missing/extra/referenced/orphan objects, wrong path, symlink, wrong mode, compressed-size mismatch, truncated/invalid zstd, decompressed hash/original-size mismatch and temporary-file classification. Verify the ledger plus every present `ledger.sqlite-wal` and `ledger.sqlite-shm`: reject a symlink, non-regular file, wrong owner or non-`0600` mode without following/opening its target, while allowing sidecars to be absent after checkpoint/truncate. Stream verification rather than loading objects. Test orphan cleanup under the same independent lease/fencing exclusion, rechecking no active attempt owns the object immediately before unlink; referenced/shared artifacts survive. Define `partial`, `pre-final` and `final` semantics: missing `.done` is valid in partial/pre-final unfinalized work, final requires it, and an already-finalized run cannot lose it in any mode. Post-takedown verification uses partial and rejects stale target/marker references.

- [ ] **Step 2: Run verification tests red**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/archive ./housing-archive/internal/ledger -run 'TestVerify|TestOrphan|TestTemporary|TestDoneMode' -count=1
```

Expected: FAIL with undefined verifier and cleanup methods.

- [ ] **Step 3: Implement read-only verification and fenced cleanup**

`Verify(ctx, request)` opens the pinned root read-only where possible, runs both SQLite checks, calls the same no-follow owner/mode checks for the ledger and all present WAL/SHM sidecars before and after opening SQLite, validates every artifact row and object path/mode, streams zstd decompression while hashing/counting bytes, and walks the object tree without following symlinks to classify missing/orphan/temp entries. With only an exploration ID it verifies all exploration runs and treats manifest/done checks as optional unless a run is finalized; a run ID binds marker checks to that run, and final/finalize always require one. It never repairs during ordinary verification. A separate cleanup path acquires the writer exclusion, revalidates fencing and active attempts, and unlinks only confirmed orphans/temp files. Validate any present manifest/done marker in every mode; pre-final additionally requires a valid manifest. Return closed `verification_failed` with internal IDs/counts only.

- [ ] **Step 4: Run verification and regression suites green**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/archive ./housing-archive/internal/ledger ./housing-archive/internal/cas ./housing-archive/internal/privatefs -count=1
```

Expected: PASS, including partial/pre-final/final and shared-artifact cases.

- [ ] **Step 5: Commit**

```bash
git add services/housing-archive/internal/archive/verify.go services/housing-archive/internal/archive/verify_test.go services/housing-archive/internal/ledger/verify.go services/housing-archive/internal/ledger/verify_test.go
git commit -m "feat(housing-archive): verify private ledger and CAS offline"
```

### Task 17: Publish bounded manifests and manifest-bound done markers

**Files:**
- Create: `services/housing-archive/internal/archive/manifest.go`
- Create: `services/housing-archive/internal/archive/manifest_test.go`
- Modify: `services/housing-archive/internal/app/app.go`
- Modify: `services/housing-archive/internal/app/app_test.go`
- Modify: `services/housing-archive/README.md`

- [ ] **Step 1: Write failing manifest/finalization tests**

Build a `RunManifest` from durable exploration membership and evidence with fixed caps, per-target outcomes, counts by outcome, object/original/compressed byte counts and completion revision. The manifest's run ID is the **second successful target run**, and `contributing_run_ids` contains exactly the first and second successful target-run IDs in acquisition order. Test that both runs are distinct, successful, belong to the requested exploration and cover its two different members; require persisted `smoke_sequence=1` and `smoke_sequence=2` evidence and reject a first-run ID, an unrelated exploration's run, a repeated run, or a third/finalization-only run. Use a first target with satisfied photos and no expected floorplan: its Task 12 target pass is valid, but finalization must refuse until the second target supplies its expected satisfied floorplan. Only finalization evaluates the pair-wide at-least-one-satisfied-floorplan rule. Pin deterministic protojson → zstd temporary write/fsync/rename/parent-fsync to `manifests/<second-run-id>.protojson.zst`. The `.done` JSON contains only second run ID, manifest SHA-256 and completion revision and uses the same atomic protocol. Test stale/mismatched hash/revision/run ID/contributing IDs, truncated files and missing done in each verify mode.

- [ ] **Step 2: Run manifest tests red**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/archive -run 'TestManifest|TestFinalize|TestDone' -count=1
```

Expected: FAIL because manifest generation/finalization is absent.

- [ ] **Step 3: Implement the ordered finalization transaction**

Expose `verify --mode final --finalize --exploration-id E --run-id R`; without `--finalize`, final is read-only. Add CLI tests proving `--finalize` is rejected for partial/pre-final and requires both IDs. `R` must identify the second successful target run, not merely the latest timestamp or the first target's run. In one fenced read/validation transaction, prove `R` belongs to exploration `E`, require it to equal the current member's persisted `smoke_run_id` with `smoke_sequence=2`, read the other distinct member's persisted `smoke_run_id` with `smoke_sequence=1`, and record that sequence-ordered pair in `run_finalizations` and the manifest; do not infer order from timestamps or create a third/finalization-only run. The finalization state's `run_id` and second contributing run ID both equal `R`.

Finalization then holds writer exclusion and fencing, computes the current manifest with both contributing target-run IDs, atomically publishes it, runs pre-final ledger/CAS verification, persists the finalized revision and `run_finalizations` row with the current token, then atomically publishes the bound `.done` and runs final verification. Persisting finalized state before publication ensures a crash with a missing done is detected by every later verification mode. A pre-final failure leaves no new done; a post-done failure is non-zero and never hidden. Ordinary `verify --mode partial|pre-final|final` performs no manifest/done writes. Document the second-run binding in README. Manifest and marker files are `0600`, parent directories `0700`.

- [ ] **Step 4: Run manifest and complete archive tests green**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/archive -count=1
cd services && GOWORK=off go test ./housing-archive/internal/app -run 'TestFinalize' -count=1
```

Expected: PASS for the complete manifest → pre-final → finalized revision → done → final order, CLI gates and every stale-marker failure.

- [ ] **Step 5: Commit**

```bash
git add services/housing-archive/internal/archive/manifest.go services/housing-archive/internal/archive/manifest_test.go services/housing-archive/internal/app/app.go services/housing-archive/internal/app/app_test.go services/housing-archive/README.md
git commit -m "feat(housing-archive): bind final done markers to manifests"
```

### Task 18: Implement exact target takedown, shared-artifact survival and dedicated-only browser purge

**Files:**
- Create: `services/housing-archive/internal/ledger/delete.go`
- Create: `services/housing-archive/internal/ledger/delete_test.go`
- Create: `services/housing-archive/internal/browser/lifecycle.go`
- Create: `services/housing-archive/internal/browser/lifecycle_test.go`
- Modify: `services/housing-archive/internal/app/app.go`
- Create: `services/housing-archive/internal/app/delete_test.go`

- [ ] **Step 1: Write failing dry-run and takedown tests**

Seed two targets with observations, snapshots, prices, links, property relations, run/exploration references and one shared artifact plus one target-only artifact. Finalize using the second target run with both contributing run IDs, then delete the first contributing target in one subtest and the second/final contributing target in another. `delete --source ... --listing-id ...` without `--apply` changes nothing and prints counts only. Applied deletion holds the independent lease/lock, removes exactly matching source+listing data and exploration membership, and **inside the same SQLite deletion transaction** deletes every affected `run_finalizations` row and clears any affected finalized/completion state before any marker is removed. Recompute unreferenced artifacts after commit, unlink only those objects, then remove affected manifests/done markers and pass partial verification. Assert the surviving run, if any, no longer claims the deleted contributing run and no finalized run remains requiring a stale `.done`; post-takedown partial verification passes in both deletion orders. Shared artifacts survive. Test interruption after SQLite commit and after object unlink, stale fencing, secure-delete and WAL checkpoint/truncation. For browser cleanup, use a synthetic dedicated profile/history DB and fake process/CDP inspectors: Chrome must be confirmed stopped under the lock, only crawl-related cache/history entries are purged, symlink/personal/foreign/unknown profiles are refused, and no personal browser state is touched.

- [ ] **Step 2: Run takedown tests red**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/ledger ./housing-archive/internal/browser ./housing-archive/internal/app -run 'TestDelete|TestTakedown|TestDedicatedPurge' -count=1
```

Expected: FAIL because deletion and archive-local dedicated lifecycle purge are absent.

- [ ] **Step 3: Implement crash-safe delete and narrow profile cleanup**

Delete in the spec's order: independent lock and fenced writer exclusion → exact SQLite deletion transaction, including deletion of `run_finalizations` rows where either contributing run belongs to the target and clearing/resetting affected run/exploration finalization state → recompute/unlink newly unreferenced objects → remove affected completion markers → partial ledger/CAS verification. Finalization state must be cleared transactionally before marker unlink, so a crash cannot leave a surviving finalized row demanding a marker that takedown is about to remove; partial verification after either crash point follows the persisted state and never treats a deleted target as complete. Keep immutable-attempt history only until its target is explicitly deleted. Set `secure_delete=ON`, checkpoint/truncate WAL (or rebuild the private ledger if checkpoint cannot prove stale-page removal), and make no APFS physical-erasure claim. Implement the archive-local equivalent of the collector's dedicated-profile-only stop/no-symlink prune behavior because `package main` cannot be imported: exact profile/process match, no auto-launch, no foreign signal, then allowlisted cache removal. Open the stopped dedicated profile's synthetic/real History SQLite with exact source/CDN host predicates, delete visits before URL rows, secure-delete/checkpoint, and log counts only. Browser cleanup failure is non-zero and does not restore deleted archive data.

- [ ] **Step 4: Run takedown and post-delete verification tests green**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/ledger ./housing-archive/internal/browser ./housing-archive/internal/app ./housing-archive/internal/archive -run 'TestDelete|TestTakedown|TestDedicatedPurge|TestVerify' -count=1
```

Expected: PASS; dry-run is inert, shared objects survive and post-takedown partial verification succeeds without stale markers.

- [ ] **Step 5: Commit**

```bash
git add services/housing-archive/internal/ledger/delete.go services/housing-archive/internal/ledger/delete_test.go services/housing-archive/internal/browser/lifecycle.go services/housing-archive/internal/browser/lifecycle_test.go services/housing-archive/internal/app/app.go services/housing-archive/internal/app/delete_test.go
git commit -m "feat(housing-archive): add exact private target takedown"
```

### Task 19: Add counts-only status and repository isolation/provenance gates

**Files:**
- Create: `services/housing-archive/internal/app/status.go`
- Create: `services/housing-archive/internal/app/status_test.go`
- Create: `services/housing-archive/internal/app/isolation_test.go`

- [ ] **Step 1: Write failing status and isolation tests**

Status must report exploration/target/run counts, outcomes, object counts, original/compressed bytes, remaining cap and free space, with no source listing IDs, addresses, URLs, text or credentials. Isolation tests walk archive imports and reject `house-price-collector`, BrandBrain packages/URLs, public generated proto imports, HTTP servers, schedulers and cloud storage; reject any import of `internal/testfixture` from production/non-test files outside that package; assert no archive-generated file under `web/`, `sdks/`, `api/` or public schemas and no `.sqlite`, `.zst`, real capture or media file tracked beneath the service. Run the existing provenance checker against synthetic fixtures. Keep fixtures as raw synthetic JSON with `fixtureProvenance: "synthetic"`, invalid hosts, `ZZ`/`0000` locality and no real listing paths, so the existing signatures remain unchanged; do not modify or weaken the provenance scripts.

- [ ] **Step 2: Run status and isolation tests red**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/app -run 'TestStatus|TestIsolation|TestNoPrivateOutput' -count=1
```

Expected: FAIL because counts-only status and repository isolation checks are absent.

- [ ] **Step 3: Implement status and enforce synthetic provenance**

Aggregate only SQL counts/sums/outcome classes and filesystem free-space counts. Keep private selection/target fields out of formatted output. Add static isolation tests with a repo-root helper based on `runtime.Caller`, not the process working directory. Do not weaken existing provenance signatures or add real hosts/listing paths. A provenance failure is fixed by making the synthetic fixture less capture-like, never by adding an archive waiver.

- [ ] **Step 4: Run status, isolation and provenance tests green**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/app -count=1
node --test scripts/tests/portal-content-provenance.test.mjs
node scripts/check-portal-content-provenance.mjs
```

Expected: all PASS with no private output, no real portal content and unchanged provenance scripts.

- [ ] **Step 5: Commit**

```bash
git add services/housing-archive/internal/app/status.go services/housing-archive/internal/app/status_test.go services/housing-archive/internal/app/isolation_test.go
git commit -m "test(housing-archive): prove privacy and repository isolation"
```

### Task 20: Run complete offline readiness, including explicitly gated synthetic volume recovery

**Files:**
- Create: `services/housing-archive/internal/volume/volume_test.go`
- Create: `services/housing-archive/internal/volume/volume_harness_test.go`
- Modify: `services/housing-archive/README.md`

- [ ] **Step 1: Write the actual-volume synthetic test with a second explicit gate**

Write `volume_test.go` calling a not-yet-defined `newSyntheticVolumeHarness`. `TestSyntheticVolumeRecovery` must skip by default and refuse unless `HOUSING_ARCHIVE_VOLUME_TEST=1` and `HOUSING_ARCHIVE_VOLUME_TEST_ROOT` exactly equals the hard-coded live root. It creates a unique synthetic exploration under that root with fixture-only fetchers, proves root modes, decoded body hash, crash before/after CAS rename, newer-token release of only the interrupted owner's reservations with live-owner reservations protected, resume without duplicate bytes, manifest-bound done verification and exact cleanup of only its synthetic rows/objects. It must refuse if asked to reuse a non-synthetic exploration and must never start Chrome, resolve a portal, make HTTP requests or print private values. Document that this is an offline local-volume write test, not live acquisition.

- [ ] **Step 2: Run the test without its gate and prove it is inert**

```bash
cd services && GOWORK=off go test ./housing-archive/internal/volume -run TestSyntheticVolumeRecovery -count=1 -v
```

Expected: FAIL with undefined `newSyntheticVolumeHarness`; a SKIP is not a valid red/green substitute.

- [ ] **Step 3: Implement the gated synthetic volume harness and complete offline documentation**

Implement the harness in `volume_harness_test.go` using the existing public/internal archive APIs and explicitly importing `internal/testfixture` for its reusable detail/media fetchers and crash/event scripts; do not rely on another package's `_test.go` definitions and do not add a production volume-test command. After implementation, the ungated command in Step 2 must report SKIP and write nothing. Document the difference between ordinary temporary-root tests, the explicitly enabled synthetic actual-volume test, and live acquisition. Include `go test`, build, collector extraction regressions, proto drift, provenance and isolation commands. Offline readiness requires every ordinary test non-skipped, the volume test explicitly run non-skipped on `gamma-systems-2`, and no diff under public generated trees.

- [ ] **Step 4: Run the complete offline readiness suite**

```bash
cd services && GOWORK=off go test ./housing-archive/... -count=1
cd services && GOWORK=off go test ./house-price-collector -run 'TestExtractDetail|TestParseAUPrice' -count=1
cd services && GOWORK=off go build ./housing-archive
node --test scripts/tests/portal-content-provenance.test.mjs
node scripts/check-portal-content-provenance.mjs
git diff --exit-code -- proto services/gen web/src/gen sdks api/schema/generated web/public
```

Expected: all PASS, successful build and no public generated diff; the volume test is the only default SKIP. Then, only when local private-volume writes are intended:

```bash
cd services && HOUSING_ARCHIVE_VOLUME_TEST=1 HOUSING_ARCHIVE_VOLUME_TEST_ROOT=/Volumes/gamma-systems-2/shorted-crawl/housing-property-archive GOWORK=off go test ./housing-archive/internal/volume -run TestSyntheticVolumeRecovery -count=1 -v
```

Expected: non-skipped PASS using synthetic fixtures only. Do not proceed to live smoke if any check fails or is skipped.

- [ ] **Step 5: Commit**

```bash
git add services/housing-archive/internal/volume/volume_test.go services/housing-archive/internal/volume/volume_harness_test.go services/housing-archive/README.md
git commit -m "test(housing-archive): verify offline and volume recovery readiness"
```

### Task 21: Separately authorized two-listing live smoke and closeout

**Files:**
- Modify: `services/housing-archive/README.md`
- No implementation files and no committed captures, selection JSON, logs, ledgers, manifests or media.

- [ ] **Step 1: Confirm the live gate is a separate owner action**

Do not run this task during offline implementation. Require fresh explicit owner authorization for this exact two-listing smoke, stable queue health, the dedicated already-warmed native macOS Chrome, the independent listing-drainer lock free, and the private selection JSON stored outside git with mode `0600`. The selection names exactly one active REA and one active Domain target, non-empty metadata/photos, positive floorplan coverage across the pair, and only the verified exact CDN hosts needed by those targets. Any block is a stop signal; never bypass it or auto-rewarm. Expansion requires fresh owner/source-policy review.

- [ ] **Step 2: Seed locally and prove zero network**

With private environment variables supplying IDs (never literal private values in shell history/logs), run:

```bash
cd services && GOWORK=off go run ./housing-archive seed --selection "$PRIVATE_SELECTION_PATH"
cd services && GOWORK=off go run ./housing-archive status --exploration-id "$EXPLORATION_ID"
cd services && GOWORK=off go run ./housing-archive verify --exploration-id "$EXPLORATION_ID" --mode partial
```

Expected: exactly two durable members, zero network/browser factory activity, counts-only output and partial verification PASS. Confirm Task 20's actual-volume synthetic test passed before continuing.

- [ ] **Step 3: Run one source alone, then the other only after the first passes**

For the selected REA target (or Domain first only if the other source is blocked and its work remains stopped):

```bash
cd services && GOWORK=off go run ./housing-archive run --live --exploration-id "$EXPLORATION_ID" --target-id "$REA_TARGET_ID"
cd services && GOWORK=off go run ./housing-archive verify --exploration-id "$EXPLORATION_ID" --run-id "$REA_RUN_ID" --mode partial
cd services && GOWORK=off go run ./housing-archive run --live --exploration-id "$EXPLORATION_ID" --target-id "$DOMAIN_TARGET_ID"
cd services && GOWORK=off go run ./housing-archive verify --exploration-id "$EXPLORATION_ID" --run-id "$DOMAIN_RUN_ID" --mode partial
```

Record acquisition order explicitly. After REA-first then Domain, set:

```bash
FIRST_RUN_ID="$REA_RUN_ID"
SECOND_RUN_ID="$DOMAIN_RUN_ID"
```

For Domain-first then REA, instead set `FIRST_RUN_ID="$DOMAIN_RUN_ID"` and `SECOND_RUN_ID="$REA_RUN_ID"`. Never infer order from lexical source names or timestamps: `SECOND_RUN_ID` is always the second successful target invocation.

Expected: each returns zero only under the outcome matrix, proves non-empty final decoded body capture independently for its source, exact identity and target-local expected media. The first target may pass with photos and no floorplan when its selection did not require one; pair-wide floorplan evidence remains a finalization gate. Busy lock means no requests; blocked/timeout/uncertain/host/media/cap failure is non-zero and stops that source.

If either target is delisted, do not count it as smoke evidence, mutate the existing exploration or finalize it. Changed membership remains refused. Require fresh explicit owner authorization for a **new exploration ID**, with a new private selection containing the explicitly selected replacement and the other explicitly selected target. Seed and rerun **both** targets in that new exploration, even if the other target passed in the old exploration:

```bash
cd services && GOWORK=off go run ./housing-archive seed --selection "$REPLACEMENT_SELECTION_PATH"
cd services && GOWORK=off go run ./housing-archive run --live --exploration-id "$REPLACEMENT_EXPLORATION_ID" --target-id "$REPLACEMENT_TARGET_ID"
cd services && GOWORK=off go run ./housing-archive verify --exploration-id "$REPLACEMENT_EXPLORATION_ID" --run-id "$REPLACEMENT_FIRST_RUN_ID" --mode partial
cd services && GOWORK=off go run ./housing-archive run --live --exploration-id "$REPLACEMENT_EXPLORATION_ID" --target-id "$OTHER_EXPLICIT_TARGET_ID"
cd services && GOWORK=off go run ./housing-archive verify --exploration-id "$REPLACEMENT_EXPLORATION_ID" --run-id "$REPLACEMENT_SECOND_RUN_ID" --mode partial
EXPLORATION_ID="$REPLACEMENT_EXPLORATION_ID"
FIRST_RUN_ID="$REPLACEMENT_FIRST_RUN_ID"
SECOND_RUN_ID="$REPLACEMENT_SECOND_RUN_ID"
```

Swap the two replacement run commands only when the newly authorized source order requires it, and keep `REPLACEMENT_SECOND_RUN_ID` bound to the actual second invocation. There is no automatic replacement selection or transfer of membership, smoke-pass evidence, smoke sequence, contributing run IDs, completion revision or finalization state from the prior exploration. Fresh observations are required for both targets; CAS dedup may share already verified bytes only after the new observations and relationships commit. Step 4 finalizes this replacement exploration, not the delisted one.

- [ ] **Step 4: Finalize only after both targets pass and report sanitized evidence**

Set `FINAL_RUN_ID` from the actual second successful target run for whichever source order or newly authorized replacement exploration was used; never select the first run or hard-code Domain/REA:

```bash
FINAL_RUN_ID="$SECOND_RUN_ID"
cd services && GOWORK=off go run ./housing-archive verify --exploration-id "$EXPLORATION_ID" --run-id "$FINAL_RUN_ID" --mode final --finalize
cd services && GOWORK=off go run ./housing-archive verify --exploration-id "$EXPLORATION_ID" --run-id "$FINAL_RUN_ID" --mode final
cd services && GOWORK=off go run ./housing-archive status --exploration-id "$EXPLORATION_ID"
```

Expected: validation binds the second run to the selected exploration, the manifest records `FIRST_RUN_ID` and `SECOND_RUN_ID` as its two contributing target runs, then ordered manifest write → pre-final verification → finalized revision → manifest-bound done publication → final verification, all PASS. Independently check non-empty bodies, object hashes, relationships, `0700`/`0600` modes and sanitized logs without printing private examples. Report only object counts, original/compressed bytes, outcome counts and remaining free space. No production action, deployment, public write, BrandBrain call, scheduler installation or corpus expansion is authorized.

- [ ] **Step 5: Commit the runbook clarification only**

```bash
git add services/housing-archive/README.md
git commit -m "docs(housing-archive): record authorized two-listing smoke gate"
```

Expected: the commit contains documentation only. Keep all live evidence on the exact private volume; never commit it.
