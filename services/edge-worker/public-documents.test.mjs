import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { resetPublicDocumentsDeepHostBreaker } from "./public-documents.js";
import { signFlaggrTargetCookie } from "./auth-session.js";

const base = "https://shorted.com.au";
const page = (path, options = {}) => new Request(base + path, {
  ...options, headers: { accept: "text/html", ...options.headers },
});
const body = (marker) => '<html><main data-public-document="' + marker + '">Public map</main></html>';
const publicHeaders = { "content-type": "text/html", "cache-control": "public, max-age=0, must-revalidate",
  "x-vercel-cache": "HIT", vary: "rsc, next-router-state-tree, accept-encoding" };

function harness(t, origin, bindings = {}) {
  const objects = new Map();
  const calls = [];
  const events = [];
  const reasons = [];
  const pending = [];
  const cache = { match: async key => objects.get(key.url)?.clone(),
    put: async (key, response) => objects.set(key.url, response) };
  const previous = Object.getOwnPropertyDescriptor(globalThis, "caches");
  Object.defineProperty(globalThis, "caches", { configurable: true, value: { open: async () => cache } });
  t.after(() => previous ? Object.defineProperty(globalThis, "caches", previous) : delete globalThis.caches);
  t.mock.method(globalThis, "fetch", async request => { calls.push(request); return origin(request); });
  return { calls, events, reasons, objects, async run(request) {
    const result = await worker.fetch(request, { ...bindings, DOCUMENT_CACHE: { writeDataPoint: x => {
      events.push(x.blobs[0]);
      reasons.push(x.blobs[1]);
    } } },
      { waitUntil: work => pending.push(work) });
    await Promise.all(pending);
    return result;
  } };
}

test("two client views share one anonymous origin GET per public document", async t => {
  const h = harness(t, r => new Response(body(r.url.includes("/housing/") ? "housing-state-v1" : "ownership-connections-v1"), {
    headers: { ...publicHeaders, age: "21100", "x-vercel-id": "origin-request-id" },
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

test("production forwarding metadata allows anonymous fills without forwarding visitor identity", async t => {
  const h = harness(t, () => new Response(body("housing-state-v1"), { headers: publicHeaders }));
  for (const [ip, expected] of [["192.0.2.4", "MISS"], ["2001:db8::2", "HIT"]]) {
    const response = await h.run(page("/housing/nsw?overlays=schools", {
      headers: { "cf-connecting-ip": ip, "x-real-ip": ip, "cf-ipcountry": "AU", "x-forwarded-proto": "https", "cf-int-accept-image": "avif,webp" },
    }));
    assert.equal(response.headers.get("x-shorted-document-cache"), expected);
  }
  assert.equal(h.calls.length, 1);
  assert.deepEqual([...h.calls[0].headers.keys()], ["accept", "user-agent"]);
});

test("routine browser reload headers reuse a warm map while explicit no-store reaches origin", async t => {
  const h = harness(t, () => new Response(body("housing-state-v1"), { headers: publicHeaders }));
  await h.run(page("/housing/nsw"));
  for (const directive of [{ pragma: "no-cache" }, { "cache-control": "max-age=0" }, { "cache-control": "no-cache" }]) {
    const request = page("/housing/nsw", { headers: { "cf-int-accept-image": "webp", ...directive } });
    const response = await h.run(request);
    assert.equal(response.headers.get("x-shorted-document-cache"), "HIT");
  }
  assert.equal(h.calls.length, 1);

  const noStore = page("/housing/nsw", { headers: { "cf-int-accept-image": "webp", "cache-control": "no-store" } });
  const bypass = await h.run(noStore);
  assert.equal(bypass.headers.get("x-shorted-document-cache"), null);
  assert.equal(h.calls.at(-1), noStore);
  assert.equal(h.reasons.at(-1), "cache-directive");
});

test("Cloudflare-only cookies share an anonymous fill and mixed cookies keep their original request", async t => {
  const h = harness(t, () => new Response(body("housing-state-v1"), { headers: publicHeaders }));
  for (const [cookie, outcome] of [["__cf_bm=one", "MISS"], ["cf_clearance=two; __cf_bm=three", "HIT"]]) {
    assert.equal((await h.run(page("/housing/vic?sal=1", { headers: { cookie } })))
      .headers.get("x-shorted-document-cache"), outcome);
  }
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].headers.has("cookie"), false);
  for (const cookie of ["cf_clearance=a; session=private", "__cf_bm=a, session=private", "cf_clearance=", "CF_CLEARANCE=a"]) {
    const input = page("/housing/vic", { headers: { cookie } });
    assert.equal((await h.run(input)).headers.get("x-shorted-document-cache"), null);
    assert.equal(h.calls.at(-1), input);
    assert.equal(h.reasons.at(-1), "credentials");
  }
});

test("private, routing, cache-control and unknown variants reach origin even with a warm cache", async t => {
  const h = harness(t, () => new Response(body("housing-state-v1"), { headers: publicHeaders }));
  await h.run(page("/housing/vic"));
  const options = [
    { headers: { cookie: "session=fixture" } }, { headers: { authorization: "Bearer test" } },
    { headers: { "x-real-ip": "192.0.2.1" } },
    { headers: { "x-real-ip": "192.0.2.1", "cf-connecting-ip": "192.0.2.2" } },
    { headers: { rsc: "1" } }, { headers: { "next-action": "fixture" } },
    { headers: { "x-vercel-protection-bypass": "fixture" } }, { headers: { range: "bytes=0-9" } },
    { headers: { "if-none-match": '"x"' } }, { headers: { "cache-control": "no-store" } },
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
    "large": { html: body("housing-state-v1") + "x".repeat(4 * 1024 * 1024) },
    "error": { status: 503 }, "redirect": { status: 307 },
  })) await t.test(reason, async t => {
    const h = harness(t, r => r.url.endsWith("/nsw") ?
      new Response(options.html ?? body("housing-state-v1"), { status: options.status ?? 200,
        headers: { ...publicHeaders, ...options.headers } }) : new Response("original view"));
    for (const sal of ["a", "b"]) {
      const res = await h.run(page("/housing/nsw?sal=" + sal));
      assert.equal(await res.text(), "original view");
      assert.equal(res.headers.get("cloudflare-cdn-cache-control"), "no-store");
      assert.equal(res.headers.get("cdn-cache-control"), "no-store");
    }
    assert.equal(h.calls.length, 3);
    assert.equal(h.objects.get(base + "/housing/nsw").status, 204);
    assert.deepEqual(h.events, ["unpublished", "unpublished"]);
    assert.deepEqual(h.reasons, [options.html ? "document" : "headers", "cooldown"]);
  });
});

test("a cold location imports the shared bytes without renewing the origin freshness", async t => {
  const storage = new Map();
  const kv = {
    get: async key => storage.get(key),
    put: async (key, value, options) => {
      assert.equal(options.expirationTtl, 600);
      storage.set(key, value);
    },
  };
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const h = harness(t, () => new Response(body("ownership-connections-v1"), {
    headers: { ...publicHeaders, age: "21000" },
  }), { PUBLIC_DOCUMENTS: kv });
  const path = "/ownership/connections";
  const first = await h.run(page(path + "?sel=one"));
  const expected = await first.text();
  assert.equal(storage.size, 1);
  h.objects.clear();
  now += 300000;
  const shared = await h.run(page(path + "?sel=two"));
  assert.equal(shared.headers.get("x-shorted-document-cache"), "KV");
  assert.equal(await shared.text(), expected);
  assert.equal(h.objects.get(base + path).headers.get("cache-control"), "public, max-age=300");
  assert.equal((await h.run(page(path))).headers.get("x-shorted-document-cache"), "HIT");
  assert.equal(h.calls.length, 1);
  h.objects.clear();
  const privateView = page(path, { headers: { cookie: "session=fixture" } });
  await h.run(privateView);
  assert.equal(h.calls.at(-1), privateView);
  now += 300001;
  assert.equal((await h.run(page(path))).headers.get("x-shorted-document-cache"), "MISS");
  assert.deepEqual(h.events, ["miss", "kv-hit", "hit", "bypass", "miss"]);
});

test("modern browser client hints and privacy headers share cached map documents", async t => {
  const h = harness(t, () => new Response(body("housing-state-v1"), { headers: publicHeaders }));
  const first = await h.run(page("/housing/nsw?sal=10001", {
    headers: {
      dnt: "1",
      "sec-gpc": "1",
      "sec-ch-ua-arch": '"arm"',
      "sec-ch-ua-full-version-list": '"Chromium";v="136.0.0.0"',
      "cf-ew-via": "15",
    },
  }));
  const second = await h.run(page("/housing/nsw?sal=10002", {
    headers: {
      "sec-gpc": "1",
      "sec-ch-ua-model": '""',
      "accept-ch": "sec-ch-ua-platform-version",
    },
  }));
  assert.equal(first.headers.get("x-shorted-document-cache"), "MISS");
  assert.equal(second.headers.get("x-shorted-document-cache"), "HIT");
  assert.equal(h.calls.length, 1);

  for (const denied of [
    { "x-forwarded-host": "evil.example" },
    { "x-shorted-testing-bypass": "secret" },
    { "x-prerender-revalidate": "token" },
  ]) {
    const req = page("/housing/nsw", { headers: denied });
    const res = await h.run(req);
    assert.equal(res.headers.get("x-shorted-document-cache"), null);
    assert.equal(h.calls.at(-1), req);
  }
});

test("a KV outage falls through to a real origin fill and keeps the local hit", async t => {
  const failing = async () => { throw Error("KV unavailable"); };
  const h = harness(t, () => new Response(body("housing-state-v1"), { headers: publicHeaders }),
    { PUBLIC_DOCUMENTS: { get: failing, put: failing } });
  assert.equal((await h.run(page("/housing/wa"))).headers.get("x-shorted-document-cache"), "MISS");
  assert.equal((await h.run(page("/housing/wa"))).headers.get("x-shorted-document-cache"), "HIT");
  assert.equal(h.calls.length, 1);
  assert.equal(h.events.filter(x => x === "kv-error").length, 2);
});

test("ownership connections shares cache across unescaped GICS ampersand fragments and UTM params", async t => {
  const h = harness(t, () => new Response(body("ownership-connections-v1"), { headers: publicHeaders }));
  const first = await h.run(page("/ownership/connections?sector=Banks"));
  assert.equal(first.headers.get("x-shorted-document-cache"), "MISS");
  for (const query of [
    "?+Services=&+Components=&sector=Health+Care+Equipment+&sel=connection:index_manager%3ETelecommunication+Services",
    "?sector=Materials&utm_source=google&utm_medium=organic",
  ]) {
    const res = await h.run(page("/ownership/connections" + query));
    assert.equal(res.headers.get("x-shorted-document-cache"), "HIT", query);
  }
  assert.equal(h.calls.length, 1);
  // Unknown non-empty params still bypass.
  const unknown = page("/ownership/connections?unknown=1");
  assert.equal((await h.run(unknown)).headers.get("x-shorted-document-cache"), null);
  assert.equal(h.reasons.at(-1), "other-query");
});

test("expanded static ISR hubs cache across filter params, emit Server-Timing, and honour 24h TTL on /top", async t => {
  const routes = [
    { path: "/", query: "?utm_source=google", marker: "home-v1", age: "7200", sMaxAge: 86400, vercelCache: "HIT" },
    { path: "/housing/calculators", query: "?price=950000&state=VIC", marker: "housing-calculators-v1", age: "600", sMaxAge: 3600, vercelCache: "REVALIDATED" },
    { path: "/calculators", query: "?tab=squeeze&code=BHP", marker: "calculators-v1", age: "600", sMaxAge: 3600, vercelCache: "HIT" },
    { path: "/ownership/notices", query: "?holder=vanguard&since=2026-01-01", marker: "ownership-notices-v1", age: "600", sMaxAge: 3600, vercelCache: "HIT" },
    { path: "/housing", query: "?state=vic&view=map", marker: "housing-hub-v1", age: "600", sMaxAge: 21600, vercelCache: "MISS" },
    { path: "/ownership", query: "?window=91&sector=Materials&lens=short", marker: "ownership-hub-v1", age: "600", sMaxAge: 3600, vercelCache: "HIT" },
    { path: "/ownership/stocks", query: "?industry=Materials&sort=holders&dir=desc", marker: "ownership-stocks-v1", age: "600", sMaxAge: 3600, vercelCache: "HIT" },
    { path: "/ownership/notices", query: "?kind=index_manager&event=ceased&cursor=abc", marker: "ownership-notices-v1", age: "600", sMaxAge: 3600, vercelCache: "HIT" },
    { path: "/ownership/changes", query: "?tab=funds&fund=asx%3AVAS&from=2026-01-01", marker: "ownership-changes-v1", age: "600", sMaxAge: 3600, vercelCache: "HIT" },
    { path: "/ownership/funds", query: "?type=super&view=holdings&manager=vanguard", marker: "ownership-funds-v1", age: "600", sMaxAge: 3600, vercelCache: "HIT" },
    { path: "/politicians/compare", query: "?a=albanese&b=dutton", marker: "politicians-compare-v1", age: "600", sMaxAge: 3600, vercelCache: "PRERENDER" },
    { path: "/politicians/gifts", query: "?theme=lounges&q=qantas", marker: "politicians-gifts-v1", age: "600", sMaxAge: 3600, vercelCache: "HIT" },
    { path: "/strategies/short-backtest", query: "?code=PLS&period=1y", marker: "short-backtest-v1", age: "600", sMaxAge: 3600, vercelCache: "PRERENDER" },
    { path: "/top", query: "?period=3m&limit=50", marker: "top-shorts-v1", age: "7200", sMaxAge: 86400, vercelCache: "HIT" },
  ];
  for (const r of routes) {
    const headers = {
      ...publicHeaders,
      "x-vercel-cache": r.vercelCache,
      "cache-control": `public, s-maxage=${r.sMaxAge}, stale-while-revalidate=60`,
      age: r.age,
    };
    const h = harness(t, () => new Response(body(r.marker), { headers }));
    const first = await h.run(page(r.path, { headers: { accept: "text/html;q=0.9, application/xhtml+xml;q=0.8" } }));
    assert.equal(first.headers.get("x-shorted-document-cache"), "MISS", r.path);
    assert.match(first.headers.get("server-timing") ?? "", /^doc;desc="MISS", total;dur=\d+$/, r.path);

    const second = await h.run(page(r.path + r.query, { headers: { accept: "text/html;q=0.9,*/*;q=0.8" } }));
    assert.equal(second.headers.get("x-shorted-document-cache"), "HIT", r.path + r.query);
    assert.match(second.headers.get("server-timing") ?? "", /^doc;desc="HIT", total;dur=\d+$/, r.path);
    assert.equal(h.calls.length, 1, r.path);
  }
});

test("crawlers and monitors sending Accept */* or no Accept header reuse cached public HTML while non-HTML bypasses", async t => {
  const h = harness(t, () => new Response(body("home-v1"), { headers: publicHeaders }));
  const first = await h.run(page("/"));
  assert.equal(first.headers.get("x-shorted-document-cache"), "MISS");

  // Accept: */* (e.g. UptimeMonitor, facebookexternalhit, Sogou) and omitted Accept hit cache.
  const wildcard = await h.run(new Request(base + "/", { headers: { accept: "*/*" } }));
  assert.equal(wildcard.headers.get("x-shorted-document-cache"), "HIT");
  const omitted = await h.run(new Request(base + "/"));
  assert.equal(omitted.headers.get("x-shorted-document-cache"), "HIT");
  assert.equal(h.calls.length, 1);

  // Explicit non-HTML Accept headers still bypass.
  for (const accept of ["application/json", "text/x-component", "text/x-component, */*"]) {
    const req = new Request(base + "/", { headers: { accept } });
    const res = await h.run(req);
    assert.equal(res.headers.get("x-shorted-document-cache"), null, accept);
    assert.equal(h.reasons.at(-1), "representation", accept);
  }
});

test("caches /ownership/traders/asx/:code and /ownership/funds/:fund across client filter queries and canonicalizes casing/encoding", async t => {
  // 1. /ownership/traders/asx/:code deduplicates lowercase/uppercase codes and ?director=...
  const hTraders = harness(t, () => new Response(body("ownership-trader-asx-v1"), {
    headers: { ...publicHeaders, "cache-control": "public, s-maxage=21600, stale-while-revalidate=60" },
  }));
  const t1 = await hTraders.run(page("/ownership/traders/asx/hzr?director=danielle+lee"));
  const t2 = await hTraders.run(page("/ownership/traders/asx/HZR?director=other+person"));
  assert.equal(t1.headers.get("x-shorted-document-cache"), "MISS");
  assert.equal(t2.headers.get("x-shorted-document-cache"), "HIT");
  assert.equal(hTraders.calls.length, 1);
  assert.equal(hTraders.calls[0].url, base + "/ownership/traders/asx/HZR");

  // Subpaths like /holders pass through untouched
  const holders = await hTraders.run(page("/ownership/traders/asx/HZR/holders"));
  assert.equal(holders.headers.get("x-shorted-document-cache"), null);
  assert.equal(hTraders.calls.length, 2);

  // 2. /ownership/funds/:fund merges literal ':' and '%3A' and shares across ?focus, ?tab, ?view, ?from, ?sel
  const hFunds = harness(t, () => new Response(body("ownership-fund-detail-v1"), {
    headers: { ...publicHeaders, "cache-control": "public, s-maxage=86400, stale-while-revalidate=60" },
  }));
  const f1 = await hFunds.run(page("/ownership/funds/asx:VHY?focus=Banks&tab=portfolio"));
  const f2 = await hFunds.run(page("/ownership/funds/asx%3AVHY?from=2026-12-16&sel=holding%3Aasx%3ABHP&view=holdings"));
  assert.equal(f1.headers.get("x-shorted-document-cache"), "MISS");
  assert.equal(f2.headers.get("x-shorted-document-cache"), "HIT");
  assert.equal(hFunds.calls.length, 1);
  assert.equal(hFunds.calls[0].url, base + "/ownership/funds/asx%3AVHY");

  // Super option fund keys with encoded slashes & spaces also cache cleanly
  const s1 = await hFunds.run(page("/ownership/funds/australiansuper%2FBalanced?tab=changes&from=2026-06-30"));
  const s2 = await hFunds.run(page("/ownership/funds/australiansuper%2FBalanced?focus=Banks"));
  assert.equal(s1.headers.get("x-shorted-document-cache"), "MISS");
  assert.equal(s2.headers.get("x-shorted-document-cache"), "HIT");
  assert.equal(hFunds.calls.length, 2);
});

test("fills public documents from DeepHost standalone s-maxage HTML when flag is enabled and falls back to Vercel on 502", async t => {
  const deephostEnv = {
    DEEPHOST_WEB_ORIGIN: "https://deephost.test",
    WEB_DEEPHOST_PRIMARY_ENABLED: "true",
  };
  let failDeephost = false;
  const seenUrls = [];
  const h = harness(t, (req) => {
    const url = typeof req === "string" ? req : req.url;
    seenUrls.push(url);
    if (url.startsWith("https://deephost.test/")) {
      if (failDeephost) return new Response("bad gateway", { status: 502 });
      return new Response(body("housing-hub-v1"), {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "s-maxage=21600, stale-while-revalidate=31514400",
          "x-nextjs-cache": "HIT",
        },
      });
    }
    return new Response(body("housing-hub-v1"), {
      status: 200,
      headers: { ...publicHeaders },
    });
  }, deephostEnv);

  const r1 = await h.run(page("/housing?state=nsw"));
  assert.equal(r1.headers.get("x-shorted-document-cache"), "MISS");
  assert.equal(seenUrls[0], "https://deephost.test/housing");
  const r2 = await h.run(page("/housing?state=vic"));
  assert.equal(r2.headers.get("x-shorted-document-cache"), "HIT");
  assert.equal(seenUrls.length, 1);

  // On DeepHost 502, transparently fall back to Vercel without breaking the page.
  h.objects.clear();
  failDeephost = true;
  const r3 = await h.run(page("/housing?state=qld"));
  assert.equal(r3.status, 200);
  assert.equal(r3.headers.get("x-shorted-document-cache"), "MISS");
  assert.equal(seenUrls[1], "https://deephost.test/housing");
  assert.equal(seenUrls[2], "https://shorted.com.au/housing");
});

test("routes targeted signed-in user (ben.ebsworth@gmail.com) on / to DeepHost while keeping anonymous on Vercel", async t => {
  const secret = "fgr_pubdoc_test_secret";
  const benCookie = await signFlaggrTargetCookie(
    { email: "ben.ebsworth@gmail.com", userId: "JhKP8T9HoITH07eNBs4BOidsszP2" },
    secret,
  );
  const env = {
    DEEPHOST_WEB_ORIGIN: "https://deephost.test",
    FLAGGR_API_KEY: secret,
    FLAGGR_SERVICE_ID: "service-1792895635757",
    FLAGGR_ENVIRONMENT: "production",
    FLAGGR_API_URL: "https://flaggr.test",
    WEB_DEEPHOST_FLAGGR_KEY: "shorted-web-deephost-primary",
  };
  const seen = [];
  const h = harness(t, (req) => {
    const url = typeof req === "string" ? req : req.url;
    seen.push(url);
    if (url.startsWith("https://flaggr.test/api/sdk/v1/flags")) {
      return new Response(
        JSON.stringify({
          flags: [
            {
              key: "shorted-web-deephost-primary",
              enabled: true,
              defaultValue: false,
              overrides: [{ identifiers: ["ben.ebsworth@gmail.com"], value: true, priority: 10 }],
              targeting: [],
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.startsWith("https://deephost.test/")) {
      return new Response("<html>DeepHost Home for Ben</html>", { status: 200, headers: { "content-type": "text/html" } });
    }
    return new Response(body("home-v1"), { status: 200, headers: { ...publicHeaders } });
  }, env);

  // Signed-in Ben bypasses shared cache and routes directly to DeepHost.
  const benRes = await h.run(page("/", {
    headers: { cookie: `__Secure-next-auth.session-token=enc; shorted_flaggr_target=${benCookie}` },
  }));
  assert.equal(await benRes.text(), "<html>DeepHost Home for Ben</html>");
  assert.equal(benRes.headers.get("x-shorted-web-origin"), "deephost");
  assert.ok(seen.includes("https://deephost.test/"));

  // Anonymous visitor stays on Vercel.
  const anonRes = await h.run(page("/"));
  assert.equal(anonRes.headers.get("x-shorted-document-cache"), "MISS");
  assert.equal(anonRes.headers.get("x-shorted-web-origin"), "vercel");
  assert.ok(seen.includes("https://shorted.com.au/"));
});

test("caches large (~2.8 MiB) /ownership public HTML under the 4 MiB cap", async t => {
  const bigOwnershipHtml = body("ownership-hub-v1").replace("</body>", "<!--" + "a".repeat(2_800_000) + "--></body>");
  const h = harness(t, () => new Response(bigOwnershipHtml, {
    headers: { ...publicHeaders, "cache-control": "public, s-maxage=21600, stale-while-revalidate=60" },
  }));
  const r1 = await h.run(page("/ownership"));
  const r2 = await h.run(page("/ownership?window=91"));
  assert.equal(r1.headers.get("x-shorted-document-cache"), "MISS");
  assert.equal(r2.headers.get("x-shorted-document-cache"), "HIT");
  assert.equal(h.calls.length, 1);
});

test("caches DeepHost STALE public HTML in local PoP with a 55s cap (skipping KV)", async t => {
  resetPublicDocumentsDeepHostBreaker();
  const h = harness(t, () => new Response(body("ownership-hub-v1"), {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, s-maxage=21600, stale-while-revalidate=60",
      "x-nextjs-cache": "STALE",
    },
  }), {
    DEEPHOST_WEB_ORIGIN: "https://deephost.test",
    WEB_DEEPHOST_PRIMARY_ENABLED: "true",
  });
  const r1 = await h.run(page("/ownership"));
  const r2 = await h.run(page("/ownership?window=91"));
  assert.equal(r1.headers.get("x-shorted-document-cache"), "MISS");
  assert.equal(r2.headers.get("x-shorted-document-cache"), "HIT");
  assert.equal(h.objects.get(base + "/ownership").headers.get("cache-control"), "public, max-age=55");
  assert.equal(h.calls.length, 1);
});

test("trips DeepHost circuit breaker after 3 consecutive failures and skips DeepHost during cooldown", async t => {
  resetPublicDocumentsDeepHostBreaker();
  t.after(() => resetPublicDocumentsDeepHostBreaker());
  const seen = [];
  const h = harness(t, (req) => {
    const url = typeof req === "string" ? req : req.url;
    seen.push(url);
    if (url.startsWith("https://deephost.test/")) {
      return new Response("upstream down", { status: 503 });
    }
    return new Response(body("housing-hub-v1"), { status: 200, headers: { ...publicHeaders } });
  }, {
    DEEPHOST_WEB_ORIGIN: "https://deephost.test",
    WEB_DEEPHOST_PRIMARY_ENABLED: "true",
  });

  // 3 consecutive DeepHost failures fall back to Vercel and open the breaker.
  for (let i = 0; i < 3; i += 1) {
    h.objects.clear();
    const res = await h.run(page("/housing", { headers: { cookie: "session=signed-in" } }));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-shorted-web-origin"), "vercel-fallback");
  }
  const dhCallsBeforeOpen = seen.filter(u => u.startsWith("https://deephost.test/")).length;
  assert.equal(dhCallsBeforeOpen, 3);

  // 4th request goes straight to Vercel without touching DeepHost.
  const openRes = await h.run(page("/housing", { headers: { cookie: "session=signed-in" } }));
  assert.equal(openRes.status, 200);
  assert.equal(openRes.headers.get("x-shorted-web-origin"), "vercel-circuit-open");
  assert.equal(seen.filter(u => u.startsWith("https://deephost.test/")).length, 3);
});
