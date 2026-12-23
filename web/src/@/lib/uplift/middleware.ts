import { type NextRequest, NextResponse } from "next/server";
import { readBooleanFlag, type FlagIdentity } from "./flaggr";
import {
  UPLIFT_CLASSIC_VALUE,
  UPLIFT_FLAG_KEY,
  UPLIFT_PREVIEW_COOKIE,
  UPLIFT_PREVIEW_MAX_AGE,
  UPLIFT_PREVIEW_PARAM,
  UPLIFT_PREVIEW_VALUE,
  UPLIFT_RESET_VALUE,
  UPLIFT_REWRITE_HEADER,
} from "./preview";
import { hasUpliftPage, isUpliftPath, upliftPathFor } from "./routes";

interface UpliftOptions {
  /** Who is signed in. Called only when the request carries a session cookie. */
  identify: () => Promise<FlagIdentity>;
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

  const choice = request.nextUrl.searchParams.get(UPLIFT_PREVIEW_PARAM);
  if (
    choice === UPLIFT_PREVIEW_VALUE ||
    choice === UPLIFT_CLASSIC_VALUE ||
    choice === UPLIFT_RESET_VALUE
  ) {
    return rememberChoice(request, choice);
  }

  const remembered = request.cookies.get(UPLIFT_PREVIEW_COOKIE)?.value;
  if (remembered === UPLIFT_CLASSIC_VALUE) return null;
  const previewing = remembered === UPLIFT_PREVIEW_VALUE;
  if (!previewing) {
    const identity = hasSession ? await identify() : {};
    if (!(await readBooleanFlag(UPLIFT_FLAG_KEY, identity, defer))) return null;
  }

  const url = request.nextUrl.clone();
  url.pathname = upliftPathFor(pathname);
  const response = NextResponse.rewrite(url, { request: { headers: withRewriteHeader(request, true) } });
  keepOutOfSharedCaches(response);
  response.headers.set("X-Flaggr-Flags", `${UPLIFT_FLAG_KEY}=true`);
  if (previewing) response.headers.set("X-Robots-Tag", "noindex");
  return response;
}

function rememberChoice(request: NextRequest, choice: string): NextResponse {
  const url = request.nextUrl.clone();
  url.searchParams.delete(UPLIFT_PREVIEW_PARAM);
  const response = NextResponse.redirect(url, 307);
  if (choice === UPLIFT_RESET_VALUE) {
    response.cookies.delete(UPLIFT_PREVIEW_COOKIE);
  } else {
    response.cookies.set(UPLIFT_PREVIEW_COOKIE, choice, {
      httpOnly: true,
      maxAge: UPLIFT_PREVIEW_MAX_AGE,
      path: "/",
      sameSite: "lax",
      secure: request.nextUrl.protocol === "https:",
    });
  }
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("X-Robots-Tag", "noindex");
  return response;
}

/**
 * Cloudflare shares public pages by URL alone, for up to a day
 * (terraform/modules/cloudflare-edge, services/edge-worker/public-documents.js). Both looks
 * have the same URL, so an uplift page must never enter those caches: a visitor without the
 * flag would be handed it, and turning the flag off would not take it back. Both layers
 * refuse a response that carries this header. Vercel does not read it, so the page is still
 * served from its own ISR cache.
 */
function keepOutOfSharedCaches(response: NextResponse): void {
  response.headers.set("Cloudflare-CDN-Cache-Control", "no-store");
}
