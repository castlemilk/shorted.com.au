import { type NextRequest, NextResponse } from "next/server";
import type { FlagVisitor } from "~/@/lib/flags/evaluate";
import { isFlagOn } from "~/@/lib/flags/read";
import { UPLIFT_FLAG_KEY, UPLIFT_REWRITE_HEADER } from "./keys";
import { hasUpliftPage, isUpliftPath, upliftPathFor } from "./routes";

interface UpliftOptions {
  /** Who is signed in. Called only when the request carries a session cookie. */
  identify: () => Promise<FlagVisitor>;
  hasSession: boolean;
  defer?: (work: Promise<unknown>) => void;
}

/**
 * Decides, before anything renders, which look a page is served in.
 *
 * Returns `null` when the request should go on as if this did not exist: the path has no
 * uplift version, or the visitor does not get it. In that case nothing is added to the
 * response, no cookie and no header.
 */
export async function upliftResponse(
  request: NextRequest,
  options: UpliftOptions,
): Promise<NextResponse | null> {
  const response = await chosenLook(request, options);
  if (response ?? !request.headers.has(UPLIFT_REWRITE_HEADER)) return response;
  // Only this file may set it: a visitor who sent it would get the uplift at an address whose
  // answer the edge shares.
  return NextResponse.next({ request: { headers: withRewriteHeader(request, false) } });
}

function withRewriteHeader(request: NextRequest, rewritten: boolean): Headers {
  const headers = new Headers(request.headers);
  if (rewritten) headers.set(UPLIFT_REWRITE_HEADER, "1");
  else headers.delete(UPLIFT_REWRITE_HEADER);
  return headers;
}

async function chosenLook(
  request: NextRequest,
  { identify, hasSession, defer }: UpliftOptions,
): Promise<NextResponse | null> {
  const { pathname } = request.nextUrl;

  // The internal tree has no public address. Send the request to a path that does not
  // exist, so it gets the same 404 as any other unknown URL.
  if (isUpliftPath(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/_not-a-page";
    return NextResponse.rewrite(url);
  }

  if (!hasUpliftPage(pathname)) return null;

  // The flag alone decides. There is no address, cookie or header that shows the uplift
  // without it: to see it early, target your own account in Flaggr.
  const visitor = hasSession ? await identify() : {};
  if (!(await isFlagOn(UPLIFT_FLAG_KEY, visitor, defer))) return null;

  const url = request.nextUrl.clone();
  url.pathname = upliftPathFor(pathname);
  const response = NextResponse.rewrite(url, { request: { headers: withRewriteHeader(request, true) } });
  keepOutOfSharedCaches(response);
  response.headers.set("X-Flaggr-Flags", `${UPLIFT_FLAG_KEY}=true`);
  return response;
}

/**
 * Cloudflare shares public pages by URL alone, for up to a day
 * (terraform/modules/cloudflare-edge, and public-documents.js and web-origin-router.js in
 * services/edge-worker). Both looks have the same URL, so an uplift page must never enter
 * those caches: a visitor without the flag would be handed it, and turning the flag off
 * would not take it back. All three refuse a response that carries this header. Vercel does
 * not read it, so the page is still served from its own ISR cache.
 */
export function keepOutOfSharedCaches(response: NextResponse): void {
  response.headers.set("Cloudflare-CDN-Cache-Control", "no-store");
}
