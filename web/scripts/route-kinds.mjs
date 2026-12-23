#!/usr/bin/env node
// ISR gate for the stock segment, the ownership pages and the strategy profile:
// the dynamic ownership routes, the static ones, the strategy profile
// route and the strategies hub.
//
// Every route under /shorts/[stockCode] must be on-demand ISR: generated on
// first request and served from the cache for `revalidate` seconds. A route
// that Next renders on every request runs a function per page view, the one
// regression the stock page's cost model cannot survive.
//
// Per-request routes never appear in .next/prerender-manifest.json; ISR
// dynamic routes appear under `dynamicRoutes`. So presence there is the test.
// Run after `next build`:
//   node scripts/route-kinds.mjs [--manifest .next/prerender-manifest.json]
//
// What it sees, measured on Next 14.2.13 and on a Next 15.5 test build: a page
// that lost its generateStaticParams export, or sets `revalidate = 0` or
// `dynamic = "force-dynamic"`, drops out of dynamicRoutes. What it cannot see:
// a read of cookies(), headers(), searchParams or a no-store fetch under a page
// that keeps its (empty) generateStaticParams. Next renders nothing at build
// time for an empty list, so such a route stays listed and fails at request
// time instead (a 500 under `next start`). Those reads are caught from source by
//   web/src/app/shorts/__tests__/isr-source-safety.test.ts
// (Jest, in the web test run), which also requires every tab page to keep its
// revalidate, dynamicParams and generateStaticParams exports. A read inside a
// component imported from outside the segment is beyond both and needs a
// request-level check.
//
// The ownership section has dynamic routes for the institution page
// /ownership/[slug], the register /ownership/stocks/[code] , funds and trader profiles
// (OWNERSHIP_ROUTES below), under the same rule. Their reads are caught from
// source, in a file under app/ownership, by
//   web/src/app/ownership/__tests__/isr-source-safety.test.ts
// A read in a module imported from outside that folder is beyond both, as for
// the stock segment, and needs a request-level check.
//
// The static ownership pages, the hub /ownership, the notice feed
// /ownership/notices, the register list /ownership/stocks and the workspace
// pages (map, connections, activity, funds, holders, traders, changes; OWNERSHIP_STATIC_ROUTES
// below), have no dynamic segment, so none is in
// dynamicRoutes. Next writes an ISR page of that kind under `routes`, with its
// revalidate in initialRevalidateSeconds: a number for an ISR page, false for
// one with no revalidate. That entry is what this gate reads. A request-time
// read that runs during such a page's build render makes Next render it per
// request, so it drops out of `routes` and this gate fails. A read on a branch
// the build render does not take is caught only from source, and only in a
// file under app/ownership (the scan named above). A read in a module imported
// from outside that folder is beyond the scan, and on such a branch beyond this
// gate too: it needs a request-level check (a second request answering
// x-nextjs-cache: HIT). Each static page's own file is also checked for
// request-time reads, by
//   web/src/app/__tests__/isr-hubs.test.ts

import { readFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const STOCK_ROUTES = [
  "/shorts/[stockCode]",
  "/shorts/[stockCode]/short-interest",
  "/shorts/[stockCode]/strategy",
  "/shorts/[stockCode]/financials",
  "/shorts/[stockCode]/company",
  "/shorts/[stockCode]/news",
  "/shorts/[stockCode]/community",
];

// The dynamic institution, register, fund and trader routes. All export generateStaticParams with dynamicParams
// on, so a slug, code or fund Next cannot prerender renders on its first request
// and is cached for its revalidate, as the stock tabs are.
export const OWNERSHIP_ROUTES = [
  "/ownership/[slug]", "/ownership/connections/explore/[[...node]]", "/ownership/stocks/[code]", "/ownership/funds/[fund]",
  "/ownership/traders/[slug]", "/ownership/traders/asx/[code]", "/ownership/traders/australia/[slug]", "/ownership/traders/asx/[code]/holders",
];

// The static ownership pages: the hub, the notice feed, the register list and
// the workspace pages. Each exports a revalidate and takes no dynamic segment, so
// each is listed under `routes` (see the header).
export const OWNERSHIP_STATIC_ROUTES = [
  "/ownership",
  "/ownership/notices",
  "/ownership/stocks",
  "/ownership/map",
  "/ownership/connections",
  "/ownership/activity",
  "/ownership/funds",
  "/ownership/holders",
  "/ownership/traders", "/ownership/traders/australia",
  "/ownership/changes",
];

// The strategy profile and its Rules and Signals tabs: the dynamic routes
// /strategies/[strategy], /strategies/[strategy]/rules and
// /strategies/[strategy]/signals, whose params the
// layout prerenders (generateStaticParams, dynamicParams = false, inherited by
// the child tab). Each pattern is listed under dynamicRoutes; each prerendered
// slug is a static page under `routes`. Next writes the pattern with `fallback: false` only while
// dynamicParams is false, so an unknown slug is a 404; without it the entry is
// `fallback: null` and an unknown slug renders on demand, which is why the gate
// reads the field and not only the entry. Its page reads are checked from source
// by web/src/app/strategies/__tests__/isr-source-safety.test.ts.
export const STRATEGY_ROUTES = [
  "/strategies/[strategy]",
  "/strategies/[strategy]/rules",
  "/strategies/[strategy]/backtest",
  "/strategies/[strategy]/trades",
  "/strategies/[strategy]/signals",
];

// The strategies hub is a static ISR page with no dynamic segment, so the gate
// reads its revalidate under `routes` as it does the ownership pages.
export const STRATEGY_STATIC_ROUTES = [
  "/strategies",
  "/strategies/changelog",
  "/strategies/short-backtest",
];

// The uplift home: the page the middleware serves at "/" when the uplift flag
// is on (src/config/ui-variant.mjs). It is the home, so it must be the static
// ISR page today's home is; a request-time read would make "/" dynamic for
// every uplift visitor.
export const UPLIFT_STATIC_ROUTES = ["/uplift/home"];

export function missingIsrRoutes(manifest, expected = STOCK_ROUTES) {
  const dynamicRoutes = manifest?.dynamicRoutes ?? {};
  return expected.filter((route) => !(route in dynamicRoutes));
}

// A route whose params are closed (dynamicParams = false): listed under
// dynamicRoutes with `fallback: false`. Anything else, including an absent entry,
// is missing.
export function missingClosedDynamicRoutes(manifest, expected = STRATEGY_ROUTES) {
  const dynamicRoutes = manifest?.dynamicRoutes ?? {};
  return expected.filter((route) => dynamicRoutes[route]?.fallback !== false);
}

// A static page is ISR when `routes` lists it with a positive number of seconds.
// Under dynamicRoutes it is not static at all, whatever `routes` says.
export function missingStaticIsrRoutes(manifest, expected = OWNERSHIP_STATIC_ROUTES) {
  const routes = manifest?.routes ?? {};
  const dynamicRoutes = manifest?.dynamicRoutes ?? {};
  return expected.filter((route) => {
    const seconds = routes[route]?.initialRevalidateSeconds;
    return !(typeof seconds === "number" && seconds > 0) || route in dynamicRoutes;
  });
}

function main(argv) {
  const i = argv.indexOf("--manifest");
  const path = resolve(i >= 0 ? argv[i + 1] : ".next/prerender-manifest.json");
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    console.error(`route-kinds: cannot read ${path}: ${err.message}. Run \`next build\` first.`);
    return 2;
  }
  // Every list is checked before the verdict, so a manifest that slips on several names every route it lost.
  let failed = false;
  const missing = missingIsrRoutes(manifest);
  if (missing.length) {
    console.error("route-kinds: these stock routes are NOT ISR (absent from prerender-manifest dynamicRoutes):");
    for (const r of missing) console.error(`  ${r}`);
    console.error(
      "A page or layout under /shorts/[stockCode] has lost its generateStaticParams export, or sets " +
        'revalidate = 0 or dynamic = "force-dynamic". (With a non-empty generateStaticParams, a ' +
        "searchParams/cookies/headers read drops a route out too.)",
    );
    console.error(
      "With the empty generateStaticParams every tab exports, such a read does not show up here: " +
        "web/src/app/shorts/__tests__/isr-source-safety.test.ts is the check for it.",
    );
    failed = true;
  } else {
    console.log(`route-kinds: ${STOCK_ROUTES.length} stock routes are ISR.`);
  }
  const missingOwnership = missingIsrRoutes(manifest, OWNERSHIP_ROUTES);
  if (missingOwnership.length) {
    console.error("route-kinds: these ownership routes are NOT ISR (absent from prerender-manifest dynamicRoutes):");
    for (const r of missingOwnership) console.error(`  ${r}`);
    console.error(
      "A dynamic ownership page has lost its generateStaticParams export, or sets " +
        'revalidate = 0 or dynamic = "force-dynamic".',
    );
    console.error(
      "The reads this gate cannot see are checked from source, in a file under app/ownership: " +
        "web/src/app/ownership/__tests__/isr-source-safety.test.ts.",
    );
    failed = true;
  } else {
    console.log(`route-kinds: ${OWNERSHIP_ROUTES.length} ownership routes are ISR.`);
  }
  const missingStatic = missingStaticIsrRoutes(manifest);
  if (missingStatic.length) {
    console.error(
      "route-kinds: these static ownership pages are NOT ISR (no positive initialRevalidateSeconds under prerender-manifest routes, or listed under dynamicRoutes):",
    );
    for (const r of missingStatic) console.error(`  ${r}`);
    console.error(
      "A static page under /ownership (the hub, the notice feed, the register list or a workspace page) has lost its `export const revalidate` " +
        "(Next then builds it once and never regenerates it), or sets revalidate = 0 or " +
        'dynamic = "force-dynamic", or reads a request-time API during its build render ' +
        "(Next then renders it per request).",
    );
    console.error(
      "The reads this gate cannot see are checked from source too, in a file under app/ownership: " +
        "web/src/app/ownership/__tests__/isr-source-safety.test.ts.",
    );
    failed = true;
  } else {
    console.log(`route-kinds: ${OWNERSHIP_STATIC_ROUTES.length} static ownership routes are ISR.`);
  }
  const missingStrategy = missingClosedDynamicRoutes(manifest, STRATEGY_ROUTES);
  if (missingStrategy.length) {
    console.error(
      "route-kinds: these strategy routes are NOT ISR or not closed (absent from prerender-manifest dynamicRoutes, or without fallback: false):",
    );
    for (const r of missingStrategy) console.error(`  ${r}`);
    console.error(
      "The strategy profile's layout has lost its generateStaticParams export or its dynamicParams = false (an unknown slug would then render on demand), " +
        'or a page under it sets revalidate = 0 or dynamic = "force-dynamic".',
    );
    failed = true;
  } else {
    console.log(`route-kinds: ${STRATEGY_ROUTES.length} strategy routes are ISR.`);
  }
  const missingStrategyStatic = missingStaticIsrRoutes(manifest, STRATEGY_STATIC_ROUTES);
  if (missingStrategyStatic.length) {
    console.error(
      "route-kinds: these strategy hub pages are NOT ISR (no positive initialRevalidateSeconds under prerender-manifest routes, or listed under dynamicRoutes):",
    );
    for (const r of missingStrategyStatic) console.error(`  ${r}`);
    console.error(
      "The strategies hub has lost its `export const revalidate`, or sets revalidate = 0 or dynamic = \"force-dynamic\", " +
        "or reads a request-time API during its build render.",
    );
    failed = true;
  } else {
    console.log(`route-kinds: ${STRATEGY_STATIC_ROUTES.length} strategy hub routes are ISR.`);
  }
  const missingUpliftStatic = missingStaticIsrRoutes(manifest, UPLIFT_STATIC_ROUTES);
  if (missingUpliftStatic.length) {
    console.error(
      "route-kinds: these uplift twins are NOT ISR (no positive initialRevalidateSeconds under prerender-manifest routes, or listed under dynamicRoutes):",
    );
    for (const r of missingUpliftStatic) console.error(`  ${r}`);
    console.error(
      "The uplift home has lost its `export const revalidate`, or sets revalidate = 0 or dynamic = \"force-dynamic\", " +
        "or reads a request-time API during its build render.",
    );
    failed = true;
  } else {
    console.log(`route-kinds: ${UPLIFT_STATIC_ROUTES.length} uplift twin routes are ISR.`);
  }
  return failed ? 1 : 0;
}

// Run only when executed directly, not when imported. Both sides go through
// realpath: Node resolves the entry module's symlinks for import.meta.url but
// leaves process.argv[1] as typed, so a checkout reached through a symlink
// (macOS /tmp and /var are) or a path with a space would otherwise skip main()
// and exit 0 having checked nothing.
function isEntryPoint() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  process.exit(main(process.argv.slice(2)));
}
