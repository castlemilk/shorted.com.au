import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getCachedStockCommunitySummary } from "~/@/lib/community/community-summary-cache";
import { COMMUNITY_PUBLIC_READ_CACHE_CONTROL } from "~/@/lib/community/community-activity-cache";
import {
  COMMUNITY_PUBLIC_READ_FALLBACK_CACHE_CONTROL,
  emptyCommunitySummary,
  isFirestoreReadUnavailable,
  warnCommunityReadFallback,
} from "~/@/lib/community/public-read-fallback";

const STOCK_CODE_PATTERN = /^[A-Z0-9]{1,4}$/;
const MAX_CODES = 10;

export async function GET(request: NextRequest) {
  const rawCodes = request.nextUrl.searchParams.get("codes") ?? "";
  const codes = Array.from(
    new Set(
      rawCodes
        .split(",")
        .map((c) => c.trim().toUpperCase())
        .filter((c) => STOCK_CODE_PATTERN.test(c)),
    ),
  ).slice(0, MAX_CODES);

  if (codes.length === 0) {
    return NextResponse.json(
      { summaries: [] },
      { headers: { "Cache-Control": COMMUNITY_PUBLIC_READ_CACHE_CONTROL } },
    );
  }

  let usedFallback = false;

  const summaries = await Promise.all(
    codes.map(async (stockCode) => {
      try {
        const summary = await getCachedStockCommunitySummary(stockCode);
        return { stockCode, summary };
      } catch (error) {
        if (isFirestoreReadUnavailable(error)) {
          usedFallback = true;
          warnCommunityReadFallback({
            route: "summaries",
            stockCode,
            error,
          });
        }
        return { stockCode, summary: emptyCommunitySummary(stockCode) };
      }
    }),
  );

  return NextResponse.json(
    { summaries },
    {
      headers: {
        "Cache-Control": usedFallback
          ? COMMUNITY_PUBLIC_READ_FALLBACK_CACHE_CONTROL
          : COMMUNITY_PUBLIC_READ_CACHE_CONTROL,
      },
    },
  );
}
