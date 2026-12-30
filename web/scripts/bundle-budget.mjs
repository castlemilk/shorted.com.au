#!/usr/bin/env node
// First-load JS bundle budget for the Shorted web app.
//
// Tracks the authoritative "First Load JS" per route — the number Next.js
// itself computes and prints in the build table (async/dynamically-imported
// chunks correctly EXCLUDED). Enforces per-route budgets, tracks the
// shared-by-all baseline, and diffs against a committed baseline so a
// dependency bloat / accidental eager import fails the PR in CI.
//
// Why parse the build table instead of the manifests: `app-build-manifest.json`
// lists EVERY chunk associated with a route including lazy `dynamic()` imports
// (the root /layout entry alone is ~2.7MB raw here), so summing it overstates
// first-load ~4x. Next's printed table is the ground truth.
//
// Usage (run AFTER / around a production build):
//   next build | tee build.log ; node scripts/bundle-budget.mjs --build-log build.log
//   node scripts/bundle-budget.mjs                # no --build-log → runs the build itself
//     --build-log <path>    parse an existing `next build` log instead of building
//     --out <path>          JSON report path      (default perf-results/bundle-<ts>.json)
//     --compare <path>      baseline JSON; >5% growth on any route -> exit 1
//     --update-baseline <p> write this run to <p>, skip gates
//     --no-budgets          report only
//
// See scripts/lighthouse-bench.mjs (runtime metrics) and
// .claude/skills/perf-optimization/SKILL.md for the full playbook.

import { execSync } from "node:child_process";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";

// Budgets are in kB (matching Next's printed unit) — regression guards, set a
// little above today's worst. Real gate is --compare against the baseline.
const BUDGETS = {
  sharedByAll: 125,
  default: 300,
  routes: {
    // Public, SEO-critical routes — tighter guards (current value + headroom).
    "/": 165,
    // The home page's uplift (docs/web-ui-uplift.md). Measured at 169 kB, against 157 for
    // today's: the industry map and the ranked list draw in the browser. Measure + 10%.
    "/uplift": 185,
    "/stocks": 215,
    // 2026-07-22: shorts.proto split into per-domain files (market/stock/
    // housing/...), each with its own service — routes now carry only their
    // own domain's descriptor instead of the monolithic 66.7KB blob. The
    // shorts-RPC routes dropped 25-31kB each; budgets tightened back to the
    // new floor + headroom. Keep new messages in the right domain file — a
    // message added to a domain lands only in that domain's importers.
    //
    // 2026-10-10: the stock page is one ISR route per tab, so each tab carries
    // its own guard: measured first-load + 10%, rounded up to 5 kB. The
    // Overview shed the tab bundles (312 -> 201 kB). Re-measure with a
    // production build before raising any of these. The matching ISR gate is
    // scripts/route-kinds.mjs.
    // 2026-10-10, visible-first: the price chart moved out of the stock layout
    // and into the Overview and Short interest pages. Next's printed First Load
    // JS counts the PAGE entry, never the layout entry, so those two rows rose
    // (Overview 201 -> 278 kB, Short interest 199 -> 276 kB) while the stock
    // layout entry fell 289 -> 137 kB and every tab's root layout + stock layout
    // + page union fell or held (Overview -1.5, Short interest -11.7, the other
    // five -45 to -152 kB; app-build-manifest.json, gzip kB, before and after).
    // These two budgets were the new measure + 10%, rounded up to 5 kB. At that
    // date their numbers included the chart's chunks, which the tabs loaded with
    // their page (the layout used to carry them, where no budget counted them);
    // what a visit loads did not grow. A layout-aware metric is a follow-up. The
    // 2026-10-13 and 2026-11-03 entries below took the chart out of both.
    //
    // 2026-10-13: Financials and Community were still loading the chart. Next
    // 14 merges the Overview page's client manifest into every tab's, and a
    // shared module (next/link) resolved through it fetched the Overview's 26
    // first-load chunks, the chart's among them. (A route group would not have
    // stopped that: Next strips the group from the manifest's group name.) The
    // Overview now fetches its chart after the page, from the client module
    // stock-chart-panel-lazy.tsx, so the chart left its first load (278 -> 203
    // kB) and the lists the tabs inherit. Measured in a browser on BHP, what a
    // visit downloads fell 1340 -> 1113 KiB of JS on Financials and 1453 ->
    // 1226 KiB on Community (uncompressed); scripts/stock-chart-chunks.mjs is
    // the gate. The Overview's budget is the new measure + 10%, rounded up.
    // Short interest and Strategy kept their charts in the first load until
    // 2026-11-03 (below).
    //
    // 2026-11-03, React 19 prep: Short interest and Strategy load their charts
    // after the page too, through client loaders (stock-chart-panel-lazy.tsx,
    // strategy-levels-chart-loader.tsx). The ssr: false islands that the stock
    // tabs, the home and chat pages, the /shorts dashboard and the root layout
    // loaded from server files moved into client loaders as well. A loader's
    // import() starts in the browser, not with the page's first load, so these
    // routes' printed First Load JS no longer counts those chunks. Against the
    // 2026-11-02 baseline, 65 routes shrank by more than 1 kB and none grew:
    // Short interest 292 -> 113 kB, Strategy 244 -> 106, the article route
    // 308 -> 158, /chat 231 -> 98, /stocks 210 -> 192. Each budget that shrank
    // is the new measure + 10%, rounded up to 5 kB. What a visit downloads is
    // not in these numbers: perf:lh:compare (the Lighthouse baseline) and
    // scripts/stock-chart-chunks.mjs are the guards on that.
    //
    // 2026-11-03, Next 15.5.28 and React 19.2.9 (the runtime, not the app): the
    // shared chunk and the route handlers the build prints at that size rose
    // from 96.5 to 112 kB, and /chat from 98 to 113 kB. Next 15 also left nine
    // routes with 4 kB or less of headroom (zero on short interest), so the next
    // unrelated change would have failed the gate. Every budget that breached or
    // sat that close to its limit is the new measure + 10%, rounded up to 5 kB:
    // shared by all, "/", /chat, /e2e-chat-render, /news/[slug] and the stock
    // tabs. Routes with more headroom keep their budgets. The measured numbers are in docs/perf/bundle-baseline.json
    // (gitRef c620b26e6+next15).
    "/shorts/[stockCode]": 225,
    "/shorts/[stockCode]/short-interest": 140,
    "/shorts/[stockCode]/strategy": 130,
    "/shorts/[stockCode]/financials": 155,
    "/shorts/[stockCode]/company": 170,
    "/shorts/[stockCode]/news": 140,
    "/shorts/[stockCode]/community": 150,
    "/news/[slug]": 190,
    // The strategy profile (2026-11-05): the profile route is its Overview tab
    // with the faceplate and the tab bar in the layout, and /strategies is the
    // hub. Measured first load on the production build that day: 133 kB for the
    // profile and 124 kB for the hub. The budgets are the profile spec's figures;
    // the matching ISR gate is scripts/route-kinds.mjs.
    "/strategies/[strategy]": 140,
    "/strategies": 160,
    // The Signals tab (PR-06): the matrix and the evidence panel's chart, which
    // is a lazy chunk. The budget is the profile spec's figure, measured on build.
    "/strategies/[strategy]/signals": 150,
    // The Rules tab (PR-13a): static parameter tables and the changelog, no client
    // island. Measured first load on the production build: 115 kB.
    "/strategies/[strategy]/rules": 130,
    // The Backtest tab (PR-19): the growth chart is a lazy chunk, the tables are server
    // markup. The budget is the spec's figure (10.8); re-baseline after the build.
    "/strategies/[strategy]/backtest": 150,
    "/strategies/[strategy]/trades": 130,

    // My strategies (PR-22): the static shell and its signed-in island. Measured at 129 kB
    // on the production build; the budget is the spec's figure.
    "/strategies/my": 180,
    // The compare page (PR-20): a static shell and its signed-in island. Measured at
    // 125 kB on the production build; the budget is the spec's figure (design 10.8).
    "/strategies/compare": 180,
    "/screener": 250,
    "/dashboards": 280,
    // Known-heavy / non-public routes — guarded at current + headroom. These
    // are acknowledged tech debt (chat pulls markdown+mermaid+katex; trim via
    // dynamic import if they grow). Tighten as they're optimized.
    "/chat": 125,
    "/admin/takes/[slug]": 620,
    "/e2e-chat-render": 680,
  },
};

function parseArgs(argv) {
  const args = { buildLog: null, out: null, compare: null, updateBaseline: null, budgets: true };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--build-log") args.buildLog = argv[++i];
    else if (a === "--out") args.out = argv[++i];
    else if (a === "--compare") args.compare = argv[++i];
    else if (a === "--update-baseline") args.updateBaseline = argv[++i];
    else if (a === "--no-budgets") args.budgets = false;
    else console.warn(`[bundle] ignoring unknown arg: ${a}`);
  }
  return args;
}

const pad = (s, n) => { s = String(s); return s.length >= n ? s : s + " ".repeat(n - s.length); };
const padL = (s, n) => { s = String(s); return s.length >= n ? s : " ".repeat(n - s.length) + s; };
// eslint-disable-next-line no-control-regex
const stripAnsi = (s) => s.replace(/\[[0-9;]*m/g, "");

// "20.6 kB" / "1.2 MB" / "512 B" → kB (float).
function toKB(value, unit) {
  const n = parseFloat(value);
  if (unit === "MB") return n * 1024;
  if (unit === "B") return n / 1024;
  return n; // kB
}

// Parse Next's build table. Route rows look like (after ANSI strip):
//   ├ ○ /stocks                         20.6 kB         204 kB
//   ┌ ƒ /shorts/[stockCode]             7.9 kB          220 kB
// The LAST size on a route line is First Load JS. Also grab the
// "First Load JS shared by all" summary line.
function parseBuildTable(text) {
  const routes = {};
  let sharedByAll = null;
  for (const rawLine of text.split("\n")) {
    const line = stripAnsi(rawLine);

    const shared = line.match(/First Load JS shared by all\s+([\d.]+)\s*(kB|MB|B)/);
    // The first is the site's. A second one belongs to src/pages/500.tsx, which sends no scripts.
    if (shared) { sharedByAll ??= toKB(shared[1], shared[2]); continue; }

    // Skip non-route rows (Middleware, legends, headers).
    if (/Middleware/.test(line)) continue;
    // A route token: a "/..." path surrounded by whitespace on the line.
    const routeMatch = line.match(/[│├└┌\s][○●ƒλ]\s+(\/\S*)/);
    if (!routeMatch) continue;
    const route = routeMatch[1];

    const sizes = [...line.matchAll(/([\d.]+)\s*(kB|MB|B)\b/g)];
    if (!sizes.length) continue;
    const last = sizes[sizes.length - 1];
    const firstLoadKB = Math.round(toKB(last[1], last[2]) * 10) / 10;
    routes[route] = { firstLoadKB };
  }
  return { routes, sharedByAll };
}

async function main() {
  const args = parseArgs(process.argv);

  let logText;
  if (args.buildLog) {
    logText = await readFile(resolve(args.buildLog), "utf8");
  } else {
    console.log("[bundle] no --build-log given; running `next build` (this takes a few minutes)…");
    logText = execSync("npx next build", { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], maxBuffer: 64 * 1024 * 1024 });
  }

  const { routes, sharedByAll } = parseBuildTable(logText);
  if (!Object.keys(routes).length) {
    console.error("[bundle] parsed 0 routes — is this a `next build` log? (looked for the route/First-Load-JS table)");
    process.exit(2);
  }

  const report = {
    capturedAt: new Date().toISOString(),
    gitRef: process.env.GIT_REF ?? null,
    unit: "kB (Next First Load JS, raw)",
    sharedByAllKB: sharedByAll,
    routes,
  };

  // ---- print ----
  console.log(`\n=== First Load JS — ${Object.keys(routes).length} routes (shared-by-all ${sharedByAll ?? "?"}kB) ===`);
  const sorted = Object.entries(routes).sort((a, b) => b[1].firstLoadKB - a[1].firstLoadKB);
  console.log(`  ${pad("route", 44)}${padL("first-load", 12)}${padL("budget", 9)}`);
  for (const [route, r] of sorted.slice(0, 25)) {
    const budget = BUDGETS.routes[route] ?? BUDGETS.default;
    console.log(`  ${pad(route, 44)}${padL(r.firstLoadKB + "kB", 12)}${padL(budget + "kB", 9)}${r.firstLoadKB > budget ? "  ❌" : ""}`);
  }
  if (sorted.length > 25) console.log(`  … ${sorted.length - 25} more (lighter)`);

  // ---- write ----
  const outPath = args.updateBaseline
    ? resolve(args.updateBaseline)
    : args.out
      ? resolve(args.out)
      : resolve(`perf-results/bundle-${report.capturedAt.replace(/[:.]/g, "-")}.json`);
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, JSON.stringify(report, null, 2) + "\n");
  console.log(`\n[bundle] report: ${outPath}`);

  if (args.updateBaseline) {
    console.log("[bundle] baseline updated — gates skipped.");
    return;
  }

  // ---- gates ----
  let failed = false;
  if (args.budgets) {
    const breaches = [];
    if (typeof sharedByAll === "number" && sharedByAll > BUDGETS.sharedByAll)
      breaches.push(`shared-by-all ${sharedByAll}kB > ${BUDGETS.sharedByAll}kB`);
    for (const [route, r] of Object.entries(routes)) {
      const budget = BUDGETS.routes[route] ?? BUDGETS.default;
      if (r.firstLoadKB > budget) breaches.push(`${route} ${r.firstLoadKB}kB > ${budget}kB`);
    }
    if (breaches.length) {
      console.log(`\n=== ❌ ${breaches.length} bundle budget breach(es) ===`);
      breaches.forEach((b) => console.log(`  ${b}`));
      failed = true;
    } else {
      console.log(`\n=== ✅ all bundle budgets met ===`);
    }
  }
  if (args.compare) {
    const baseline = JSON.parse(await readFile(resolve(args.compare), "utf8"));
    console.log(`\n=== vs baseline (${baseline.capturedAt ?? "?"}) ===`);
    let regressions = 0;
    if (typeof baseline.sharedByAllKB === "number" && typeof sharedByAll === "number" && sharedByAll > baseline.sharedByAllKB * 1.05 && sharedByAll - baseline.sharedByAllKB > 3) {
      console.log(`  ⚠️  shared-by-all: ${baseline.sharedByAllKB}kB → ${sharedByAll}kB`);
      regressions++;
    }
    for (const [route, r] of Object.entries(routes)) {
      const b = baseline.routes?.[route]?.firstLoadKB;
      if (typeof b === "number" && r.firstLoadKB > b * 1.05 && r.firstLoadKB - b > 5) {
        console.log(`  ⚠️  ${route}: ${b}kB → ${r.firstLoadKB}kB`);
        regressions++;
      }
    }
    console.log(regressions === 0 ? "  ✅ no regressions" : `  ⚠️  ${regressions} regression(s)`);
    if (regressions > 0) failed = true;
  }
  if (failed) process.exitCode = 1;
}

main().catch((err) => {
  console.error("[bundle] fatal:", err);
  process.exit(2);
});
