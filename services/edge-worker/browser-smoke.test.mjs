import assert from "node:assert/strict";
import test from "node:test";
import worker from "./worker.js";

test("stock smoke uses the canonical origin URL and never forwards its proof", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const outbound = new Request(input, init);
    requests.push(outbound);
    return new Response("stock page");
  });
  const verifier = "a".repeat(64);
  for (const query of ["?__shorted_browser=" + verifier, "?period=1y", ""]) {
    const response = await worker.fetch(new Request("https://shorted.com.au/shorts/BHP" + query, {
      headers: { "x-shorted-browser-proof": "test-only" },
    }), {}, { waitUntil() {} });
    assert.equal(await response.text(), "stock page");
    const upstream = requests.at(-1);
    assert.equal(new URL(upstream.url).search, query.includes(verifier) ? "" : query);
    assert.equal(upstream.headers.get("x-shorted-browser-proof"), null);
  }
});
