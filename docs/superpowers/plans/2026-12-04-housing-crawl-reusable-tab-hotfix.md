# Housing Crawl Reusable Tab Hotfix Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop the working BrandBrain CDP crawler from opening/restoring a native Chrome window for every fetch by reusing and minimizing one dedicated work page, then shipping that collector as a pinned signed-app hotfix.

**Architecture:** Hotfix the exact working Shorted revision `4b125dba9483bde3ac1e341a53afabc1f028fbdf`. Extract page-level navigation from the legacy create/close helper, cache a CDP work page only after a guarded operation completes, quarantine timed-out pages across reconnects, and minimize only managed loopback dedicated Chrome. Pin BrandBrain's housing collector build to the reviewed hotfix SHA so future app builds do not silently move to the incompatible current Shorted main.

**Tech Stack:** Go, playwright-go, CDP `Browser.*` window commands, BrandBrain shell/Python release tests, signed macOS app release.

**Spec:** `docs/superpowers/specs/2026-12-04-housing-crawl-reusable-tab-design.md`, including its hotfix-base/release-pinning section.

---

## Chunk 1: CDP reusable work page

### Task 1: Extract page-level navigation and acquire a managed work page

**Files (Shorted worktree `.worktrees/housing-crawl-reusable-tab`):**
- Modify: `services/house-price-collector/crawl_playwright.go`
- Modify: `services/house-price-collector/crawl_cdp.go`
- Test: `services/house-price-collector/crawl_cdp_resilience_test.go`
- Test: `services/house-price-collector/crawl_playwright_test.go`

- [ ] **Step 1: Write failing helper and acquisition tests**

Add focused tests for:

1. `fetchInPage` performs the existing DOMContentLoaded goto, bounded network-idle settle and Content/URL result without creating or closing a page.
2. `fetchInContext` retains its current `NewPage` + deferred close behavior for the self-launched path.
3. A CDP context with an existing open warm page reuses it; no `NewPage` call occurs.
4. A context with no open page creates exactly one, then reuses it.
5. An already-closed cached page is replaced without a nil dereference.
6. Managed loopback CDP with auto-warm and no on-screen override requests `Target.getTargetInfo`, `Browser.getWindowForTarget`, then `Browser.setWindowBounds(windowState="minimized")` on acquisition, then detaches once.
7. Table-test success and target-info/get-window/set-bounds failures: every failure after successful session creation attempts exactly one detach, logs/tolerates the error and preserves a successful fetch. Detach failure is also tolerated.
8. Remote CDP, `CRAWL_AUTO_WARM=false`, and `HOUSING_CRAWL_CHROME_ONSCREEN=true` create no CDP session or window commands.

Use small local interfaces around the page/context/CDP operations rather than implementing all of playwright's generated interfaces in every test. Production adapters accept the real playwright interfaces.

- [ ] **Step 2: Run the tests and capture RED**

From `services/`:

```bash
GOWORK=off go test ./house-price-collector -run 'FetchInPage|WorkPage|Minimi|ClosedPage' -count=1
```

Expected: FAIL because the page helper and work-page acquisition do not exist.

- [ ] **Step 3: Implement the page helper and managed minimizer**

Extract the body after `NewPage` from `fetchInContext` into:

```go
func fetchInPage(ctx context.Context, page playwright.Page, cfg crawlConfig, url string) ([]byte, string, error)
```

Keep the existing context wrapper and its deferred close. CDP calls the page helper with no per-fetch close.

Add to `cdpFetcher`:

```go
workPage           playwright.Page
avoidExistingPages bool // sticky after any abandoned watchdog operation
needsReconnect     bool
```

Lazy acquisition runs inside the fetch/screenshot watchdog worker. Prefer an existing `!page.IsClosed()` page only when `avoidExistingPages` is false; otherwise call `NewPage`. The worker returns its page in the buffered result. Only the mutex-held caller adopts it after a non-timeout result, preventing an abandoned worker from mutating the cache.

Capture context, cached page and quarantine flag in local snapshots before launching a watchdog worker. Abandoned workers never read or mutate fetcher fields. Acquisition order is: (1) reuse an open cached `workPage` even when context-page quarantine is sticky; (2) if there is no usable cached page, select an existing context page only when not quarantined; (3) otherwise create one page. Quarantine therefore does not disable later reuse of a healthy replacement.

Gate `minimizeCDPWorkPage` on managed auto-warm + loopback CDP + no on-screen override. Use `ctx.NewCDPSession(page)`, `Target.getTargetInfo`, `Browser.getWindowForTarget`, `Browser.setWindowBounds`, and one `Detach` deferred immediately after successful session creation. Log/tolerate command and detach errors without failing the crawl.

- [ ] **Step 4: Run tests and commit**

```bash
GOWORK=off go test ./house-price-collector -run 'FetchInPage|WorkPage|Minimi|ClosedPage' -count=1
GOWORK=off go test ./house-price-collector -count=1
git add services/house-price-collector/crawl_playwright.go services/house-price-collector/crawl_cdp.go services/house-price-collector/crawl_cdp_resilience_test.go services/house-price-collector/crawl_playwright_test.go
git commit -m "fix(housing): reuse a minimized CDP work tab"
```

Expected: focused and full package PASS.

### Task 2: Preserve fetch/screenshot watchdog and reconnect safety

**Files:**
- Modify: `services/house-price-collector/crawl_cdp.go`
- Test: `services/house-price-collector/crawl_cdp_resilience_test.go`

- [ ] **Step 1: Write failing watchdog/reconnect tests**

Prove:

- A fetch timeout invalidates its page, sets sticky `avoidExistingPages`, rebuilds once, and retries on a different page.
- A screenshot timeout does not reconnect by itself, but marks the connection for rebuild before the next operation and never reuses the stalled page.
- A failed reconnect leaves `workPage=nil`; a successful guarded retry adopts the replacement only after acquisition completes and clears `needsReconnect`, so later operations do not reconnect again.
- A channel-controlled test releases the abandoned first operation only after the retry adopts its replacement, proving late completion cannot overwrite `workPage`. The fresh replacement is reused by a subsequent operation while context-page quarantine remains sticky across reconnects.
- Distinct fetch and screenshot tests with an already-closed cached page prove no nil dereference and exactly one replacement. Replace the current `stalledScreenshotContext.NewPage` blocker with a healthy acquired page whose `Screenshot` blocks.
- Successful fetch/screenshot completion never calls `Page.Close`. `cdpFetcher.Close` stops only the local driver and closes neither the warm context nor its work page.
- Fakes block in `Goto`, `Content` or `Screenshot`, not `NewPage`, so the tests exercise the reused-page operation.
- Existing `TestCDPFetch_NilContextDoesNotPanic`, watchdog, connection-loss and lifecycle behavior remain green.
- Trace screenshots preserve their additional `Goto`, reuse a healthy work page and do not call `NewPage` or deferred `Close` in that case.

- [ ] **Step 2: Run the focused tests and capture RED**

```bash
GOWORK=off go test ./house-price-collector -run 'CDP.*(Watchdog|Reconnect|Stalled|Screenshot)|WorkPage' -count=1
```

Expected: FAIL on missing invalidation/reconnect behavior.

- [ ] **Step 3: Implement invalidation and the reconnect factory seam**

On any fetch/screenshot watchdog, clear `workPage`, set `avoidExistingPages=true`, and require reconnect before reuse. Keep the existing single fetch reconnect/retry. Screenshot still returns the timeout directly, but the next operation rebuilds first.

Add an injectable connection factory used by `reconnectLocked` (or a pure adoption helper) so successful and failed reconnect tests need no real browser. Clear page state before factory attachment and clear `needsReconnect` only after successful reattachment. `newCDPFetcher` remains limited to driver/context attachment; no unbounded page/CDP calls are added there. `Close` continues to stop only the local driver and never closes the host's warm page/context.

- [ ] **Step 4: Run full tests and commit**

```bash
GOWORK=off go test ./house-price-collector -count=1
GOWORK=off go test -race ./house-price-collector -run 'CDP|WorkPage' -count=1
git add services/house-price-collector/crawl_cdp.go services/house-price-collector/crawl_cdp_resilience_test.go
git commit -m "fix(housing): quarantine stalled crawl work tabs"
```

Expected: PASS with no race detected.

## Chunk 2: Pin and verify the app hotfix

### Task 3: Make BrandBrain's housing collector pin durable

**Files (BrandBrain isolated worktree):**
- Modify: `scripts/bundle-housing-collector.sh`
- Modify: `scripts/tests/test_bundle_housing_collector.py`
- Create: `deploy/housing-collector-ref`

- [ ] **Step 1: Write failing pin tests**

Extend the existing fake-repo tests to prove:

1. With no `SHORTED_REF`, the script reads the full 40-hex commit from `deploy/housing-collector-ref` instead of defaulting to origin/main.
2. An explicit `SHORTED_REF` still overrides the pin with the existing warning.
3. Missing, malformed, short or non-commit pin content fails closed before any build.
4. The emitted `housing-crawl-collector.version` and `go version -m` agree with the selected hotfix commit.

Run from BrandBrain root:

```bash
python3 scripts/tests/test_bundle_housing_collector.py -v
```

Expected: FAIL because the durable pin is not read.

- [ ] **Step 2: Implement the pin**

Resolve the pin from the bundle script's own repository root using `BASH_SOURCE[0]` (`<root>/deploy/housing-collector-ref`), never from CWD or `SHORTED_REPO`. Read a single full SHA only when `SHORTED_REF` is unset, validate `^[0-9a-f]{40}$`, and resolve it through the existing exact-commit path. Explicit `SHORTED_REF` retains its override/warning behavior. Keep all existing remote-main freshness and clean-provenance checks.

Adapt the existing fake-repository harness to copy the helper under a temporary BrandBrain-like root with its own `deploy/housing-collector-ref`, so the real checkout's pin is never read. Existing tests receive a valid pin present in the fake Shorted repository; dedicated tests cover override, malformed and non-commit pins. Adjust default-ref/warning assertions deliberately rather than letting existing tests fail incidentally.

Run `python3 scripts/tests/test_bundle_housing_collector.py -v` after implementation and require PASS before commit.

Commit after the hotfix SHA exists and is available on Shorted origin:

```bash
git add scripts/bundle-housing-collector.sh scripts/tests/test_bundle_housing_collector.py deploy/housing-collector-ref
git commit -m "fix(agent): pin CDP-compatible housing collector"
```

### Task 4: Build and rehearse the signed BrandBrain app

**Files:** build artifacts only; no real portal content may enter either repository.

- [ ] **Step 1: Build the app with the reviewed full hotfix SHA**

Use BrandBrain's documented signed/notarized DMG build path with `SHORTED_REF=<full hotfix SHA>`. The durable pin file must name the same SHA. Before building, verify `git -C "$SHORTED_REPO" rev-parse "$SHA^{commit}"` resolves the full commit in the object store; being available on origin alone is insufficient for the current exact-SHA resolver. Do not use current Shorted main.

- [ ] **Step 2: Verify the artifact before installation**

- Mount the exact built DMG read-only and verify the packaged app's `housing-crawl-collector.version` equals the hotfix SHA.
- Run `go version -m` on the collector **inside that packaged app/DMG/ZIP**, reporting the same SHA and `vcs.modified=false`; do not verify only a loose staging binary.
- App signature/notarization and existing release acceptance checks pass on that exact package.
- No portal HTML, screenshots, URLs, addresses or listing payloads are present in build/test artifacts under git.

- [ ] **Step 3: Install the exact notarized DMG locally between drain cycles**

Use a documented local installation of the exact notarized DMG, not `upgrade_agent`: the managed stable feed could install an older public release. Wait for an idle rig, mount the DMG read-only, install that exact app, unmount it, restart the app, and confirm the control API and current drain enablement return healthy. Do not publish the appcast or call this a managed stable upgrade.

- [ ] **Step 4: Verify live behavior**

Run one bounded real drain. Require:

- driver `ok`, Chrome `warm`, ingest probe `ok`;
- a real queue job succeeds and a fresh accepted receipt/event is visible;
- the collector reuses one work target across multiple navigations;
- the target's `Browser.getWindowForTarget` reports `windowState="minimized"` across those navigations;
- no personal Chrome process/profile is attached, signalled or controlled;
- no auto-rewarm or reconnect regression occurs.

Record the app version, collector SHA, run/job counts and window-state evidence. If the hotfix cannot complete a real job, stop the crawl and use the documented previous-notarized-DMG local recovery path, or fix forward. This local-only rollout does not publish a new stable feed, so Sparkle cannot immediately re-upgrade over the recovered app. Do not claim success from a warm check alone.
