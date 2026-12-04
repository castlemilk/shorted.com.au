# Housing crawl reusable work tab

## Problem

The CDP housing crawler opens and closes a fresh foreground page for every fetch
(`fetchInContext` calls `BrowserContext.NewPage`). On macOS, each new page can
restore or activate the dedicated crawl Chrome even though its launch flags place
the initial window off-screen. Minimizing the current window manually does not
help because the next fetch creates another page.

Fully headless Chrome and Linux/Xvfb are not alternatives: this crawl depends on
the native macOS Chrome startup navigation and warm persistent profile to clear
Kasada. The dedicated profile and loopback-only CDP ownership rules remain
unchanged; the personal Chrome profile must never be used or controlled.

## Chosen design

Give the CDP fetcher one persistent **work page**, reused by serial fetches and
opt-in trace screenshots while that page remains healthy.

### Acquisition and navigation

- `cdpFetcher` holds a work-page reference beside its browser context. The
  existing fetch mutex remains the concurrency boundary; crawling stays serial.
- `newCDPFetcher` continues to attach only the Playwright driver, browser and warm
  context. It does **not** acquire a page or issue window commands eagerly.
- Page acquisition is lazy and runs inside the existing fetch/screenshot watchdog
  worker. Initially, prefer an existing open page in the warm default context
  (normally the native REA startup tab); if none exists, create one work page.
- Extract the existing goto/settle/content sequence into a page-based helper.
  The existing context-based helper keeps its create-and-close behavior for the
  self-launched Playwright path; the CDP path calls the page-based helper without
  closing the work page after each operation.
- A watchdog worker returns its acquired page with its result. Only the calling
  goroutine adopts that page into `cdpFetcher`, after the worker completes before
  the deadline. An abandoned worker never mutates fetcher state or adopts a page
  after a timeout/reconnect.

### Minimization scope

When acquiring a work page, create a page-scoped CDP session and request
`Target.getTargetInfo` (for diagnostics), `Browser.getWindowForTarget`, then
`Browser.setWindowBounds` with `windowState: "minimized"`. Detach the session
exactly once after success or failure; log and tolerate command/detach errors.

Window control runs only for the collector-managed, loopback dedicated-Chrome
path: `CRAWL_AUTO_WARM` is not false, the CDP URL is loopback, and
`HOUSING_CRAWL_CHROME_ONSCREEN` is not true. The last condition preserves the
existing on-screen debugging escape hatch. Remote/manual CDP attachments and
warm-off operation do not receive window commands. The gate is based on the
managed lifecycle/configuration, not merely the collector's client OS, because a
Linux container can drive a macOS host.

A minimization failure is a local usability issue, not a crawl failure. The
native startup navigation, warm profile and rendered viewport remain unchanged.

### Watchdog, closed pages and reconnect

- A normal completed operation leaves the work page open for the next operation.
- A fetch or screenshot watchdog **invalidates** the work page and records that
  existing context pages are no longer eligible for selection. The next
  acquisition creates a fresh page rather than adopting any page that could have
  an abandoned `Goto`, `Content` or `Screenshot` call. This restriction persists
  across later reconnects for the life of the logical fetcher.
- A fetch watchdog keeps its existing single reconnect/retry, but the retry never
  selects the invalidated page. A screenshot watchdog still returns without
  reconnecting by itself; it marks the connection for rebuild before the next
  operation so the wedged driver is stopped and the invalidated page is not used.
- An already-closed work page is discarded and replaced under the applicable
  watchdog. Navigation errors retain their current connection-loss classification.
- Reconnect clears the page reference together with the old driver/context. A
  failed reconnect leaves no stale page reference. Successful page adoption is
  tested after the guarded retry, not assumed during driver attachment.
- Put reconnect construction behind an injectable connection factory (or an
  equivalent pure state-adoption seam) so successful and failed reconnects are
  hermetically testable without starting a real Playwright driver.
- `Close` detaches the driver without closing the warm default context or its
  work page. Cycle-end Chrome shutdown remains owned by the existing lifecycle
  code.
- The trace screenshot path uses the same work page rather than opening a second
  foreground page. Its existing extra navigation and watchdog behavior remain.

No protobuf, database, queue, ingest, scheduling, or public API change is needed.

## Failure handling

Existing behavior is preserved for navigation errors, blocked pages, watchdog
timeouts, reconnects and cycle shutdown. Page selection/creation, CDP window
commands and detach all remain inside the applicable hard wall-clock bound; no
new unbounded driver call is added to `newCDPFetcher` or `reconnectLocked`.
Existing cycle warm/silence budgets therefore need no increase.

## Tests

Add focused unit coverage using existing Playwright fakes plus the reconnect
factory seam:

1. An existing warm-context page is reused for multiple fetches; `NewPage` is
   never called and the page is not closed between fetches.
2. A context with no pages creates one work page, then reuses it.
3. Minimization is requested once per acquired page. Detach is attempted exactly
   once after success and after get-window/set-bounds failures. Command and
   detach errors are tolerated without changing the fetch result.
4. Remote CDP, warm-off and `HOUSING_CRAWL_CHROME_ONSCREEN=true` paths issue no
   window-control commands.
5. A fetch watchdog never reuses the stalled page on reconnect/retry. A
   screenshot watchdog rebuilds before the next operation and never reuses its
   stalled page. Fakes block in `Goto`/`Content`/`Screenshot`, not `NewPage`, so
   the tests exercise the reused-page operation itself.
6. An already-closed work page is replaced without a nil dereference for both
   fetch and screenshot paths.
7. Successful reconnect adopts a fresh page only after guarded acquisition;
   failed reconnect leaves no stale page reference.
8. `Close` and per-operation completion do not close the host's persistent work
   page.
9. Trace screenshots do not call `NewPage` when a healthy work page exists and
   retain their watchdog behavior.
10. Existing CDP resilience, warm-check and lifecycle tests remain green.

Run the house-price-collector unit suite, then build the bundled collector and
perform a bounded live rehearsal on the dedicated profile. The rehearsal passes
only if REA warm-check and ingest authentication pass, a real queue job succeeds,
and the CDP-reported work-window state remains minimized across multiple page
fetches. Install/restart the BrandBrain app only between drain cycles, never in
the middle of a write.

## Operational notes

The current running collector cannot gain this behavior until the bundled
BrandBrain collector is rebuilt and the app is restarted. Until then, the crawl
continues to work but may keep restoring new tabs. The rollout must preserve the
existing drain enablement and server enqueue/freshness schedules.

## Hotfix base and release pinning (verified after the production recovery)

The working BrandBrain 1.43.0 rig bundles Shorted revision
`4b125dba9483bde3ac1e341a53afabc1f028fbdf`. Implement this change as a hotfix
based on that exact revision, not on current Shorted `main`.

Current main deliberately selects isolated headless Playwright and refuses the
consumer publisher hosts. Bundling that version would ignore BrandBrain's CDP
configuration and break the working warm-Chrome collection path. The reusable-tab
CDP code remains compiled and testable on the hotfix base and is the code the rig
actually uses.

BrandBrain's `scripts/bundle-housing-collector.sh` accepts `SHORTED_REF` and writes
the exact revision into `housing-crawl-collector.version`. Build the signed app
release with the hotfix's full SHA. Subsequent housing-enabled app builds must
continue to name a CDP-compatible `SHORTED_REF` until an intentional migration;
otherwise the script's default of latest Shorted main can silently regress the rig.
