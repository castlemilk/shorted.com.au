# Flaggr browser monitoring

The production site `site_869df5560db33f777d73f0f9` belongs to the
`Shorted Web` service in Ben Ebsworth's Flaggr project. The root layout loads
the pinned Flaggr analytics script on `shorted.com.au` and
`www.shorted.com.au` only. Preview, local and Discord Activity hosts do not
send to this site. The bootstrap and Flaggr's script honour the browser's
`navigator.doNotTrack` setting. The bootstrap also skips WebDriver-controlled
browsers and user agents containing `Shorted-E2E` or `GoogleOther`, so release
smoke tests and the observed GoogleOther crawler do not distort reports. It
also skips the observed ownership-connections crawler signature: a 1366 × 1366
viewport, a connection selection, and at least three empty, space-prefixed
query fragments. Valid links and other viewports still count. This narrow
heuristic can also exclude a visitor with that exact malformed URL and viewport;
it does not change old events. These are analytics filters, not security
controls; other automated traffic can still appear in the reports.

Flaggr collects page views, Core Web Vitals, uncaught JavaScript errors,
unhandled promise rejections, React/Next error boundary crashes (`flaggr:error`
introduced in `a-0.1.15.js` via `reportFlaggrError` in
`web/src/@/lib/analytics-events.ts`), and low-cardinality, non-PII monetisation
funnel events (`flaggr:event` and `flaggr:conversion` via
`web/src/@/lib/funnel/funnel-analytics.ts`). It follows client-side navigation.
Click and scroll tracking are not enabled by the tag. Since `a-0.1.19.js` an
error carries the visitor's last 20 steps in that page: the paths they opened
and the controls they clicked. A click is the control's tag with its `id` or
`data-track` (or those of the nearest element around it that has one), and a
link's path or another site's host. Steps stay in the page's memory, are sent
only with an error, and never hold page text, typed values or query strings.
So keep personal details out of `id` and `data-track`.
`data-error-trail="false"` on the script turns steps off. Active edge/backend
feature flags (such as `shorts-api-vke-primary`) are propagated passively to
the browser via the `X-Flaggr-Flags` response header on `api.shorted.com.au`
(including `MISS`, `HIT`, `HOT`, `KV`, and `BYPASS` responses) and merged into
the Flaggr collector's flag snapshot with zero extra network requests, so
browser errors carry variant attribution automatically.

The collector sends page URLs, referrers, page titles, performance timings and
error messages and stacks to Flaggr. Flaggr removes fragments and scrubs
credential-like query parameters, email addresses and tokens before storage;
other query values or error text may still contain user-provided information.
The script uses a random per-tab session identifier in sessionStorage and does
not read form fields or cookies. Do not publish user data as Flaggr values or
custom events.

The script is pinned with subresource integrity in
`web/src/@/components/flaggr-analytics.tsx`. To update it, check
`https://cdn.flaggr.dev/manifest.json`, select a non-deprecated release, update
both the URL and hash, and test. The main and embed CSPs in
`web/next.config.mjs` allow the script; `connect-src https:` already permits
`https://ingest.flaggr.dev`.

## Source maps

The browser gets minified code, so an error's stack names places like
`page-17c9.js:1:20413`. While this Cuttlefish project is connected to the Flaggr
project that holds this site, a release also makes source maps, and Flaggr's
issue page then shows the file, the line and the code around it. Without the
connection a release makes no maps and is otherwise the same.

- **The connection** holds no token. A release job asks Cuttlefish for an
  identity made out to Flaggr, which lasts five minutes, and Flaggr takes it for
  source maps and nothing else: it can't read or change a flag. Only a push to
  `main` counts, never a pull request or a manual run. Connect or disconnect it
  in either product: Flaggr's project settings, Cuttlefish, or Cuttlefish's
  project settings, Connections.
- **Making them**: `web/next.config.mjs` moves each map out of the build before
  anything packs it (`web/src/config/source-maps.mjs`), so neither host can serve
  one, and the served files do not mention them. The Bundle budget check builds
  this way on every pull request and fails when a map could be served or leads
  back to no source. Chunks that hold only dependencies get no map.
- **Sending them**: `scripts/upload-source-maps.mjs`, as the last step of each
  host's release job. Vercel and DeepHost build the same commit into different
  files, so each sends its own, under the release the page reports (the commit).
  A failed upload never fails the release: that release's errors stay minified.
- **Keeping them**: Flaggr keeps the maps of a project's last 20 releases. An
  error from an older one shows as minified code.

The text of dependencies is left out of the maps. This repository is public, so
they hold nothing that is not already here.

## After a deployment

After deployment, inspect the browser's network requests for a successful POST
to `https://ingest.flaggr.dev/e`, then use the Flaggr MCP with this site ID:

- `list_recent_browser_events` verifies that page views and vitals arrive.
- `get_web_vitals` and `drilldown_browser_analytics` show percentiles and slow
  pages, devices and render traces. Compare samples over a meaningful window.
- `list_browser_issues` groups browser errors for this site. Project-wide
  `list_issues` also includes other applications in the same project.

Flaggr's site analytics queries also include legacy events keyed by the shared
project ID. In this project, the recent-events feed returned records from
September 2026 even though the Shorted site was created on 7 November 2026.
Do not attribute those older records to Shorted; project-level legacy events
can also affect aggregates. Check event timestamps and URLs when assessing a
report, and use a window with known Shorted traffic.

No production telemetry is available until the change is deployed and visitors
have generated events, apart from a labelled manual smoke visit at
`/?flaggr_smoke_test=1`. A zero-error result without traffic is not evidence
that the site is error-free.
