/** @jest-environment node */
import { resolveWarmOrigin } from "../warm-origin";

function req(url: string) {
  return { nextUrl: new URL(url) };
}

describe("resolveWarmOrigin", () => {
  it("resolves valid Vercel deployment hosts over HTTPS", () => {
    expect(
      resolveWarmOrigin(req("https://shorted.com.au/api/warm-pages"), {
        VERCEL: "1",
        VERCEL_URL: "shorted-abc123.vercel.app",
      }),
    ).toBe("https://shorted-abc123.vercel.app");
  });

  it("rejects malformed or non-vercel VERCEL_URL values", () => {
    expect(
      resolveWarmOrigin(req("http://localhost/api/warm-pages"), {
        VERCEL_URL: "evil.example.com",
      }),
    ).toBeNull();
    expect(
      resolveWarmOrigin(req("http://localhost/api/warm-pages"), {
        VERCEL_URL: "preview.vercel.app:8443",
      }),
    ).toBeNull();
  });

  it("uses local HTTP loopback on standalone container servers (DeepHost)", () => {
    expect(
      resolveWarmOrigin(req("https://0.0.0.0:8080/api/warm-pages"), {
        HOSTNAME: "0.0.0.0",
        PORT: "8080",
      }),
    ).toBe("http://127.0.0.1:8080");
    expect(
      resolveWarmOrigin(
        req("https://gamma-systems-pty-ltd-shorted-web.apps.deephost.benebsworth.com/api/static-pages/warm-cache"),
        {
          HOSTNAME: "0.0.0.0",
          PORT: "8080",
        },
      ),
    ).toBe("http://127.0.0.1:8080");
  });

  it("falls back to loopback request origin in local dev/tests", () => {
    expect(resolveWarmOrigin(req("http://localhost:3000/api/warm-pages"), {})).toBe(
      "http://localhost:3000",
    );
    expect(resolveWarmOrigin(req("http://127.0.0.1:3000/api/warm-pages"), {})).toBe(
      "http://127.0.0.1:3000",
    );
  });

  it("fails closed for untrusted request hosts without Vercel or standalone container env", () => {
    expect(resolveWarmOrigin(req("https://untrusted.example/api/warm-pages"), {})).toBeNull();
    expect(
      resolveWarmOrigin(req("https://untrusted.example/api/warm-pages"), {
        VERCEL: "1",
        HOSTNAME: "0.0.0.0",
        PORT: "8080",
      }),
    ).toBeNull();
  });
});
