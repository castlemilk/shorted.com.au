import { type NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import isrShellPages from "~/config/isr-shell-pages.json";
import { isCacheWarmAuthorized } from "~/@/lib/cache-warm-auth";
import { isrShellPageRoute } from "~/@/lib/isr-shell-page-route";
import { revalidateUpliftTwin } from "~/@/lib/uplift/revalidate";
import { resolveWarmOrigin } from "~/@/lib/warm-origin";

export const maxDuration = 150;
export const dynamic = "force-dynamic";

const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
const SHELL_MARKER = 'data-isr-shell="empty"';
// Nine at a time: the shell list (25 pages today) reads in three batches of nine.
// The price-drops page's 60 s allowance makes the worst case 60 + 30 + 30 = 120 s,
// under this handler's 150 s maxDuration and the 145 s its release callers allow.
const CONCURRENCY = 9;

// High-traffic ASIC shorts ISR hubs warmed immediately after short-data-sync
// busts cache so Googlebot and readers after 11:35 AEDT never wait on cold renders.
const SHORTS_WARM_PAGES = [
  "/",
  "/top",
  "/battlegrounds",
  "/statistics",
  "/pulse",
  "/reports",
  "/scans",
  "/screener",
  "/market",
  "/market-moves",
  "/industry",
  "/industry-intelligence",
  "/press",
] as const;

// Builds deliberately skip live data and prerender empty shells. A deployment
// explicitly invalidates and primes them. The scheduled repair (every six
// hours, web/vercel.json) only invalidates confirmed shells, leaving healthy ISR
// entries to their own TTL/data events. It is a backstop for a failed prime:
// every shell page caps a runtime empty render at 60 s (bailOnEmptyRender,
// pinned by isr-shell-pages.test.ts).
//
// `mode=shorts` is invoked by short-data-sync right after /api/revalidate busts
// ASIC shorts caches: it warms the primary shorts hubs directly against the
// Vercel deployment origin (bypassing Cloudflare challenges).
export async function GET(request: NextRequest) {
  if (!isCacheWarmAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const mode = request.nextUrl.searchParams.get("mode") ?? "repair";
  if (mode !== "repair" && mode !== "deploy" && mode !== "shorts") {
    return NextResponse.json(
      { error: "mode must be repair, deploy, or shorts" },
      { status: 400 },
    );
  }

  // Direct deployment origin avoids Cloudflare challenges. Existing deployment
  // protection credentials stay server-side and are only sent to this origin.
  const origin = resolveWarmOrigin(request);
  const headers: Record<string, string> = { "User-Agent": BROWSER_UA };
  if (process.env.VERCEL_URL && process.env.VERCEL_AUTOMATION_BYPASS_SECRET) {
    headers["x-vercel-protection-bypass"] = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  }
  const start = Date.now();
  // Next commits revalidatePath after this handler returns. Invalidation and
  // priming must be separate HTTP requests; a self-fetch here cannot observe
  // an invalidation queued by this request.
  if (mode === "deploy") {
    // Untyped parent paths such as /housing expire their descendants on Vercel.
    // Page-typed route patterns refresh only the shell pages being primed.
    for (const path of new Set(isrShellPages.map(isrShellPageRoute))) {
      revalidatePath(path, "page");
      revalidateUpliftTwin(path);
    }
    return NextResponse.json({
      success: false,
      invalidated: true,
      pending: true,
      mode,
      paths: isrShellPages,
      message: "Build shells invalidated; call repair after this response to prime them",
    }, { headers: { "Cache-Control": "no-store" } });
  }
  if (!origin) {
    return NextResponse.json(
      { success: false, mode, error: "Unable to resolve safe warm origin" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
  const results: Record<string, {
    success: boolean;
    action: "checked" | "repair-pending";
    ms: number;
    error?: string;
  }> = {};

  async function readPage(path: string): Promise<boolean> {
    const response = await fetch(`${origin}${path}`, {
      headers,
      cache: "no-store",
      redirect: "error",
      // Price drops has a 60s cold-render allowance. Across three batches the
      // maximum read budget is 60 + 30 + 30 seconds, below this handler's cap.
      signal: AbortSignal.timeout(path === "/price-drops" ? 60_000 : 30_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.text()).includes(SHELL_MARKER);
  }

  const targetPages: readonly string[] =
    mode === "shorts" ? SHORTS_WARM_PAGES : isrShellPages;

  for (let offset = 0; offset < targetPages.length; offset += CONCURRENCY) {
    await Promise.all(targetPages.slice(offset, offset + CONCURRENCY).map(async (path) => {
      const pageStart = Date.now();
      let action: "checked" | "repair-pending" = "checked";
      try {
        const shell = await readPage(path);
        if (shell) {
          revalidatePath(isrShellPageRoute(path), "page");
          revalidateUpliftTwin(isrShellPageRoute(path));
          action = "repair-pending";
        }
        results[path] = {
          success: !shell,
          action,
          ms: Date.now() - pageStart,
        };
      } catch (error) {
        results[path] = {
          success: false,
          action,
          ms: Date.now() - pageStart,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    }));
  }

  const successCount = Object.values(results).filter((result) => result.success).length;
  const success = successCount === targetPages.length;
  const pending = Object.values(results).some((result) => result.action === "repair-pending");
  const failed = Object.values(results).some((result) => result.error);
  return NextResponse.json({
    success,
    pending,
    mode,
    message: `Ready ${successCount}/${targetPages.length} static pages`,
    results,
    duration: `${Date.now() - start}ms`,
    timestamp: new Date().toISOString(),
  }, { status: failed ? 503 : pending ? 202 : 200, headers: { "Cache-Control": "no-store" } });
}
