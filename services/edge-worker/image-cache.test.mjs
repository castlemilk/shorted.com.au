import assert from "node:assert/strict";
import { test } from "node:test";
import worker, { parseImageRequest } from "./image-cache.js";

const BASE = "https://shorted.com.au";
const LOGO = "https%3A%2F%2Fstorage.googleapis.com%2Fshorted-company-logos-prod%2Flogos-normalized%2FBHP.png%3Fv%3D2026-12";

function harness(t, origin, extraEnv = {}) {
  const store = new Map();
  const calls = [];
  const events = [];
  const pending = [];
  const cache = {
    match: async (key) => store.get(key.url)?.clone(),
    put: async (key, resp) => store.set(key.url, resp),
  };
  const prev = Object.getOwnPropertyDescriptor(globalThis, "caches");
  Object.defineProperty(globalThis, "caches", { configurable: true, value: { open: async () => cache } });
  t.after(() => (prev ? Object.defineProperty(globalThis, "caches", prev) : delete globalThis.caches));
  t.mock.method(globalThis, "fetch", async (req, init) => {
    calls.push({ req, init });
    return origin(req, init);
  });
  return {
    store,
    calls,
    events,
    async run(req) {
      const res = await worker.fetch(
        req,
        {
          IMAGE_CACHE: {
            writeDataPoint: (dp) => events.push({ host: dp.indexes[0], outcome: dp.blobs[0], fmt: dp.blobs[1], w: dp.blobs[2] }),
          },
          ...extraEnv,
        },
        { waitUntil: (p) => pending.push(p) },
      );
      await Promise.all(pending);
      return res;
    },
  };
}

test("parseImageRequest canonicalizes reordered params and partitions webp vs orig", () => {
  const reqA = new Request(`${BASE}/_next/image?url=${LOGO}&w=64&q=75`, {
    headers: { accept: "image/avif,image/webp,image/apng,*/*;q=0.8" },
  });
  const reqB = new Request(`https://www.shorted.com.au/_next/image?q=75&w=64&url=${LOGO}`, {
    headers: { accept: "image/webp,*/*" },
  });
  const reqOrig = new Request(`${BASE}/_next/image?url=${LOGO}&w=64&q=75`, {
    headers: { accept: "*/*" },
  });

  const a = parseImageRequest(reqA, new URL(reqA.url));
  const b = parseImageRequest(reqB, new URL(reqB.url));
  const o = parseImageRequest(reqOrig, new URL(reqOrig.url));

  assert.equal(a.fmt, "webp");
  assert.equal(a.cacheKeyUrl, b.cacheKeyUrl);
  assert.equal(o.fmt, "orig");
  assert.notEqual(a.cacheKeyUrl, o.cacheKeyUrl);

  // Rejects unknown query params or non-numeric width
  const bad = new Request(`${BASE}/_next/image?url=${LOGO}&w=64&extra=1`);
  assert.equal(parseImageRequest(bad, new URL(bad.url)), null);
});

test("caches both webp and non-webp images separately, shares across reordered queries & Accept headers, and strips cookies on fill", async (t) => {
  const webpBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46]);
  const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
  const h = harness(t, (req) => {
    const isWebp = (req.headers.get("accept") ?? "").includes("image/webp");
    return new Response(isWebp ? webpBytes : jpegBytes, {
      status: 200,
      headers: {
        "content-type": isWebp ? "image/webp" : "image/jpeg",
        "cache-control": "public, max-age=2678400, must-revalidate",
        vary: "Accept",
        "x-vercel-id": "syd1::123",
      },
    });
  });

  // 1. Chrome WebP miss
  const r1 = await h.run(new Request(`${BASE}/_next/image?url=${LOGO}&w=64&q=75`, {
    headers: { accept: "image/avif,image/webp,*/*;q=0.8", cookie: "session=secret" },
  }));
  assert.equal(r1.headers.get("x-shorted-image-cache"), "MISS");
  assert.equal(r1.headers.get("content-type"), "image/webp");
  assert.equal(r1.headers.get("vary"), "Accept");
  assert.equal(r1.headers.get("x-vercel-id"), null);
  assert.match(r1.headers.get("server-timing") ?? "", /^img;desc="MISS", fmt;desc="webp", total;dur=\d+$/);
  assert.deepEqual(new Uint8Array(await r1.arrayBuffer()), webpBytes);
  assert.equal(h.calls[0].req.headers.has("cookie"), false);
  assert.equal(h.calls[0].init?.cf?.cacheEverything, true);

  // 2. Reordered query + different WebP Accept string hits the exact same cache entry
  const r2 = await h.run(new Request(`${BASE}/_next/image?q=75&w=64&url=${LOGO}`, {
    headers: { accept: "image/webp" },
  }));
  assert.equal(r2.headers.get("x-shorted-image-cache"), "HIT");
  assert.match(r2.headers.get("server-timing") ?? "", /^img;desc="HIT", fmt;desc="webp"/);
  assert.deepEqual(new Uint8Array(await r2.arrayBuffer()), webpBytes);
  assert.equal(h.calls.length, 1);

  // 3. Googlebot-Image (no image/webp) gets its own orig JPEG partition and caches cleanly
  // without passing cf.cacheEverything on the unpartitioned origin URL
  const r3 = await h.run(new Request(`${BASE}/_next/image?url=${LOGO}&w=64&q=75`, {
    headers: { accept: "*/*", "user-agent": "Googlebot-Image/1.0" },
  }));
  assert.equal(r3.headers.get("x-shorted-image-cache"), "MISS");
  assert.equal(r3.headers.get("content-type"), "image/jpeg");
  assert.deepEqual(new Uint8Array(await r3.arrayBuffer()), jpegBytes);
  assert.equal(h.calls.length, 2);
  assert.equal(h.calls[1].init, undefined);

  const r4 = await h.run(new Request(`${BASE}/_next/image?q=75&url=${LOGO}&w=64`, {
    headers: { accept: "image/jpeg,image/png,*/*" },
  }));
  assert.equal(r4.headers.get("x-shorted-image-cache"), "HIT");
  assert.equal(r4.headers.get("content-type"), "image/jpeg");
  assert.deepEqual(new Uint8Array(await r4.arrayBuffer()), jpegBytes);
  assert.equal(h.calls.length, 2);

  // 4. HEAD against warm cache serves 200 HIT with empty body
  const headHit = await h.run(new Request(`${BASE}/_next/image?url=${LOGO}&w=64&q=75`, {
    method: "HEAD",
    headers: { accept: "image/webp" },
  }));
  assert.equal(headHit.headers.get("x-shorted-image-cache"), "HIT");
  assert.equal((await headHit.arrayBuffer()).byteLength, 0);
  assert.equal(h.calls.length, 2);
});

test("never caches non-200, non-image, or webp-in-orig-partition responses", async (t) => {
  for (const [label, status, headers, accept] of [
    ["400", 400, { "content-type": "text/plain" }, "image/webp"],
    ["502", 502, { "content-type": "text/html" }, "image/webp"],
    ["set-cookie", 200, { "content-type": "image/webp", "set-cookie": "a=1" }, "image/webp"],
    ["private", 200, { "content-type": "image/webp", "cache-control": "private" }, "image/webp"],
    ["webp-in-orig", 200, { "content-type": "image/webp" }, "*/*"],
  ]) {
    const h = harness(t, () => new Response("body", { status, headers }));
    const res = await h.run(new Request(`${BASE}/_next/image?url=${LOGO}&w=64&q=75`, {
      headers: { accept },
    }));
    assert.equal(res.headers.get("x-shorted-image-cache"), "BYPASS", label);
    assert.equal(h.store.size, 0, label);
  }
});

test("collapses news publisher srcset widths to a single canonical 640px/q65 entry while preserving logo widths", async (t) => {
  const newsThumb = encodeURIComponent("https://kalkinemedia.com/storage/uploads/thumbnail/example.jpg");
  const webpBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46]);
  const h = harness(t, () => new Response(webpBytes, {
    status: 200,
    headers: { "content-type": "image/webp", "cache-control": "public, max-age=2678400" },
  }));

  const first = await h.run(new Request(`${BASE}/_next/image?url=${newsThumb}&w=1920&q=75`, {
    headers: { accept: "image/webp,*/*" },
  }));
  assert.equal(first.headers.get("x-shorted-image-cache"), "MISS");
  assert.match(h.calls[0].req.url, /w=640&q=65$/);

  for (const w of ["256", "640", "828", "1080", "1200", "2048"]) {
    const hit = await h.run(new Request(`${BASE}/_next/image?url=${newsThumb}&w=${w}&q=65`, {
      headers: { accept: "image/webp,*/*" },
    }));
    assert.equal(hit.headers.get("x-shorted-image-cache"), "HIT", `w=${w}`);
  }
  assert.equal(h.calls.length, 1);

  // Company logos on storage.googleapis.com keep their exact requested width and quality
  const logoReq = new Request(`${BASE}/_next/image?url=${LOGO}&w=48&q=75`, {
    headers: { accept: "image/webp,*/*" },
  });
  const parsedLogo = parseImageRequest(logoReq, new URL(logoReq.url));
  assert.equal(parsedLogo.w, "48");
  assert.equal(parsedLogo.q, "75");
});

test("fills /_next/image from DeepHost when primary flag is enabled and falls back to Vercel on 502", async (t) => {
  const webpBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46]);
  let failDeephost = false;
  const seen = [];
  const h = harness(t, (req) => {
    const url = typeof req === "string" ? req : req.url;
    seen.push(url);
    if (url.startsWith("https://deephost.test/")) {
      if (failDeephost) return new Response("bad gateway", { status: 502 });
      return new Response(webpBytes, {
        status: 200,
        headers: { "content-type": "image/webp", "cache-control": "public, max-age=2678400" },
      });
    }
    return new Response(webpBytes, {
      status: 200,
      headers: { "content-type": "image/webp", "cache-control": "public, max-age=2678400" },
    });
  }, { DEEPHOST_WEB_ORIGIN: "https://deephost.test", WEB_DEEPHOST_PRIMARY_ENABLED: "true" });

  const r1 = await h.run(new Request(`${BASE}/_next/image?url=${LOGO}&w=64&q=75`, {
    headers: { accept: "image/webp,*/*" },
  }));
  assert.equal(r1.headers.get("x-shorted-image-cache"), "MISS");
  assert.match(seen[0], /^https:\/\/deephost\.test\/_next\/image\?/);

  const r2 = await h.run(new Request(`${BASE}/_next/image?url=${LOGO}&w=64&q=75`, {
    headers: { accept: "image/webp,*/*" },
  }));
  assert.equal(r2.headers.get("x-shorted-image-cache"), "HIT");
  assert.equal(seen.length, 1);

  h.store.clear();
  failDeephost = true;
  const r3 = await h.run(new Request(`${BASE}/_next/image?url=${LOGO}&w=64&q=75`, {
    headers: { accept: "image/webp,*/*" },
  }));
  assert.equal(r3.status, 200);
  assert.equal(r3.headers.get("x-shorted-image-cache"), "MISS");
  assert.match(seen[1], /^https:\/\/deephost\.test\/_next\/image\?/);
  assert.match(seen[2], /^https:\/\/shorted\.com\.au\/_next\/image\?/);
});
