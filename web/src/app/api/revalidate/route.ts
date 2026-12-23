import { createHash, timingSafeEqual } from "node:crypto";

import { revalidatePath, revalidateTag } from "next/cache";
import { type NextRequest, NextResponse } from "next/server";
import { weeklyReportPath } from "~/@/lib/reports/weekly-slug";
import { upliftPathFor } from "~/@/lib/ui-variant";
import { invalidateSharedStockQuotes } from "~/@/lib/shared-stock-quotes";
import {
  deleteCachedByPrefix,
  HOUSING_DATA_CACHE_PREFIXES,
  OWNERSHIP_DATA_CACHE_PREFIXES,
  POLITICIANS_DATA_CACHE_PREFIXES,
  SHORTS_DATA_CACHE_PREFIXES,
} from "~/@/lib/kv-cache";
import { SHORTS_DATA_CACHE_TAG } from "~/app/actions/stockPageCache";
import {
  broadShortsRevalidation,
  narrowShortsRevalidation,
  parseShortsChange,
  type ShortsChangeRead,
} from "./shorts-change";

// Redis prefix sets flushable via ?flush=<name>[,<name>...]. Each name maps to
// the family of keys busted together on that data-change event.
const FLUSH_PREFIXES: Record<string, readonly string[]> = {
  shorts: SHORTS_DATA_CACHE_PREFIXES,
  housing: HOUSING_DATA_CACHE_PREFIXES,
  politicians: POLITICIANS_DATA_CACHE_PREFIXES,
  ownership: OWNERSHIP_DATA_CACHE_PREFIXES,
};

function revalidationSecretsMatch(
  provided: string | null,
  expected: string,
): boolean {
  if (provided == null) return false;
  // Hash to fixed-size buffers before timingSafeEqual so different input
  // lengths are handled without a direct secret comparison or an exception.
  const providedDigest = createHash("sha256").update(provided).digest();
  const expectedDigest = createHash("sha256").update(expected).digest();
  return timingSafeEqual(providedDigest, expectedDigest);
}

/**
 * The body's change set, if it carries one. A missing or empty body is the
 * normal case for every caller but the shorts sync. A body that cannot be read
 * or parsed names no change set, so it is `none`: a shorts sync always sends
 * `flush=shorts` as well, which on its own is the broad revalidation, and a
 * caller that is not a shorts sync must not trigger one by sending a body.
 */
async function readShortsChange(request: NextRequest): Promise<ShortsChangeRead> {
  let text = "";
  try {
    text = typeof request.text === "function" ? await request.text() : "";
  } catch {
    return { kind: "none" };
  }
  if (text.trim() === "") return { kind: "none" };
  try {
    return parseShortsChange(JSON.parse(text) as unknown);
  } catch {
    return { kind: "none" };
  }
}

/**
 * On-demand revalidation endpoint (event-driven caching).
 *
 * Called by the data pipeline when underlying data actually changes (e.g. the
 * daily sync writes new ASIC short data). Busts the Next.js route/data cache and
 * flushes the Redis layer so the next request re-renders fresh — instead of
 * waiting for a time-based TTL.
 *
 *   POST /api/revalidate
 *        X-Revalidate-Secret: <REVALIDATION_SECRET>
 *        ?tag=report-2026-W06,top-shorts      (comma-separated, optional)
 *        &path=/,/top,/news,/shorts/[stockCode]  (comma-separated, optional;
 *                                                 patterns with [..] revalidate
 *                                                 the whole dynamic route)
 *        &flush=shorts,housing                 (comma-separated Redis-prefix
 *                                                 families to flush; `shorts` and
 *                                                 `housing` are the current names)
 *        body (optional, JSON): {"shorts": {"codes": [...], "dates": [...]}}
 *
 * Shorts data has two scopes. BROAD (`tag=shorts-data`, or `flush=shorts`
 * without a change set) expires every stock page, market date and report, as
 * the deploy sweep and operators want. NARROW (a change set in the body, no
 * `tag=shorts-data`) is what the sync sends: it expires only the stocks it
 * wrote, the newest-snapshot reads, and the market dates and report periods it
 * wrote, so a day that writes one date of ~800 codes leaves the other ~3,600
 * stocks' cached pages alone. See shorts-change.ts.
 *
 * The legacy `?secret=` input remains a temporary one-release fallback for old
 * jobs. A supplied header always wins, including when it is invalid.
 */
export async function POST(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const headerSecret = request.headers.get("x-revalidate-secret");
  const secret = headerSecret ?? sp.get("secret");

  const expectedSecret = process.env.REVALIDATION_SECRET;
  if (!expectedSecret || !revalidationSecretsMatch(secret, expectedSecret)) {
    return NextResponse.json({ error: "Invalid secret" }, { status: 401 });
  }

  const split = (v: string | null) =>
    (v ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

  const tagSet = new Set(split(sp.get("tag")));
  const pathSet = new Set(split(sp.get("path")));
  const flushTargets = split(sp.get("flush"));
  const shortsChange = await readShortsChange(request);

  // A newly published report must replace a previously cached 404 and update
  // the archive/navigation. Keep existing generator jobs (report-<slug>) valid.
  // Only the caller's own tags pass through here: a narrow shorts change adds
  // report tags below, and a corrected date is not a new report, so it must
  // not expire the archive (and every Overview tab, which lists the latest).
  for (const tag of tagSet) {
    const slug = tag.replace(/^report-/, "");
    let reportPath: string | undefined;
    if (/^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/.test(slug)) {
      reportPath = weeklyReportPath(slug);
    } else if (/^\d{4}-(0[1-9]|1[0-2])$/.test(slug)) {
      reportPath = `/reports/monthly/${slug}`;
    } else if (/^\d{4}$/.test(slug)) {
      reportPath = `/reports/yearly/${slug}`;
    }
    if (tag.startsWith("report-") && reportPath) {
      tagSet.add("reports-index");
      pathSet.add(reportPath);
    }
    if (/^market-date:\d{4}-\d{2}-\d{2}$/.test(tag)) {
      tagSet.add("market-index");
      pathSet.add("/market");
      pathSet.add(`/market/${tag.slice("market-date:".length)}`);
    }
    if (tag === "market-index") pathSet.add("/market");
  }

  // An explicit tag=shorts-data always means broad: it is how an operator or
  // the deploy sweep says "I cannot name what changed".
  const shortsEvent =
    tagSet.has(SHORTS_DATA_CACHE_TAG) ||
    flushTargets.includes("shorts") ||
    shortsChange.kind !== "none";
  const narrow =
    shortsEvent &&
    shortsChange.kind === "narrow" &&
    !tagSet.has(SHORTS_DATA_CACHE_TAG);
  const shortsPlan = !shortsEvent
    ? null
    : narrow && shortsChange.kind === "narrow"
      ? narrowShortsRevalidation(shortsChange.change)
      : broadShortsRevalidation();
  if (shortsPlan) {
    for (const tag of shortsPlan.tags) tagSet.add(tag);
    for (const path of [...shortsPlan.paths, ...shortsPlan.patterns]) pathSet.add(path);
  }
  const stockTags = shortsPlan?.stockTags ?? [];
  const tags = Array.from(tagSet);
  const paths = Array.from(pathSet);

  if (tags.length === 0 && paths.length === 0 && flushTargets.length === 0) {
    return NextResponse.json(
      { error: "Provide at least one of: tag, path, flush" },
      { status: 400 },
    );
  }

  for (const tag of tags) revalidateTag(tag);
  for (const tag of stockTags) revalidateTag(tag);
  for (const path of paths) {
    // A path containing "[" is a dynamic route pattern (e.g. /shorts/[stockCode]).
    // The stock segment is a LAYOUT with seven tab pages beneath it, so it is
    // expired as a layout: one call covers every tab for every code.
    if (path === "/shorts/[stockCode]") revalidatePath(path, "layout");
    else if (path.includes("[")) revalidatePath(path, "page");
    else if (path === "/") {
      revalidatePath("/", "page");
      // The uplift home answers at "/" too (the middleware rewrites to it when
      // the uplift is on), so whatever expires the home expires its twin.
      const twin = upliftPathFor("/");
      if (twin) revalidatePath(twin, "page");
    } else revalidatePath(path);
  }
  // Why "/" is page-typed. On Vercel, a plain revalidatePath(p) expires every
  // page under p as well as p, whatever the docs say. Measured 2026-11-09:
  // - the collector's crawl ping sent path=/housing and no tag, and every
  //   /housing/* page it had cached came back REVALIDATED delete_tag
  //   (12 of 13), while stock, economy and ownership pages kept their entries;
  // - the shorts sync's narrow ping sent path=/, and economy, ownership and
  //   strategies pages, which read no tag it names, came back delete_tag.
  // So a plain "/" expired the whole site on every daily sync and every news
  // publish (scripts/take-writer). Page-typed, it expires the home page alone
  // (its derived tag is _N_T_/page). The home page's data carry shorts-latest
  // and report tags, which those callers already send.
  // Any other parent path expires its subtree too. Send the narrowest path or
  // a tag, never a parent, to refresh one page
  // (docs/caching-architecture.md, "Path revalidation on Vercel").

  let flushedKeys = 0;
  // Upstash bills every SCAN round-trip, and a prefix flush is O(total
  // keyspace) rather than O(matching keys) — MATCH filters server-side but the
  // iteration still walks everything. Summing the round-trips here is what
  // makes the cost of a flush visible to whoever runs the post-deploy sweep,
  // without needing Upstash console access.
  let flushScanCommands = 0;
  const flushErrors: string[] = [];
  let quoteCacheInvalidated = false;
  for (const target of flushTargets) {
    if (target === "quotes") {
      quoteCacheInvalidated = await invalidateSharedStockQuotes();
      if (!quoteCacheInvalidated) flushErrors.push("quotes: cache generation update failed");
      continue;
    }
    const prefixes = FLUSH_PREFIXES[target];
    if (!prefixes) continue; // unknown flush name — ignore, keep other work
    // `housing` covers the whole cache:housing: prefix — the drops keys AND the
    // TTL-only overview entries (the admin panel's poisoned-entry clear relies
    // on this being a superset of cache:housing:overview:).
    for (const prefix of prefixes) {
      const result = await deleteCachedByPrefix(prefix);
      flushedKeys += result.deleted;
      flushScanCommands += result.scanIterations;
      flushErrors.push(...result.errors);
    }
  }

  // HTTP stays 200 even when the flush failed: every caller (the Python sync,
  // the publish CLI, the crawl wrappers) treats this endpoint as best-effort and
  // some of them abort a pipeline on a non-2xx. The BODY carries the truth —
  // `revalidated` is false and `flushErrors` names each failing prefix.
  //
  // Why this matters: on 2026-08-21 Upstash hit its monthly command cap and
  // rejected every DEL while still serving reads. The flush silently returned 0,
  // this route answered `revalidated: true`, and the page cache stayed frozen
  // for days with nobody able to see it from the response.
  if (flushErrors.length > 0) {
    console.error("Revalidate: cache flush failed", flushErrors);
  }

  return NextResponse.json({
    revalidated: flushErrors.length === 0,
    tags,
    paths,
    // The per-stock tags are counted, not listed: a routine day names ~800.
    shorts: shortsPlan
      ? narrow && shortsChange.kind === "narrow"
        ? {
            scope: "narrow",
            stocks: stockTags.length,
            dates: shortsChange.change.dates,
          }
        : {
            scope: "broad",
            ...(shortsChange.kind === "broad" ? { reason: shortsChange.reason } : {}),
          }
      : null,
    flushedKeys,
    flushScanCommands,
    flushErrors,
    quoteCacheInvalidated,
    timestamp: Date.now(),
  });
}
