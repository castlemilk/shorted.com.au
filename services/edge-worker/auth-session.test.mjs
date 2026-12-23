import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { hasSessionCookie } from "./auth-session.js";

const SESSION_URL = "https://shorted.com.au/api/auth/session";

test("hasSessionCookie detects standard, secure, and chunked NextAuth/Auth.js session cookies", () => {
  assert.equal(hasSessionCookie(null), false);
  assert.equal(hasSessionCookie(""), false);
  assert.equal(hasSessionCookie("__cf_bm=abc; cf_clearance=def; __Host-authjs.csrf-token=xyz"), false);
  assert.equal(hasSessionCookie("next-auth.session-token=jwt"), true);
  assert.equal(hasSessionCookie("__cf_bm=abc; __Secure-next-auth.session-token=jwt"), true);
  assert.equal(hasSessionCookie("__Secure-next-auth.session-token.0=part0; __Secure-next-auth.session-token.1=part1"), true);
  assert.equal(hasSessionCookie("__Secure-authjs.session-token=jwt"), true);
  assert.equal(hasSessionCookie("authjs.session-token.0=part0"), true);
});

test("short-circuits anonymous GET /api/auth/session at the edge without hitting origin", async (t) => {
  const originCalls = [];
  t.mock.method(globalThis, "fetch", async (req) => {
    originCalls.push(req);
    return new Response("origin", { status: 200 });
  });

  for (const headers of [
    {},
    { cookie: "__cf_bm=edge123; __Host-authjs.csrf-token=tok" },
  ]) {
    const res = await worker.fetch(new Request(SESSION_URL, { headers }));
    assert.equal(res.status, 200);
    assert.equal(await res.text(), "null");
    assert.equal(res.headers.get("content-type"), "application/json");
    assert.equal(res.headers.get("cache-control"), "private, no-cache, no-store");
    assert.equal(res.headers.get("x-shorted-edge-session"), "anon-short-circuit");
  }
  assert.equal(originCalls.length, 0);
});

test("passes signed-in, authorized, non-GET, and other paths through to origin", async (t) => {
  const originCalls = [];
  t.mock.method(globalThis, "fetch", async (req) => {
    originCalls.push(req);
    return new Response('{"user":{"id":"u1"}}', {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });

  const passthroughs = [
    new Request(SESSION_URL, { headers: { cookie: "__Secure-next-auth.session-token=valid-jwt" } }),
    new Request(SESSION_URL, { headers: { cookie: "__cf_bm=x; next-auth.session-token.0=chunk0" } }),
    new Request(SESSION_URL, { headers: { authorization: "Bearer token" } }),
    new Request(SESSION_URL, { method: "POST" }),
    new Request("https://shorted.com.au/api/auth/csrf"),
  ];

  for (const req of passthroughs) {
    const res = await worker.fetch(req);
    assert.equal(res.headers.get("x-shorted-edge-session"), null);
  }
  assert.equal(originCalls.length, passthroughs.length);
});
