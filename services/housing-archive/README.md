# Housing property archive

A standalone, private, one-target-at-a-time archiver for the approved two-target exploratory smoke test. It is not a collector mode, public API, deployment, BrandBrain integration, target-discovery system, or scheduler.

Live acquisition is a separate explicit operation. Offline commands never construct a browser, CDP, DNS, or HTTP adapter.

## Private prerequisites

The only archive root is:

```text
/Volumes/gamma-systems-2/shorted-crawl/housing-property-archive
```

There is no root flag, environment override, repository fallback, temporary-directory fallback, bucket, or BrandBrain storage path. The root and its directories must be owned by the operator with mode `0700`; the ledger, objects, manifests, and completion markers use `0600`. Symlink escapes and unsafe ledger sidecars are refused.

Seed a local selection containing exactly one active REA member and one active Domain member. The selection fixes their internal IDs, source/listing identities, private requested/canonical URLs, expected photo/floorplan evidence, and media requirements. Identical reseeding is idempotent; changed membership is refused. A replacement after delisting requires a newly authorized selection and exploration ID. Nothing selects a replacement automatically.

The selection's `allowed_media_hosts` is the complete, predeclared exact-host CDN allowlist. Each target's `media_hosts` must be a subset. Initially this list contains only the verified REA/Domain media CDN hostnames required by the selected targets. A page cannot add a host at runtime, redirects cannot escape the list, and an allowed hostname does not make HTML or malformed bytes valid media. DNS and dial checks reject non-public destinations on every request.

Live mode also requires an already-running, already-warmed native macOS Chrome with its exact dedicated profile and an explicit loopback HTTP CDP endpoint:

- `CRAWL_CDP_URL` defaults to `http://127.0.0.1:9222`.
- `HOUSING_CRAWL_CHROME_PROFILE` defaults to `$HOME/.shorted-housing-crawl-chrome`.
- `HOUSING_CRAWL_LOCKDIR` optionally selects the existing collector-compatible mkdir lock location.

The archive independently acquires the drainer lock before any endpoint, CDP, DNS, or HTTP request. Endpoint inspection, `lsof`, `ps`, and profile ownership must all succeed and agree. Non-loopback endpoints, personal profiles, foreign or ambiguous processes, missing warm contexts, and unknown inspections fail closed.

The command never launches, relaunches, auto-warms, reconnects after a challenge, kills Chrome, or reuses the collector's recovery behavior. Prepare or repair the dedicated browser separately under the approved operator process. `CRAWL_AUTO_WARM` is not an archive control.

## Commands

Build from the `services` module with `GOWORK=off`, then invoke the resulting binary as `housing-archive`:

```text
housing-archive seed --selection <private-selection.json>

housing-archive run --live --exploration-id <E> --target-id <T>
housing-archive resume --live --exploration-id <E> --target-id <T>

housing-archive verify --exploration-id <E> --mode partial
housing-archive verify --exploration-id <E> --mode pre-final
housing-archive verify --exploration-id <E> --run-id <R> --mode final
housing-archive verify --exploration-id <E> --run-id <R> --mode final --finalize

housing-archive status --exploration-id <E>

housing-archive delete --source <rea|domain> --listing-id <ID>
housing-archive delete --source <rea|domain> --listing-id <ID> --apply
```

`run` and `resume` accept exactly one persisted exploration member. All three live flags are mandatory. Repeated live/exploration/target flags, positional targets, extra targets, root/fixture/auto-warm overrides, worklist/remaining-target options, job counts, and scheduler flags are invalid. There is no remaining-target or 38-job path. Running the other member always requires another explicit command.

`seed` performs only local selection parsing and ledger writes. `verify`, `status`, and dry-run `delete` are offline. Ordinary `verify` is read-only; only the explicit final `--finalize` form publishes completion files and finalized ledger state. Delete is a dry run unless `--apply` is present. Status and dry-run output are counts, bytes, and closed outcome classes only.

## Bounds, stop signals, and cleanup

- Detail body: 10 MiB.
- Navigation: at most five redirects and 120 seconds.
- Media: 25 MiB per file and 100 discovered entries per target.
- Exploration allowance: 500 MiB of distinct original decoded bytes.
- Whole one-target invocation: 60 minutes, including detail capture, media, and owned-resource cleanup.

Browser cache is disabled for detail capture. Only the final correlated main-frame decoded HTTP entity can complete raw-detail evidence. Serialized DOM, metadata-only, empty, ambiguous, unavailable, or timed-out bodies cannot complete it. Automatic image/media/video and non-main-frame document subresources are blocked; only the bounded HTTP media archiver downloads assets.

A block, timeout, uncertain body, host/DNS refusal, media validation failure, cap failure, fencing failure, or verification failure is a stop signal for that source's invocation. There is no automatic retry, re-warm, reconnect, or fallback. Review the closed outcome, correct the prerequisite when appropriate, and make a separate explicit `resume` invocation.

Cleanup closes only archive-owned pages and the local Playwright driver, then releases the independently acquired lock. It does not close the warmed Chrome browser or foreign pages/processes. Lease heartbeats and fencing checks protect every durable state transition.

## Closed logs and exits

Diagnostics never contain addresses, requested/final/media URLs, source text, media bytes, response bodies, driver WebSocket URLs, process arguments, profile contents, cookies, authorization headers, or credentials. Internal IDs and counts may be used by internal status surfaces; the command's error output is one closed class.

Closed operational classes are:

```text
invalid_invocation
operation_failed
archive_lock_busy
archive_lock_unknown
cdp_guard_refused
blocked
timeout
body_empty
body_unavailable
body_ambiguous
body_too_large
too_many_redirects
identity_mismatch
identity_ambiguous
media_discovery_uncertain
host_refused
dns_refused
http_status
mime_mismatch
malformed_media
oversize
cap_exceeded
fenced
cas_corrupt
sqlite_failure
verification_failed
```

Exit `2` means invalid invocation. Exit `1` means the requested operation did not complete; its class is sanitized. Exit `0` is limited to successful offline operations, a target with passing smoke evidence, or an exactly classified delisted target.

## Outcome and completion matrix

| Outcome | Target complete? | Process result |
|---|---:|---:|
| Metadata and required media archived | yes | `0` when the requested target is complete |
| Verified asset not-found with exact target identity | terminal asset outcome | may complete; `0` if all else is complete |
| Video/virtual-tour policy skip | terminal asset outcome | may complete; `0` if all else is complete |
| Detail not-found/delisted before metadata capture | delisted, not a smoke pass | `0` as classified; explicitly seed a replacement for smoke evidence |
| Identity mismatch or ambiguous extraction | no | non-zero |
| Unknown media shape or zero-evidence smoke target | no | non-zero |
| Blocked, timeout, uncertain body, or unavailable host | no, retryable | non-zero |
| Media HTTP/MIME/magic/malformed/read mismatch | no | non-zero |
| Oversize, cap reached, CAS/SQLite/write/verification failure | no | non-zero |
| Verification failure or stale/mismatched final `.done` | no | non-zero |
| Missing `.done` during partial, pre-final, or post-takedown verification | n/a | valid for that mode |
| Missing `.done` when asserting final completion | no | non-zero |

Final completion is bound to the second successful target run `R`, not the first run, latest timestamp, or a new finalization-only run. The manifest and `run_finalizations` record exactly the persisted `smoke_sequence=1` and `smoke_sequence=2` run IDs in acquisition order; both must be distinct successful runs for different members of the same exploration. Only finalization applies the pair-wide requirement for at least one satisfied floorplan. `--finalize` is valid only with `--mode final` and both exploration and run IDs.

Finalization holds writer exclusion and fencing throughout. It writes `manifests/<second-run-id>.protojson.zst` atomically, passes pre-final ledger/CAS verification, persists the finalized completion revision and ordered `run_finalizations` row, publishes `runs/<second-run-id>.done` atomically with only the second run ID, compressed-manifest SHA-256 and revision, then passes final verification. Persisting finalized state before the done marker means an interruption that leaves it missing is detected by partial, pre-final and final verification. Pre-final failure publishes no new done marker; post-done failure remains non-zero. Post-takedown verification uses partial mode. No APFS physical-erasure guarantee is claimed.
