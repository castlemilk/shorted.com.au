import { type NextRequest, NextResponse } from "next/server";
import { isFlagOnForMember } from "~/@/lib/flags/member";
import { BROWSER_READ_RATE_LIMIT, rateLimit } from "~/@/lib/rate-limit";
import { UPLIFT_FLAG_KEY } from "./keys";
import { keepOutOfSharedCaches } from "./middleware";

/** Who asks decides the answer, so only their own browser may hold it. */
function answer(body: unknown, status: number, cache: string): NextResponse {
  const response = NextResponse.json(body, { status, headers: { "Cache-Control": cache } });
  keepOutOfSharedCaches(response);
  return response;
}

/**
 * Answers a request for data that only an uplift page draws. Without the flag it is not found,
 * and nothing is read: the middleware keeps the pages back, but an address under /api is open to
 * anyone who knows it. A flag or a session that cannot be read counts as off.
 */
export async function upliftAnswer(request: NextRequest, name: string, read: () => Promise<unknown>) {
  const limited = await rateLimit(request, BROWSER_READ_RATE_LIMIT);
  if (!limited.success) return limited.response;
  if (!(await isFlagOnForMember(UPLIFT_FLAG_KEY).catch(() => false))) {
    return answer({ error: "not found" }, 404, "private, no-store");
  }
  try {
    return answer(await read(), 200, "private, max-age=300");
  } catch (error) {
    console.warn(`${name}: the read failed`, error);
    return answer({ error: "unavailable" }, 502, "private, no-store");
  }
}
