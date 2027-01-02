import { type NextRequest, NextResponse } from "next/server";
import { isCacheWarmAuthorized } from "~/@/lib/cache-warm-auth";
import { resolveWarmOrigin } from "~/@/lib/warm-origin";

/**
 * ISR page warming endpoint.
 *
 * Makes self-referential fetch() calls to critical pages, which populates
 * the Vercel edge CDN cache (ISR). This eliminates cold hits after deploys.
 *
 * Called by the post-deploy script (scripts/warm-pages-after-deploy.sh), by hand.
 * No Vercel Cron schedule calls it (web/vercel.json).
 *
 * Authorized by isCacheWarmAuthorized: send REVALIDATION_SECRET as a bearer or
 * CACHE_WARM_SECRET as X-Cache-Warm-Secret. A query-string secret is refused.
 */

// Core pages that should always be warm (includes primary public ISR hubs so
// post-deploy warming eliminates cold SSR misses across all top routes).
const CORE_PAGES = [
  "/",
  "/top",
  "/shorts",
  "/industry",
  "/market",
  "/reports",
  "/screener",
  "/battlegrounds",
  "/statistics",
  "/pulse",
  "/scans",
  "/press",
  "/blog",
  "/about",
];

// High-traffic stock pages (blue chips + most shorted)
const TOP_STOCK_PAGES = [
  "/shorts/BHP",
  "/shorts/CBA",
  "/shorts/CSL",
  "/shorts/NAB",
  "/shorts/WBC",
  "/shorts/ANZ",
  "/shorts/WES",
  "/shorts/MQG",
  "/shorts/WOW",
  "/shorts/TLS",
  "/shorts/RIO",
  "/shorts/FMG",
  "/shorts/GMG",
  "/shorts/TCL",
  "/shorts/WDS",
  "/shorts/NCM",
  "/shorts/ALL",
  "/shorts/COL",
  "/shorts/REA",
  "/shorts/QBE",
];

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!isCacheWarmAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Resolve safe internal origin (Vercel deployment host, standalone loopback, or localhost).
  const origin = resolveWarmOrigin(request);
  if (!origin) {
    return NextResponse.json(
      { success: false, error: "Unable to resolve safe warm origin" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
  const fetchHeaders: Record<string, string> = {
    // Identify warming requests in logs
    "User-Agent": "Shorted-CacheWarmer/1.0",
    // Prevent this request from being served from Next.js internal cache
    "x-no-cache": "1",
  };
  if (process.env.VERCEL_URL && process.env.VERCEL_AUTOMATION_BYPASS_SECRET) {
    fetchHeaders["x-vercel-protection-bypass"] = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  }
  const startTime = Date.now();
  const results: Array<{ path: string; status: number; ms: number; cache?: string }> = [];

  const allPages = [...CORE_PAGES, ...TOP_STOCK_PAGES];

  // Warm pages in batches of 5 to avoid overwhelming the function
  const BATCH_SIZE = 5;
  for (let i = 0; i < allPages.length; i += BATCH_SIZE) {
    const batch = allPages.slice(i, i + BATCH_SIZE);
    const batchResults = await Promise.allSettled(
      batch.map(async (path) => {
        const fetchStart = Date.now();
        try {
          const res = await fetch(`${origin}${path}`, {
            headers: fetchHeaders,
            // Don't follow redirects — just warm the exact path
            redirect: "manual",
          });
          return {
            path,
            status: res.status,
            ms: Date.now() - fetchStart,
            cache: res.headers.get("x-vercel-cache") ?? res.headers.get("x-nextjs-cache") ?? undefined,
          };
        } catch (error) {
          return {
            path,
            status: 0,
            ms: Date.now() - fetchStart,
            error: error instanceof Error ? error.message : String(error),
          };
        }
      }),
    );

    for (const result of batchResults) {
      if (result.status === "fulfilled") {
        results.push(result.value);
      }
    }
  }

  const duration = Date.now() - startTime;
  const succeeded = results.filter((r) => r.status === 200).length;

  return NextResponse.json(
    {
      success: true,
      message: `Warmed ${succeeded}/${allPages.length} pages in ${duration}ms`,
      pages: results,
      duration: `${duration}ms`,
      timestamp: new Date().toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
