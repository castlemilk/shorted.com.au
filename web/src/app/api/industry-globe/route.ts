import { type NextRequest, NextResponse } from "next/server";
import { getIndustryGlobe } from "~/app/actions/industry/getIndustryGlobe";
import { isFlagOnForMember } from "~/@/lib/flags/member";
import { BROWSER_READ_RATE_LIMIT, rateLimit } from "~/@/lib/rate-limit";
import { UPLIFT_FLAG_KEY } from "~/@/lib/uplift/keys";
import { keepOutOfSharedCaches } from "~/@/lib/uplift/middleware";

// Never at build time, where there is no API to read. getIndustryGlobe holds the answer.
export const dynamic = "force-dynamic";
/** The first read of a new report packs 800 companies, several seconds' work, and the default is 15. */
export const maxDuration = 60;

/** Who asks decides the answer, so only their own browser may hold it. */
function answer(body: unknown, status: number, cache: string): NextResponse {
  const response = NextResponse.json(body, {
    status,
    headers: { "Cache-Control": cache },
  });
  keepOutOfSharedCaches(response);
  return response;
}

/**
 * The industry globe's companies and where each one sits. The Industries page asks for it only
 * when the globe comes near the screen, so that the page itself carries none of it. It belongs
 * to the uplift: without the flag it is not found, and nothing is read.
 */
export async function GET(request: NextRequest) {
  const limited = await rateLimit(request, BROWSER_READ_RATE_LIMIT);
  if (!limited.success) return limited.response;
  if (!(await isFlagOnForMember(UPLIFT_FLAG_KEY).catch(() => false))) {
    return answer({ error: "not found" }, 404, "private, no-store");
  }
  try {
    return answer(await getIndustryGlobe(), 200, "private, max-age=300");
  } catch (error) {
    console.warn("industry globe: the read failed", error);
    return answer({ error: "unavailable" }, 502, "private, no-store");
  }
}
