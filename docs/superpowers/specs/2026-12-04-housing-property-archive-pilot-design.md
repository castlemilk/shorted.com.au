# Private housing property archive pilot

## Goal and owner direction

Build a standalone, local-only archiver for a bounded pilot of **40 active
listings: 20 REA and 20 Domain**. Archive the listing detail response, recognized
metadata and asking-pricing observations, plus original image/floorplan bytes and
their source relationships. Store original bytes under content hashes with zstd
compression on `gamma-systems-2`.

The owner has directed this local private pilot. That is operational direction,
not a legal determination. Existing source/licence restrictions still apply:
portal blocks are stop signals, not problems to bypass. This change does not
re-enable retired public listing producers or authorize public redistribution.

The current listing drain remains separate. The archiver never runs concurrently
with it and never uses a personal browser profile.

## Existing state and why a separate runner

`house-price-collector -mode details` has an active-listing worklist and a latest
-row `property_listing_details` upsert, but it stores only an image count and has
no production rows. It lacks media URLs/bytes, immutable attempts, per-asset
resume and an artifact ledger. Current `origin/main` also refuses the target
publisher hosts in its active fetch path; the warm dedicated-Chrome CDP path is
legacy and not selected by that code.

Do not force the archive into that overwrite-only cursor. Create
`services/housing-archive`, a standalone local command in the existing Go module.
It reuses pure extraction helpers where practical, but does not import the
collector's `package main`, call BrandBrain, or expose public API fields.

## Private archive layout

The only permitted live root is:

```text
/Volumes/gamma-systems-2/shorted-crawl/housing-property-archive/
├── ledger.sqlite
├── objects/sha256/<aa>/<bb>/<full-sha256>.<safe-ext>.zst
├── manifests/<run-id>.protojson.zst
└── runs/<run-id>.done
```

There is no fallback to `/tmp`, a repository directory, a public bucket or a
BrandBrain upload. The root must resolve to that exact path without a symlink
escape. Directories are `0700`; ledger, manifests and objects are `0600`.

Use `github.com/klauspost/compress` for zstd and `mattn/go-sqlite3` for the local
ledger, making both direct dependencies. SQLite runs with foreign keys, WAL,
`busy_timeout` and a single writer. Every object write is temporary-file →
fsync → hash/size verification → atomic rename. Verify by decompressing and
hashing the original bytes.

## Protobuf record model

Add an internal, non-public `proto/shortedapi/housingarchive/v1/archive.proto`.
It defines records rather than a network service:

- `ArchiveTarget`: internal target ID, source, listing ID/PK, address key,
  requested/canonical URL, active status, licence and identity warnings.
- `FetchObservation`: observation/run/target IDs, requested/final URLs,
  started/finished times, HTTP status/outcome, original SHA-256, extractor
  version and a closed retryable/permanent error class.
- `Artifact`: SHA-256, media type, original/compressed sizes, codec and relative
  object path.
- `MediaLink`: detail observation, media kind, ordinal, original URL,
  caption/alt text, variant/dimensions, artifact hash and download outcome.
- `PropertyRelation`: listing ↔ address key/profile identity when known,
  including ambiguity and exact/building qualifiers. Property.com.au ingestion
  is outside this pilot; do not invent a PID relationship from an address alone.
- `RunManifest`: run ID, pilot caps, selected-target IDs, counts by outcome and
  completion evidence.

Raw listing addresses, source URLs and media are private. They never enter logs,
metrics, commit fixtures or queue summaries. Logs use internal target IDs and
counts only.

## Ledger and resume model

SQLite tables:

- `targets`: stable internal target ID, source/listing identity, private URLs,
  active status, current phase, attempt count, lease owner/expiry, next retry and
  terminal state.
- `runs`: run ID, start/end, phase counts, byte cap and completion marker state.
- `fetch_observations`: immutable page/asset attempt history with timestamps,
  status/outcome, hashes and extractor version.
- `artifacts`: original hash, media type, byte sizes and object path; one row per
  distinct original-byte hash.
- `media_links`: listing observation → discovered media, ordinal/class/source
  metadata, download state and artifact hash.
- `target_media_state`: per-target discovery/download completion and terminal
  failure classification.

Repeated bytes share an artifact but never erase a distinct observation or
listing relationship. A process crash leaves recoverable lease/attempt state.
An expired lease can be reclaimed only after its process is gone. Temporary
object files are never treated as committed artifacts.

## Extraction

Extend pure detail extraction to retain:

- actual media entries, ordering, captions/alt text, variants and dimensions;
- media kind `photo`, `floorplan`, `document`, `video`, `virtual_tour` or `other`,
  preserving the portal's own type/label as private source metadata;
- asking-price display/range/kind and observation time using the existing price
  extraction helper where its object shape matches;
- the current description, property/land/building attributes, features,
  inspection/auction/listing dates and source agency fields.

Retain raw detail-response bytes as an artifact. Recognized metadata is stored as
versioned protobuf/ProtoJSON, not only a lossy latest database row. Video and
virtual-tour metadata is retained, but video bytes are not downloaded in this
pilot.

Use synthetic fixtures in git. Real captured HTML/media stays only in the private
archive. A private validation report contains counts/classification accuracy,
never source text, addresses, URLs or images.

## Fetch and browser isolation

Implement a local fetch adapter for the existing dedicated, warmed native macOS
Chrome on the collector's configured loopback CDP endpoint. Do not use the
current isolated/headless restricted publisher and do not weaken its host
refusals for other modes.

- Reuse the warm default browser context and its existing clearance.
- Never launch or attach to personal Chrome. Keep the dedicated profile,
  loopback ownership and port-conflict checks.
- Acquire the existing housing single-drainer lock before any browser or media
  network request. If the listing drain owns it, wait politely or exit with a
  clear busy result; never run concurrently on the residential IP.
- Return a rich fetch result: requested/final URL, HTTP status, selected safe
  response metadata, started/finished times and original response bytes.
- Page DOM serialization is not assumed to be original response bytes. Capture
  the main document response through CDP where available; if unavailable, store
  the serialized DOM explicitly labelled as such rather than misrepresenting it.
- Use bounded navigation, response/body size, media size, redirect and total-run
  deadlines. Preserve cookies only in the dedicated browser profile, never in
  the archive or logs.

Media downloads enforce an allowed HTTPS host set derived from the archived
page's recognized media references, reject userinfo and non-HTTPS URLs, bound
redirects, verify declared MIME plus file magic, and retain the original bytes.
Per-file cap is 25 MiB; per-target cap is 100 discovered media entries. Video is
metadata-only.

## Pilot limits and completion

- 40 active targets: 20 REA + 20 Domain, selected deterministically with a mix of
  never-fetched listings rather than one suburb or agency.
- One explicitly selected target per source must pass smoke verification before
  the remaining pilot targets run.
- 25 MiB per file, 100 media entries per target, and **5 GiB total original bytes
  written during the pilot**. Reaching a cap stops new work non-zero and leaves
  existing work resumable; it is not a healthy completed pilot.
- A target completes only when its detail response/metadata is archived and every
  discovered required asset is archived or has a terminal classified outcome
  (for example verified not-found or policy-skipped video). Blocked, timeout,
  oversized, unknown-host and uncertain writes remain non-complete.
- The run's `.done` marker is written only after ledger/CAS verification and all
  40 targets meet that completion rule.

## Commands and failure behavior

`housing-archive` supports:

- `seed`: read-only Shorted DB selection and local ledger write; no network;
- `run`: private live archive, requiring an explicit `--live` flag;
- `verify`: offline ledger/object/hash/completion verification;
- `delete`: takedown by source + listing ID, deleting relationships/observations
  and only artifacts left unreferenced, with a dry-run default;
- `status`: local counts/bytes/outcomes without private field output.

Without `--live`, `run` performs no network and no archive writes. The existing
crawler's `CRAWL_DRY_RUN` semantics are not reused for this command.

A seed, page fetch, asset fetch or verification failure exits non-zero. No
operator wrapper can interpret a partial/blocked run as healthy.

## Tests

### Offline unit/integration

- Media extraction: REA/Domain synthetic photos, floorplans, ordering, captions,
  variants, documents, video/virtual-tour links and unknown shapes.
- Pricing/metadata: range/kind, source vintage, missing fields and no cross-target
  field leakage.
- CAS: identical bytes deduplicate, distinct observations remain, zstd round-trip
  and SHA-256 verify, unsafe paths/symlinks are refused.
- Crash/resume: interrupted page/asset/lease states resume without duplicate
  artifacts or false completion.
- Media policy: HTTPS/host/userinfo/redirect/MIME/magic/size caps and video skip.
- Completion: every terminal classification, blocked/timeout/oversize/cap and
  missing-asset cases prevent `.done`.
- Delete: dry-run, exact listing takedown, shared-artifact reference retention
  and irreversible deletion only with explicit confirmation.
- Root permissions/path pinning and no network/no writes without `--live`.

Run the new package's tests, the existing house-price-collector tests for any
shared extraction refactor, protobuf generation/drift checks and git provenance
checks. No real portal fixture may enter git.

### Live pilot gates

1. Seed only; verify 40 private targets and zero network requests.
2. Verify offline storage/resume using synthetic data on the actual volume.
3. With the listing drain not holding the lock, run one named target per source.
4. Independently verify object hashes, media relationships and private file modes;
   check logs/queue telemetry contain no addresses, URLs or media content.
5. Only then run the remaining 38 targets under the 5 GiB cap.
6. `verify` must pass before `.done` exists. Report actual object count,
   original/compressed bytes, per-source outcomes, blocked/retryable counts and
   remaining free space. Do not print private examples.

## Rollout and expansion

The pilot is manually invoked on the rig only after the queue-health recovery is
stable. It has no scheduler, Cloud Run job, public RPC or BrandBrain integration.
Expansion beyond 40 targets/5 GiB requires a new owner decision covering measured
storage, retention/deletion, source posture and portal block rates. Public or
cross-service serving of archived media/source content is explicitly out of
scope.
