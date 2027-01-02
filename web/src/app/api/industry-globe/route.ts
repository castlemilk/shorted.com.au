import { type NextRequest, NextResponse } from "next/server";
import { getIndustryGlobe } from "~/app/actions/industry/getIndustryGlobe";
import { BROWSER_READ_RATE_LIMIT, rateLimit } from "~/@/lib/rate-limit";

// Never at build time, where there is no API to read. getIndustryGlobe holds the answer.
export const dynamic = "force-dynamic";
/** The first read of a new report packs 800 companies, several seconds' work, and the default is 15. */
export const maxDuration = 60;

/**
 * The industry globe's companies and where each one sits. The Industries page asks for it only
 * when the globe comes near the screen, so that the page itself carries none of it.
 */
export async function GET(request: NextRequest) {
  const limited = await rateLimit(request, BROWSER_READ_RATE_LIMIT);
  if (!limited.success) return limited.response;
  try {
    return NextResponse.json(await getIndustryGlobe(), {
      // No stale-while-revalidate: a browser obeys it too, and would draw yesterday's report.
      headers: { "Cache-Control": "public, max-age=300, s-maxage=3600" },
    });
  } catch (error) {
    console.warn("industry globe: the read failed", error);
    return NextResponse.json({ error: "unavailable" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
