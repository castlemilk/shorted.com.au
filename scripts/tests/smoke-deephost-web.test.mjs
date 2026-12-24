import assert from "node:assert/strict";
import { test } from "node:test";
import { extractStaticAssets, runDeepHostSmoke } from "../smoke-deephost-web.mjs";

test("extractStaticAssets deduplicates CSS and JS chunk URLs from HTML", () => {
  const html = `
    <link rel="stylesheet" href="/_next/static/css/abc123.css"/>
    <script src="/_next/static/chunks/webpack-999.js"></script>
    <script src="/_next/static/chunks/webpack-999.js"></script>
  `;
  assert.deepEqual(extractStaticAssets(html), [
    "/_next/static/css/abc123.css",
    "/_next/static/chunks/webpack-999.js",
  ]);
});

test("smoke test passes when DeepHost HTML, all referenced CSS/JS chunks, cross-origin chunks, OG JPEG, and /_next/image succeed", async () => {
  const dhHtml = `<html><head><link href="/_next/static/css/dh1.css"/><script src="/_next/static/chunks/dh-app.js"></script></head><body>ok</body></html>`;
  const vcHtml = `<html><head><link href="/_next/static/css/vc1.css"/><script src="/_next/static/chunks/vc-app.js"></script></head><body>ok</body></html>`;

  const result = await runDeepHostSmoke({
    deephostOrigin: "https://dh.test",
    vercelOrigin: "https://vc.test",
    canaryEdgeOrigin: "https://edge.test",
    canaryHeader: "ben.ebsworth@gmail.com",
    routes: ["/", "/shorts/BHP"],
    checkCommitParity: true,
    fetchImpl: async (url) => {
      if (url.endsWith("/api/version")) {
        return new Response(JSON.stringify({ gitCommit: "abc1234" }), { status: 200 });
      }
      if (url === "https://dh.test/" || url === "https://dh.test/shorts/BHP") {
        return new Response(dhHtml, { status: 200, headers: { "content-type": "text/html" } });
      }
      if (url === "https://vc.test/") {
        return new Response(vcHtml, { status: 200, headers: { "content-type": "text/html" } });
      }
      if (url.endsWith(".css")) {
        return new Response("body{color:#fff}", { status: 200, headers: { "content-type": "text/css" } });
      }
      if (url.endsWith(".js")) {
        return new Response("console.log(1);", { status: 200, headers: { "content-type": "application/javascript" } });
      }
      if (url.endsWith("/shorts/BHP/opengraph-image")) {
        return new Response(new Uint8Array(6000), { status: 200, headers: { "content-type": "image/jpeg" } });
      }
      if (url.includes("/_next/image?")) {
        return new Response(new Uint8Array(500), { status: 200, headers: { "content-type": "image/webp" } });
      }
      return new Response("not found", { status: 404 });
    },
  });

  assert.equal(result.ok, true, JSON.stringify(result.failures));
  assert.equal(result.summary.deephostAssetsChecked, 2);
  assert.equal(result.summary.crossOriginAssetsChecked, 2);
  assert.equal(result.summary.ogImageOk, true);
  assert.equal(result.summary.nextImageOk, true);
});

test("smoke test catches cross-origin Vercel CSS/JS 404s through canary edge", async () => {
  const dhHtml = `<html><head><link href="/_next/static/css/dh1.css"/></head><body>ok</body></html>`;
  const vcHtml = `<html><head><link href="/_next/static/css/vc-only-hash.css"/></head><body>ok</body></html>`;

  const result = await runDeepHostSmoke({
    deephostOrigin: "https://dh.test",
    vercelOrigin: "https://vc.test",
    canaryEdgeOrigin: "https://edge.test",
    routes: ["/"],
    fetchImpl: async (url) => {
      if (url.endsWith("/api/version")) return new Response(JSON.stringify({ gitCommit: "abc1234" }), { status: 200 });
      if (url === "https://dh.test/") return new Response(dhHtml, { status: 200 });
      if (url === "https://vc.test/") return new Response(vcHtml, { status: 200 });
      if (url === "https://dh.test/_next/static/css/dh1.css") return new Response("body{}", { status: 200, headers: { "content-type": "text/css" } });
      if (url === "https://edge.test/_next/static/css/vc-only-hash.css") return new Response("missing", { status: 404 });
      if (url.endsWith("/shorts/BHP/opengraph-image")) return new Response(new Uint8Array(6000), { status: 200, headers: { "content-type": "image/jpeg" } });
      if (url.includes("/_next/image?")) return new Response(new Uint8Array(500), { status: 200, headers: { "content-type": "image/webp" } });
      return new Response("not found", { status: 404 });
    },
  });

  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.includes("vc-only-hash.css") && f.includes("404")));
});
