# Housing crawl status accuracy and dashboard visibility

## Goal

Give operators the same honest housing-crawl status in the BrandBrain macOS
agent, Shorted `/admin`, and Paprika. Distinguish four things that are currently
conflated:

1. **Catalog coverage:** which target suburbs have persisted crawl data and how
   fresh it is.
2. **Queue activity:** pending, claimed, deferred, failed and succeeded queue
   rows. These are work records, not geographic coverage.
3. **Rig health:** whether a managed collector is actually running, warming,
   blocked, dry-run, held or silent.
4. **Ingest/finalization:** whether Shorted accepted and applied a sweep and
   refreshed the public read models.

A successful enqueue, terminal queue row, unexpired lease or warm browser alone
must never be presented as successful coverage.

## Verified problems to correct

- BrandBrain's macOS `completion` counts `succeeded + failed` as done; its
  `successRate` and per-state bars use accumulated queue rows rather than the
  current catalog.
- Per-state/sample totals mix a bounded row sample with whole-queue counts;
  `liveActiveCount` treats an unexpired lease as proof of active crawling.
- The Swift runtime model drops portal and in-flight count fields and does not
  render a run's dry-run flag. The agent queue DTO omits available start/finish
  timestamps.
- Shorted's generic `crawl_run_status` projection mixes server-enqueue and rig
  drain operations, uses static legacy launchd cadence labels, and treats an
  `ok` row with no finish timestamp as healthy.
- Paprika currently sees only generic job rows and drops useful run detail.
- `classifyFreshness` measures catalog suburbs with at least one persisted
  listing. Never-crawled and zero-baseline states are coverage gaps, not proof
  of health; the UI must say so even where the existing alarm deliberately does
  not fire.

## Canonical Shorted read model

Add an admin-only `GET /api/admin/housing-crawl`, protected by the existing
`adminAuthMiddleware`/`INTERNAL_SERVICE_SECRET` path. It is read-only, counts and
timestamps only, and returns no listing rows, addresses, prices, portal content,
credentials or raw error text.

Extract the existing MCP `crawlStatus` assembly into a shared internal read
service used by both the MCP tool and this HTTP endpoint. Do not make Paprika
call MCP and do not add another writer. Preserve independent source status:
`available`, `degraded`, `unconfigured` and `unknown` are data, not transport
success. A partial response is explicitly incomplete; a missing source never
becomes zero or healthy.

Response sections:

- `generated_at`, `complete`, `sources`, `notes`.
- `rigs`: rig id, liveness, heartbeat, collector version/drift, state, drain
  enablement/holds, current job/phase/round, live counts, last progress, dry-run,
  Chrome/driver, per-portal breakers, alarms, ingest probe and last drain.
- `queue`: BrandBrain's authoritative housing-only status/source counts, with an
  explicit `measure: "queue_rows"` and `current_catalog: false`. No completion
  or coverage percentage is computed from these rows.
- `coverage`: catalog total, observed, never-observed, fresh within TTL, stale
  over TTL, freshest/median/oldest observed age, and per-state totals. Include
  `observed_at` and the TTL used. Null ages remain null when no baseline exists.
- `ingest`: open/expiring/expired dispatch counts, applied/blocked/partial and
  rejected receipt counts for bounded windows, quarantine reasons, latest
  accepted receipt and finalizer watermark/update timestamps.
- `schedules`: actual server scheduler names, state, cadence and last dispatch.

### One catalog/freshness definition

Move the existing target type/catalog and the current catalog freshness query
and classifier into `services/pkg/housingcrawl` behind exported read APIs. Keep
thin aliases/wrappers in `house-price-collector` so enqueue, delta selection and
`-mode freshness` retain their current behavior and tests. The Shorted store
uses the same catalog rows and `property_listings.last_seen_at` query; it must
not derive a denominator from `crawl_jobs` or `crawl_dispatch`.

`observed` means at least one matching persisted listing. `fresh` means observed
and `last_seen_at` is within the configured TTL. These labels are used verbatim
in both dashboards. The read model may additionally report latest accepted
receipt evidence, but must not silently substitute it for the catalog query.

The read service executes independent BrandBrain, Shorted DB and scheduler reads
with bounded contexts. Existing MCP timeouts remain the outer ceiling. Errors
are reduced to the existing closed/source-safe vocabulary.

## Shorted admin

Add a dedicated **Housing crawl** panel to `/admin` using a server action with
its own `requireAdmin()` check and the same internal-secret fetch pattern as
`getJobsOverview`.

The panel shows, in order:

1. Actual rig state and current operation, including dry-run and last progress.
2. Catalog observed/fresh/stale/never-observed counts and per-state coverage.
3. Portal breakers and current queue activity.
4. Accepted/rejected ingest evidence, quarantine and finalizer freshness.
5. Source degradation/unavailability as a visible warning.

Use existing shadcn primitives for the card, badges and table. Numbers are
labelled with their evidence window and measure. Unknown values render `—`, not
zero. A busy queue with stale coverage is visibly degraded; an empty queue after
fresh full coverage is healthy.

For the existing generic jobs list, minimally correct the legacy mapping:
name server-enqueue rows as enqueue operations, name agent rows as drains, use
`unknown` rather than `ok` when an `ok` row has no finish timestamp, and replace
static launchd cadence text with fleet/server-managed wording. Add an explicit
incomplete/notes marker when the crawl status store read fails instead of
silently omitting those rows.

## Paprika

Extend Paprika's existing Shorted admin connector to call the fixed endpoint,
not MCP. Add fixed, schema-checked operations such as:

- `admin_housing_rigs` — one row per rig/portal where applicable;
- `admin_housing_queue` — one row per queue status/source;
- `admin_housing_coverage` — overall and per-state observed/fresh/stale counts;
- `admin_housing_ingest` — receipt/dispatch/finalization evidence.

Preserve source degradation and unknown/null values in the frames. Extend the
existing `shorted-platform-health` dashboard with coverage and freshness summary
widgets, current rig state, queue activity, portal/ingest failures and run age.
Do not label these as crawl coverage unless the row comes from `coverage`.

Keep the existing `admin_jobs` operations working. Add their message/record/host
identity fields only where needed to make the generic rows intelligible; the new
housing operations are the canonical detailed view.

## BrandBrain macOS agent

Correct the existing queue viewer without adding Shorted credentials to the
agent:

- Rename the hero to **Terminal queue share**, and its count to terminal queue
  rows. Failed rows remain visible and are never called covered.
- Rename success to **Terminal queue success** and **Coverage by state** to
  **Queue rows by state**. Restrict sample aggregation to `kind="housing"` and
  label sampled/partial results explicitly.
- Do not mix sample-derived expired leases with whole-queue counts. Show queue
  `in_progress` as **claimed** and expired leases as **expired claims (sampled)**
  unless the sample is complete. Remove the queue-only live pulse.
- Actual running state belongs to the runtime card, driven by `in_flight` and a
  fresh `last_progress_at`. Decode/render live counts and portal breakers already
  present in the heartbeat, and show a prominent **DRY RUN** badge when set.
- Serialize the queue DTO's existing started/completed timestamps and render
  them where the row currently falls back to misleading missing values.

The agent need not display true catalog coverage in this change; its queue view
becomes honest, while Shorted/Paprika provide the canonical catalog view.

## Tests and verification

### Shorted

- Shared catalog extraction is behavior-preserving: existing collector target,
  delta and freshness tests run unchanged against the compatibility wrappers.
- Coverage fixtures prove failed/queued work does not increase observed/fresh
  coverage, never-observed and zero-baseline states remain explicit, and
  per-state totals sum to the catalog total.
- HTTP/MCP responses agree for the same fixture, keep unavailable sources
  visible, expose no raw listing fields, and enforce admin authentication.
- Generic job mapping tests cover enqueue-vs-drain labels, nil finish time and
  store-read incompleteness.
- Web tests cover dry-run, stale coverage with a busy queue, unknown values and
  degraded sources. Verify the running `/admin` page in a browser.

### Paprika

- Connector fixtures validate operation schemas, null/unknown preservation and
  source errors; unsupported/arbitrary paths remain rejected.
- Validate the dashboard JSON and inspect rendered panels against a recorded
  admin response containing active, failed, expired and fresh coverage cases.

### BrandBrain

- Swift model tests pin the renamed terminal-queue semantics, housing-only state
  samples, claim-vs-runtime distinction, dry-run and portal/in-flight decoding.
- Backend DTO tests cover started/completed timestamps.
- Build/test the macOS app and inspect the Real Estate view against the live
  local runtime without using a personal Chrome profile.

### Live cross-surface check

After deployment, compare one bounded interval across all three surfaces. The
same rig, queue counts, catalog totals, latest accepted receipt and dry-run state
must agree. Independently query Shorted's read-only database for latest accepted
receipt/event timestamps; do not use the dashboard itself as its own proof.

## Rollout

No database migration or public protobuf change is required. Deploy Shorted API
and web before pointing Paprika at the new endpoint, then deploy Paprika and the
BrandBrain app. Existing crawl writers and schedules remain unchanged. If the
BrandBrain fleet credential is absent, the new surfaces show rig/queue state as
unconfigured while Shorted-owned coverage and ingest evidence remain available.
