# Housing crawl status accuracy and dashboard visibility

## Goal

Give operators honest housing-crawl status in the BrandBrain macOS agent,
Shorted `/admin`, and Paprika. Distinguish:

1. **Catalog coverage:** target suburbs with persisted crawl data and its age.
2. **Queue activity:** pending, claimed, deferred, failed and succeeded queue
   rows. These are work records, not geographic coverage.
3. **Rig health:** whether a managed collector is running, warming, blocked,
   dry-run, held or silent.
4. **Ingest/finalization:** accepted sweep outcomes, quarantine and public-model
   refresh evidence.

A successful enqueue, terminal queue row, unexpired lease or warm browser alone
is never presented as successful coverage.

## Verified problems to correct

- BrandBrain's macOS `completion` counts `succeeded + failed` as done; queue
  success and per-state bars use accumulated rows rather than the catalog.
- Per-state/sample totals mix a bounded row sample with whole-queue counts;
  `liveActiveCount` treats an unexpired lease as proof of active crawling.
- The Swift runtime model drops portal and in-flight count fields and does not
  render dry-run. The agent queue DTO omits available start/finish timestamps.
- Shorted's generic `crawl_run_status` projection mixes server-enqueue and rig
  drain operations, uses static legacy launchd cadence labels, and treats an
  `ok` row with no finish timestamp as healthy and succeeded.
- Paprika currently sees only generic job rows and drops useful run detail.
- `classifyFreshness` measures catalog suburbs with at least one persisted
  listing. Never-crawled and zero-baseline states are coverage gaps, not proof
  of health; the UI must say so even where the existing alarm deliberately does
  not fire.

## Canonical Shorted read model

Add admin-only `GET /api/admin/housing-crawl`, protected by the existing
`adminAuthMiddleware`/`INTERNAL_SERVICE_SECRET` path. It is read-only, counts and
timestamps only, and returns no listing rows, addresses, prices, portal content,
credentials or raw error text.

Extract the existing MCP `crawlStatus` assembly into a separate Shorted-internal
read service used by both MCP and HTTP. Do not make Paprika call MCP and do not
add a writer. Keep BrandBrain clients out of `services/pkg/housingcrawl`.

Response sections:

- `generated_at`, `complete`, `sources`, `notes`.
- `rigs`: rig id, liveness, heartbeat, agent version, optional collector
  revision/modified/drift, state, drain enablement and optional hold, current
  job/phase/round, live counts, last progress, optional dry-run, Chrome/driver,
  per-portal breakers, alarms, ingest probe and last drain.
- `queue`: BrandBrain's authoritative housing-only status/source counts, with
  `measure: "queue_rows"` and `current_catalog: false`. No completion or
  coverage percentage is computed from these rows. The section is nullable and
  marked unavailable when its read fails; an empty array never substitutes for
  an unavailable answer.
- `coverage`: catalog total, observed, never-observed, fresh within TTL, stale
  over TTL, freshest/median/oldest observed age, and per-state totals. Include
  `observed_at` and the effective TTL. Null ages remain null with no baseline.
- `ingest`: open/expiring/expired dispatch counts, persisted
  COMPLETE/PARTIAL/BLOCKED receipt counts for bounded windows, quarantine
  reasons, latest accepted receipt and finalizer watermark/update timestamps.
  Do not call BrandBrain failed jobs ingest rejections: `not_dispatched`,
  `target_mismatch` and `dispatch_expired` currently return before a receipt is
  inserted. Expired open dispatches come from `crawl_dispatch`, not a fabricated
  rejection-receipt count.
- `schedules`: actual server scheduler names, state, cadence and last dispatch.

Read BrandBrain rigs and queue independently, with separate `brandbrain_rigs`
and `brandbrain_queue` source states. Shorted DB and scheduler reads are also
independent and bounded. Every source reports `available`, `degraded`,
`unconfigured` or `unknown`; any required read failure sets `complete=false`.
An error is reduced to the existing closed/source-safe vocabulary. Rig failure
must not suppress a successful queue read, and queue failure must not leave the
fleet source marked available.

Extend Shorted's BrandBrain DTOs before projecting them: decode the optional
collector block, drain hold and optional last-run dry-run. `rigStatus` preserves
these fields. Missing dry-run or a missing drain job remains unknown, never
`false`. Fixtures cover true, false and omitted values plus collector drift and
held drains.

### One catalog/freshness definition

Extend the shared `services/pkg/housingcrawl` target type with the catalog's
`Capital` and `Dwellings` fields and move the canonical 500-target catalog there.
Use a type alias in the collector. Existing collector-only methods such as
`domainSearchURL`, `reaSearchURL`, `regionCode` and `regionName` become ordinary
wrapper functions (or direct calls to the shared conversion instead of `lib`);
new methods cannot remain on an alias.

Move the existing freshness row query and classifier into that package behind
exported read APIs. Keep thin collector wrappers so enqueue, delta selection and
`-mode freshness` retain their tests and behavior except for the explicitly
aligned TTL boundary below. The Shorted store uses the same catalog and
`property_listings.last_seen_at` query; it never derives a denominator from
`crawl_jobs` or `crawl_dispatch`.

`observed` means at least one matching persisted listing. `fresh` means observed
and its age is within the effective TTL. Both use `age >= TTL` as the stale/due
boundary, removing the current `classifyFreshness` (`>`) versus delta selection
(`>=`) discrepancy. The default remains 24h. API and collector read the same
`CRAWL_DELTA_TTL_HOURS`; Terraform supplies one shared value to both deployments,
and the response reports the effective value. Tests pin default, override and
exact-boundary behavior.

Latest accepted receipt evidence remains separate from the catalog query.

## Shorted admin

Add a dedicated **Housing crawl** panel to `/admin` using a server action with
its own `requireAdmin()` check and the internal-secret fetch pattern used by
`getJobsOverview`.

The panel shows:

1. Actual rig state/current operation, dry-run and last progress.
2. Catalog observed/fresh/stale/never-observed counts and per-state coverage.
3. Portal breakers and current queue activity.
4. Accepted/blocked/partial ingest evidence, quarantine and finalizer freshness.
5. Source degradation/unavailability as a visible warning.

Use existing shadcn primitives for the card, badges and table. Numbers carry
their evidence window and measure. Unknown values render `—`, not zero. A busy
queue with stale coverage is degraded; an empty queue after fresh full coverage
can be healthy.

For the existing generic jobs list, minimally correct the legacy mapping:
name server-enqueue rows as enqueue operations, name agent rows as drains, use
fleet/server-managed wording instead of static launchd cadence, and make an
`ok` row with no finish timestamp `unknown` for BOTH health and last-run status.
Add an explicit incomplete/notes marker when the crawl status store read fails
instead of silently omitting those rows.

## Paprika

Extend Paprika's existing Shorted admin connector to call the fixed endpoint,
not MCP. Add fixed, schema-checked operations:

- `admin_housing_rigs` — one row per rig/portal where applicable;
- `admin_housing_queue` — one row per queue status/source;
- `admin_housing_coverage` — overall and per-state observed/fresh/stale counts;
- `admin_housing_ingest` — persisted receipt/dispatch/finalization evidence;
- `admin_housing_sources` — generated time, complete flag and source status.

Every operation carries `generated_at`, `complete` and relevant source status.
When a whole section is unavailable, emit an explicit unknown/status row with
null measurements rather than an empty successful frame. The source-status
warning panel is required beside the data widgets. Tests cover an HTTP-200
partial response, including absent rigs/queue/coverage and null counts.

Extend `shorted-platform-health` with coverage/freshness widgets, current rig
state, queue activity, portal/ingest failures and run age. Do not label queue
rows as crawl coverage. Keep existing `admin_jobs` operations working; add
message/record/host identity only where needed to make generic rows legible.

## BrandBrain macOS agent

Correct the queue viewer without adding Shorted credentials to the agent:

- Rename the hero to **Terminal queue share**, its count to terminal queue rows,
  success to **Terminal queue success**, and **Coverage by state** to **Queue
  rows by state**. Failed rows are never called covered.
- In the Go runtime (`crawl_jobs_view.go`), restrict sample-derived state,
  totals and expired-claim calculations to `kind="housing"`; `TotalSampled` is
  the housing sample size, not every decoded row. Add mixed-kind Go tests.
- Do not mix sample-derived expired leases with whole-queue counts. Show queue
  `in_progress` as **claimed** and expired leases as **expired claims
  (sampled)** unless the sample is complete. Remove the queue-only live pulse.
- Actual running state belongs to the runtime card. Show running only when
  `in_flight` exists and `last_progress_at` is between zero and five minutes old
  at the local fetch clock. Missing progress, age over five minutes, or a
  timestamp more than 60 seconds in the future is **stalled/unknown**, never a
  live pulse. Decode/render live counts and portal breakers and show a prominent
  **DRY RUN** badge when true; omitted dry-run is unknown.
- Serialize the queue DTO's existing started/completed timestamps and render
  them where missing values currently produce misleading output.

The agent need not display catalog coverage in this change; its queue view
becomes honest, while Shorted/Paprika provide the canonical catalog view.

## Tests and verification

### Shorted

- Shared catalog extraction preserves existing collector target, delta and
  freshness tests through compatibility wrappers, including method-to-wrapper
  conversions.
- Coverage fixtures prove failed/queued work does not increase observed/fresh
  coverage, never-observed and zero-baseline remain explicit, and per-state
  totals sum to the catalog total.
- HTTP/MCP responses agree for the same fixture, keep independent unavailable
  sources visible, expose no raw listing fields and enforce admin auth. Include
  rig-success/queue-failure and rig-failure/queue-success cases.
- DTO fixtures cover optional dry-run/collector/hold presence. Generic job tests
  cover enqueue-vs-drain labels and nil finish yielding unknown health AND run
  status.
- Web tests cover dry-run, stale coverage with a busy queue, unknown values and
  degraded sources. Verify the running `/admin` page in a browser.

### Paprika

- Connector fixtures validate schemas, null/unknown preservation and source
  errors; arbitrary paths remain rejected.
- Validate dashboard JSON and inspect recorded active/failed/expired/fresh
  cases. Apply the reviewed dashboard through Paprika's authenticated,
  ETag-gated authoring/import flow, then verify read, query and render.

### BrandBrain

- Go tests pin housing-only state/total/claim samples and mixed-kind inputs.
- Swift tests cover renamed presentation, claimed-vs-runtime labeling,
  dry-run/portal/in-flight decoding, and the five-minute/60-second clock rules.
  An expired claim never pulses; stale progress is stalled/unknown; only fresh
  in-flight progress shows running.
- Backend DTO tests cover started/completed timestamps. Build/test the app and
  inspect Real Estate against the live local runtime without using a personal
  Chrome profile.

### Live cross-surface matrix

- All applicable surfaces: queue totals and runtime/dry-run evidence agree.
- Agent versus Shorted/Paprika: shared rig runtime fields agree.
- Shorted versus Paprika: catalog totals, accepted receipts and finalization
  agree.
- Independently query Shorted's read-only DB for latest accepted receipt/event
  timestamps; the dashboard is not its own proof.

## Rollout

No database migration or public protobuf change is required. Deploy Shorted API
and web before pointing Paprika at the new endpoint. Release the
compatibility-tolerant BrandBrain macOS app before deploying the backend change
that omits `last_progress_at`; older apps require that key and otherwise reject
the whole status response. The app treats started/completed/progress timestamps
as optional and remains compatible with the older backend. Deploy Paprika's
connector, then apply the dashboard document through the authenticated
ETag-gated procedure and verify it live. Existing crawl writers and schedules
remain unchanged. If the
BrandBrain fleet credential is absent, rig/queue state is unconfigured while
Shorted-owned coverage and ingest evidence remain available.
