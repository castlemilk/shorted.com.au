import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getDailyShortSeries } from "~/app/actions/getDailyShortSeries";
import { BROWSER_READ_RATE_LIMIT, rateLimit } from "~/@/lib/rate-limit";

const CODE_RE = /^[A-Z0-9]{1,6}$/;
const CACHE_SECONDS = 3600;

/**
 * Lightweight edge-cached endpoint returning a stock's full-resolution daily
 * ASIC short-interest series (`[{ date, pct }]`) for client-side historical
 * replay and interactive short-interest backtesting.
 */
export async function GET(request: NextRequest) {
  const rateLimitResult = await rateLimit(request, BROWSER_READ_RATE_LIMIT);
  if (!rateLimitResult.success) {
    return rateLimitResult.response;
  }

  const rawCode = request.nextUrl.searchParams.get("code") ?? "";
  const code = rawCode.trim().toUpperCase();
  if (!CODE_RE.test(code)) {
    return NextResponse.json(
      { error: "Invalid stock code" },
      { status: 400 },
    );
  }

  try {
    const series = await getDailyShortSeries(code);
    const points = series.map((pt) => ({
      date: pt.date,
      pct: pt.pct,
    }));

    return NextResponse.json(
      {
        code,
        count: points.length,
        points,
      },
      {
        status: 200,
        headers: {
          // No stale-while-revalidate: a browser obeys it too, and would draw yesterday's series.
          "Cache-Control": `public, max-age=300, s-maxage=${CACHE_SECONDS}`,
        },
      },
    );
  } catch {
    return NextResponse.json(
      { code, count: 0, points: [] },
      { status: 502 },
    );
  }
}
