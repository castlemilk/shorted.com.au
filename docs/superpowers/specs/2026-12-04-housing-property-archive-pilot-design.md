# Private housing property archive — exploratory smoke test

## Scope

Build a standalone local archive and test it with **one explicitly selected active
REA listing and one explicitly selected active Domain listing**. The archive keeps
the detail response, recognized metadata and asking-price observations, plus
original image/floorplan bytes and their source relationships on
`gamma-systems-2`.

The owner has waived a separate authorization-review gate for this exploratory
public-data test. This is not production approval, a scheduler launch or authority
to build the systematic corpus. Portal blocks remain stop signals, never something
to bypass. Any expansion beyond the two smoke targets requires a fresh owner and
source-policy review.

Offline implementation and verification come first. Live acquisition is a separate
explicit step and is refused unless `--live --exploration-id <id> --target-id <id>`
selects one persisted smoke target.

## Separate runner

Create `services/housing-archive` in the existing Go module. The current
`house-price-collector -mode details` has an active-listing worklist but stores only
an image count and has no production rows; it lacks immutable attempts, media
bytes and per-asset resume. Current `origin/main` also refuses these hosts in its
normal publisher path.

The archive does not import the collector's `package main`, call BrandBrain,
change the publisher refusal for other modes, or expose public API fields. Pure
extractors may move into a focused shared/internal package when behavior-preserving
tests cover the move.

## Private storage

The only live archive root is:

```text
/Volumes/gamma-systems-2/shorted-crawl/housing-property-archive/
├── ledger.sqlite
├── objects/sha256/<aa>/<bb>/<full-sha256>.<safe-ext>.zst
├── manifests/<run-id>.protojson.zst
└── runs/<run-id>.done
```

There is no fallback to `/tmp`, a repository, a public bucket or BrandBrain. The
root must resolve to that exact path without symlink escape. Directories are
`0700`; ledgers, manifests and objects are `0600`.

Use direct dependencies on `github.com/klauspost/compress` for zstd and
`mattn/go-sqlite3` for SQLite. SQLite enables foreign keys, WAL, `busy_timeout` and
one writer.

## Go-only internal protobuf records

Place the internal proto and its Go-only generation config under
`services/housing-archive/internal/proto/housingarchive/v1/`, outside the main Buf
module. It must not be emitted by the root `proto/buf.gen.yaml` into `web/`,
`sdks/`, OpenAPI or public schemas. A generation/drift test proves no archive
output appears in those trees.

Messages include:

- `ArchiveTarget`: stable internal target ID, source, listing ID/PK, address key,
  private requested/canonical URLs, active status, licence and identity warnings.
- `FetchObservation`: observation/run/target IDs, request correlation ID,
  requested/final URLs, start/finish times, HTTP status/outcome, body kind,
  content-encoding provenance, original decoded-entity SHA-256 and closed error
  class.
- `ListingSnapshot`: source/listing identity, parser version, detail-observation
  ID, recognized metadata, raw-body artifact hash and metadata-artifact hash.
  Optional numeric fields are presence-aware.
- `AskingPriceObservation`: snapshot ID, observation time, source vintage when
  supplied, display/range/kind and optional numeric/currency fields.
- `Artifact`: SHA-256, media type, original/compressed sizes, codec and relative
  object path.
- `MediaLink`: detail observation, media kind, ordinal, original URL,
  caption/variant/dimensions, artifact hash and download outcome.
- `PropertyRelation`: listing ↔ address key/profile identity only when actually
  known, with ambiguity and exact/building qualifiers. No property.com.au PID is
  inferred from an address in this test.
- `Exploration` and `RunManifest`: persistent two-target membership, caps,
  per-target smoke evidence, completion revision and counts by outcome.

The SQLite schema has matching `targets`, `explorations`,
`exploration_targets`, `runs`, `fetch_observations`, `listing_snapshots`,
`asking_price_observations`, `artifacts`, `media_links`, `property_relations` and
`target_media_state` tables. Raw-body and metadata artifact hashes link to the
same detail observation. Repeated bytes share an artifact without erasing any
observation or relationship.

Logs/metrics contain only internal IDs and counts, never addresses, URLs, source
text, media, wrapped driver URLs or credentials. Real captures never enter git;
committed tests use synthetic derivatives.

## Body capture and identity correctness

Hashes apply to **decoded HTTP entity bytes**. `body_kind` distinguishes
`http_entity`, `serialized_dom`, `metadata_only` and `unknown`; encoding records
the source content encoding and CDP `base64Encoded` flag. A serialized DOM can be
stored for diagnostics but is non-complete for the raw-detail smoke test.

For each detail page:

1. Correlate the main-frame navigation request, frame/target and final response.
2. Capture the final main-document response with `Network.getResponseBody`, decode
   base64 when flagged, and record whether a cached response supplied the bytes.
   Intermediate redirect bodies are not mistaken for the final document.
3. Empty, unavailable, ambiguous or timed-out body capture is non-complete.
4. Require exact source + listing-ID agreement among the seeded target, final
   canonical URL and selected embedded object. Redirects to another listing,
   related-property objects and ambiguous identities are non-complete.
5. Record `media_discovery=complete|uncertain`. Unknown extractor shapes prevent
   completion; zero discovered assets cannot pass merely because there was
   nothing to download.

Choose one target per source with non-empty metadata and photos, and ensure the
two-target set positively exercises at least one floorplan. Smoke verification
asserts those expected relationships rather than accepting zero discoveries.
Non-empty CDP body capture is independently proven for each source.

## Fail-closed browser and network controls

The live adapter uses only the dedicated warmed native macOS Chrome on the
configured loopback CDP endpoint.

- Require an independently acquired single-drainer lock; parent/child passthrough
  is not accepted. A busy listing drain produces a busy result and no requests.
- Require loopback plus exact dedicated-profile ownership. `lsof`, `ps`, listener
  or profile lookup failure refuses attachment; there is no fail-open path.
- Do not auto-rewarm/relaunch after a challenge. A block stops that source's live
  work and preserves retryable state.
- Detail response bodies are capped at 10 MiB, navigation at five redirects and
  120 seconds, and each one-target invocation at 60 minutes including media.
  A hard wall-clock watchdog is independent of context cancellation because
  Playwright driver calls can ignore context deadlines. Timeout is retryable and
  non-zero, never auto-rewarm. Cleanup closes only archive-owned pages and driver
  resources, then releases the independently acquired lock.
- Disable browser cache during detail navigation and intercept/block automatic
  image, media, document and video subresources. Only the bounded archiver's media
  downloader retrieves those assets. Scripts/styles needed for the native page
  remain allowed.
- All driver/HTTP errors are sanitized to closed classes before logging.

Media uses a Go HTTP transport with a predeclared exact-host allowlist (initially
only the verified REA/Domain media CDN hostnames needed by the selected targets).
Unknown hosts are refused; there is no page-derived host addition at runtime.
Every redirect is revalidated. DNS resolution/dial rejects loopback, private,
link-local and unspecified destinations at connection time to prevent rebinding.
No browser cookies or authorization headers are injected. A normal Referer may be
sent only when required by the documented media request; a refusal stops rather
than escalating to cookie reuse.

Required photo/floorplan downloads must return HTTP 200 and pass both declared-MIME
and detected-magic validation against the accepted set: JPEG, PNG, WebP, GIF and
PDF. HTML/challenge/error bodies, malformed content, mismatched MIME/magic and any
decompression/read uncertainty are non-complete and return non-zero. An allowed
CDN hostname alone never establishes that content is an image or floorplan.

Per-file cap is 25 MiB and per-target cap is 100 discovered entries. Video and
virtual-tour metadata is retained, but their bytes are policy-skipped.

## Durable CAS, commit and resume order

1. Stream to a same-filesystem temporary file while computing original SHA-256 and
   reserving/checking the remaining exploration allowance before each write.
2. fsync the temporary file, verify decoded size/hash, write/fsync the zstd
   temporary object, and validate any already-existing destination rather than
   overwriting it.
3. Atomically rename the object, then fsync its parent directory and every newly
   created parent directory. A crash-safe object is not reported to SQLite before
   this point.
4. Only after CAS is durable, commit artifact + observation + snapshot/price/link
   state in one SQLite transaction with the current fencing token.

A crash between rename and the SQLite commit leaves a safe unreferenced object.
`verify` classifies it as an orphan; cleanup runs under the same lease/fencing
exclusion as live writers and rechecks that no active attempt owns the object
immediately before unlinking it. A crash before CAS rename leaves only a
classified temporary file. Existing destinations with mismatched content are
fatal corruption.

`verify` runs SQLite integrity and foreign-key checks plus streaming decompress,
hash, original/compressed size and path checks. Manifest and `.done` files use
the same temporary-file fsync → atomic rename → parent-directory fsync protocol.
`.done` carries the run-manifest SHA-256 and completion revision, so a stale or
mismatched marker is detected.

## Fencing and interrupted work

Each live process persists a random owner ID, monotonically increasing fencing
token, PID and OS process-start identity. Long fetches/writes heartbeat their
lease, and every state transition/commit checks the fencing token. Recovery uses
process-start identity, not PID alone, to handle PID reuse and reboot. An old
suspended owner cannot commit after a newer owner fences it. Interrupted attempts
remain immutable; temporary files and expired leases are recovered without marking
them complete.

## Exploration cap and CLI

The two targets and their source/listing identities are durable members of one
`exploration`. `seed` imports that local selection without network access;
`run --live --exploration-id E --target-id T` processes exactly one member;
`resume` uses the same explicit exploration/target syntax. Each successful target
writes persistent smoke-pass evidence. There is no automatic remaining-38 run or
scheduler in this scope.

The cumulative cap is **500 MiB original decoded bytes across the exploration**,
including detail bodies, metadata artifacts and media. Deduplicated reuse does not
consume the allowance twice, but each distinct artifact does. Reserve/check the
remaining allowance before streaming; an over-cap attempt removes only its
 temporary file, leaves prior work intact and exits non-zero.

Commands:

- `seed`: local selection + ledger write, no network;
- `run`/`resume`: require the explicit live/exploration/target flags above;
- `verify`: offline ledger/CAS verification in `partial`, `pre-final` or `final`
  mode. Missing `.done` is valid for partial/pre-final work, fails only when final
  completion is asserted or an already-finalized run is checked, and post-takedown
  verification uses partial mode. Finalization is ordered: atomically write the
  manifest → pre-final ledger/CAS verification → atomically publish the bound
  `.done` → final verification;
- `delete`: dry-run by default, exact source + listing-ID takedown;
- `status`: counts/bytes/outcomes only, no private fields.

## Outcome, completion and exit matrix

| Outcome | Target complete? | Process result |
|---|---:|---:|
| Metadata + required media archived | yes | 0 when every requested target is complete |
| Verified asset not-found with exact target identity | terminal asset outcome | may complete; 0 if all else complete |
| Video/virtual-tour policy skip | terminal asset outcome | may complete; 0 if all else complete |
| Detail not-found/delisted before metadata capture | delisted target, not a smoke pass | 0 as classified, but select a replacement explicitly for smoke evidence |
| Identity mismatch/ambiguous extraction | no | non-zero |
| Unknown media shape/zero-evidence smoke target | no | non-zero |
| Blocked, timeout, uncertain body or unavailable host | no, retryable | non-zero |
| Media HTTP/MIME/magic/malformed/read mismatch | no | non-zero |
| Oversize, cap reached, CAS/SQLite/write/verification failure | no | non-zero |
| Verification failure or stale/mismatched final `.done` | no | non-zero |
| Missing `.done` during partial/pre-final/post-takedown verification | n/a | valid for that mode |
| Missing `.done` when asserting final completion | no | non-zero |

A delisted target is never silently counted as a successful metadata/media smoke
target. Replacement requires an explicit new target member; no automatic crawl
selection occurs.

## Takedown

`delete` removes the target, observations, snapshots, prices, media/state,
property relations, exploration membership and affected completion markers. It
uses a crash-safe order: fencing/lease exclusion → SQLite deletion transaction →
recompute unreferenced artifacts → unlink only those objects → verify ledger and
markers. Shared artifacts survive while referenced.

SQLite uses `secure_delete` and WAL checkpoint/truncation (or ledger rebuild) to
remove stale pages. After the dedicated browser is safely stopped under the lock,
its crawl-related cache/history entries are purged using the existing dedicated
-profile-only lifecycle controls; personal browser state is never touched. APFS
physical-erasure guarantees are not claimed.

## Tests

### Offline

- REA/Domain synthetic metadata, prices, photos, floorplans, ordering, captions,
  variants, documents, video/virtual-tour and unknown shapes.
- Exact seed/final/embedded listing identity; mismatch and ambiguity fail.
- Presence-aware numeric fields, source vintage and observation timestamps.
- Body kind/encoding/base64/cache/request-correlation cases; serialized DOM and
  failed/empty body capture remain non-complete.
- CAS dedup, zstd/hash/size/path verification, existing-destination validation,
  orphan/temp recovery, directory fsync and manifest-bound `.done` markers.
- Lease fencing across live owner, dead owner, reboot, suspension and PID reuse.
- Exact CDN hosts, unsafe redirect/DNS/private destinations, cookie refusal,
  automatic-subresource blocking, and HTTP/MIME/magic agreement for every accepted
  photo/floorplan format, including HTML/challenge/malformed/mismatch rejection.
- Detail-body/redirect/navigation/whole-invocation bounds and an independent hard
  watchdog that releases the lock without auto-rewarm or foreign-page cleanup.
- Cumulative cap across detail/metadata/media and repeated runs; dedup accounting
  and over-cap temp cleanup.
- Outcome/exit matrix, delisted replacement and non-vacuous smoke evidence.
- Takedown including shared artifacts, pilot/run references, stale markers,
  secure-delete/WAL handling and dedicated-only browser cleanup.
- Root permissions/path pinning; no network or writes without explicit flags.
- Proto generation/drift and no output under `web/`, `sdks/` or public schemas.
- Existing collector tests for any shared extraction refactor and the repository
  provenance gate with no real portal content.

### Live smoke gates

1. Seed two explicit targets; verify membership and zero network requests.
2. Verify synthetic crash/resume/CAS behavior on the actual volume.
3. With the listing drain not holding the lock, run the REA target alone; repeat
   for Domain only after REA passes. Either source can run first if the other is
   blocked, but a block stops that source.
4. Independently verify non-empty decoded body capture, exact identity, expected
   photos/floorplan, object hashes, relationships, private modes and sanitized
   logs. No private examples are printed.
5. When both targets meet the completion rule, atomically write the manifest,
   run pre-final `verify`, publish the manifest-bound `.done`, then run final
   `verify`. Report object counts, original/compressed bytes, outcome counts and
   remaining free space without private content.

## Expansion

This exploration has no scheduler, Cloud Run job, public RPC or BrandBrain
integration. It runs only after queue-health recovery is stable. Expansion beyond
two targets/500 MiB requires new owner/source-policy review using measured storage,
retention/deletion, block rates and parser accuracy. Public or cross-service
serving of archived content is out of scope.
