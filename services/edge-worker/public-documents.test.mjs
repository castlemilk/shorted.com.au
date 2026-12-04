import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./public-documents.js";

const base = "https://shorted.com.au";
const page = (path, options = {}) => new Request(base + path, {
  ...options, headers: { accept: "text/html", ...options.headers },
});
const body = (marker) => '<html><main data-public-document="' + marker + '">Public map</main></html>';
const publicHeaders = { "content-type": "text/html", "cache-control": "public, max-age=0, must-revalidate",
  "x-vercel-cache": "HIT", vary: "rsc, next-router-state-tree, accept-encoding" };

function harness(t, origin) {
  const objects = new Map();
  const calls = [];
  const events = [];
  const pending = [];
  const cache = { match: async key => objects.get(key.url)?.clone(),
    put: async (key, response) => objects.set(key.url, response) };
  const previous = Object.getOwnPropertyDescriptor(globalThis, "caches");
  Object.defineProperty(globalThis, "caches", { configurable: true, value: { open: async () => cache } });
  t.after(() => previous ? Object.defineProperty(globalThis, "caches", previous) : delete globalThis.caches);
  t.mock.method(globalThis, "fetch", async request => { calls.push(request); return origin(request); });
  return { calls, events, objects, async run(request) {
    const result = await worker.fetch(request, { DOCUMENT_CACHE: { writeDataPoint: x => events.push(x.blobs[0]) } },
      { waitUntil: work => pending.push(work) });
    await Promise.all(pending);
    return result;
  } };
}

test("two client views share one anonymous origin GET per public document", async t => {
  const h = harness(t, r => new Response(body(r.url.includes("/housing/") ? "housing-state-v1" : "ownership-connections-v1"), {
    headers: { ...publicHeaders, age: "3100", "x-vercel-id": "origin-request-id" },
  }));
  for (const [path, first, second] of [
    ["/housing/nsw", "?sal=10001", "?sal=10002&overlays=schools"],
    ["/ownership/connections", "?sel=one", "?sector=Materials&sel=two"],
  ]) {
    const miss = await h.run(page(path + first));
    const hit = await h.run(page(path + second));
    assert.equal(miss.headers.get("x-shorted-document-cache"), "MISS");
    assert.equal(hit.headers.get("x-shorted-document-cache"), "HIT");
    assert.equal(await miss.text(), await hit.text());
    assert.equal(hit.headers.get("vary"), publicHeaders.vary);
    assert.equal(hit.headers.get("x-vercel-id"), null);
    assert.match(hit.headers.get("cache-control"), /private/);
  }
  assert.deepEqual(h.calls.map(r => r.url), [base + "/housing/nsw", base + "/ownership/connections"]);
  assert.deepEqual(h.events, ["miss", "hit", "miss", "hit"]);
  assert.equal(h.objects.get(base + "/ownership/connections").headers.get("cache-control"), "public, max-age=500");
});

test("private, routing, cache-control and unknown variants reach origin even with a warm cache", async t => {
  const h = harness(t, () => new Response(body("housing-state-v1"), { headers: publicHeaders }));
  await h.run(page("/housing/vic"));
  const options = [
    { headers: { cookie: "session=fixture" } }, { headers: { authorization: "Bearer test" } },
    { headers: { rsc: "1" } }, { headers: { "next-action": "fixture" } },
    { headers: { "x-vercel-protection-bypass": "fixture" } }, { headers: { range: "bytes=0-9" } },
    { headers: { "if-none-match": '"x"' } }, { headers: { "cache-control": "no-cache" } },
    { headers: { accept: "text/x-component" } }, { method: "HEAD" }, { method: "POST" },
  ];
  for (const input of [
    ...options.map(o => page("/housing/vic", o)), page("/housing/vic?_rsc=1"),
    page("/housing/vic?unknown=2"), page("/housing/vic/council"), page("/housing/unknown"),
    page("/api/auth/session"), page("/housing/vic?sector=x"),
  ]) {
    const result = await h.run(input);
    assert.equal(h.calls.at(-1), input);
    assert.equal(result.headers.get("x-shorted-document-cache"), null);
  }
});

test("declined publication returns the original request and suppresses repeat fill attempts", async t => {
  for (const [reason, options] of Object.entries({
    "private": { headers: { "cache-control": "private" } },
    "CDN opt-out": { headers: { "cloudflare-cdn-cache-control": "no-store" } },
    "cookie": { headers: { "set-cookie": "session=fixture" } },
    "changed vary": { headers: { vary: "User-Agent" } },
    "stale": { headers: { "x-vercel-cache": "STALE" } },
    "aged": { headers: { age: "90000" } },
    "challenge": { html: body("housing-state-v1").replace("</html>", "<script>window.__CF$cv$params={}</script></html>") },
    "shell": { html: '<html><main data-isr-shell="empty"></main></html>' },
    "wrong data": { html: body("ownership-connections-v1") },
    "nonce": { headers: { "content-security-policy": "script-src 'nonce-123'" } },
    "large": { html: body("housing-state-v1") + "x".repeat(2 * 1024 * 1024) },
    "error": { status: 503 }, "redirect": { status: 307 },
  })) await t.test(reason, async t => {
    const h = harness(t, r => r.url.endsWith("/nsw") ?
      new Response(options.html ?? body("housing-state-v1"), { status: options.status ?? 200,
        headers: { ...publicHeaders, ...options.headers } }) : new Response("original view"));
    for (const sal of ["a", "b"]) assert.equal(await (await h.run(page("/housing/nsw?sal=" + sal))).text(), "original view");
    assert.equal(h.calls.length, 3);
    assert.equal(h.objects.get(base + "/housing/nsw").status, 204);
    assert.deepEqual(h.events, ["unpublished", "unpublished"]);
  });
});
