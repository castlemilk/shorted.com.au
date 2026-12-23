/**
 * A direct request for an uplift twin (/uplift/...) gets the site's own
 * not-found page with a 404, as it does on today's site, where no route serves
 * /uplift at all: no header today's 404 lacks (the page's robots meta says
 * noindex). The twin itself is never served and no cookie is written.
 */
import "./helpers/header-keeping-request";

import { NextRequest } from "next/server";

import { resetFlaggrSnapshotCache } from "~/@/lib/flags/flaggr";
import { UI_TWIN_NOT_FOUND_PATH, middleware } from "../middleware";

jest.mock("next-auth/jwt", () => ({ getToken: jest.fn() }));

const DOCUMENT_HEADERS = { accept: "text/html,application/xhtml+xml", "sec-fetch-dest": "document" };
const PAYLOAD_HEADERS = { accept: "*/*", "sec-fetch-dest": "empty" };

function request(path: string, headers: Record<string, string>) {
  return new NextRequest(`https://shorted.com.au${path}`, { headers });
}

function setCookies(response: Response): string[] {
  return (response.headers as unknown as { getSetCookie(): string[] }).getSetCookie();
}

beforeEach(() => {
  resetFlaggrSnapshotCache();
  delete process.env.FLAGGR_API_KEY;
  delete process.env.FLAGGR_SERVICE_ID;
});

describe("a direct request for a twin", () => {
  it("is not a path any route can claim (an _ folder is private in the App Router)", () => {
    expect(UI_TWIN_NOT_FOUND_PATH).toMatch(/^\/_[a-z-]+$/);
    expect(UI_TWIN_NOT_FOUND_PATH.startsWith("/uplift")).toBe(false);
  });

  it.each([
    ["/uplift", DOCUMENT_HEADERS],
    ["/uplift/home", DOCUMENT_HEADERS],
    ["/uplift/home?ui=uplift", DOCUMENT_HEADERS],
    ["/uplift/design-system/controls?tab=a", DOCUMENT_HEADERS],
    ["/uplift/home", PAYLOAD_HEADERS],
  ])("%s renders the not-found page with a 404, never the twin", async (path, headers) => {
    for (const cookie of ["", "shorted-ui=uplift", "shorted-ui-preview=uplift"]) {
      const response = await middleware(request(path, cookie ? { ...headers, cookie } : headers));
      expect(response.status).toBe(404);
      expect(response.headers.get("X-Robots-Tag")).toBeNull();
      const rewrite = new URL(response.headers.get("x-middleware-rewrite")!);
      expect(rewrite.pathname).toBe(UI_TWIN_NOT_FOUND_PATH);
      expect(rewrite.search).toBe("");
      expect(setCookies(response)).toEqual([]);
    }
  });
});
