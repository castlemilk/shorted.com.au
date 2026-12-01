import assert from "node:assert/strict";
import { test } from "node:test";
import { checkApiEdge, checkSitemap, pageScenarios } from "../../web/e2e/helpers/release-smoke-checks.mjs";

const app = "https://preview.example";
const api = "https://api.example";
const response = (body, headers = {}) => ({
  status: () => 200,
  headers: () => headers,
  text: async () => body,
});

test("industry intelligence requires real data, ranking, and alert text", () => {
  const industry = pageScenarios.find(({ path }) => path === "/industry-intelligence");
  const shell = "Industry Intelligence Top Shorts In This Industry Industry ranking Create daily alert";
  const matches = (text) => industry.requiredText.every((pattern) => pattern.test(text));
  assert.equal(matches(shell + " Other"), false);
  assert.equal(matches("Industry Intelligence Materials"), false);
  assert.equal(matches(shell + " Materials"), true);
});

const sitemapChildren = ["core", "shorts", "reports", "housing", "politicians", "ownership"];
const sitemapHeaders = { "X-Shorted-Testing-Bypass": "test-placeholder" };

function sitemapRequest({ children = sitemapChildren, indexOrigin = "https://shorted.com.au", empty, privatePath, stockLoc } = {}) {
  const index = "<sitemapindex>" + children.map((child) =>
    `<sitemap><loc>${indexOrigin}/sitemap-${child}.xml</loc></sitemap>`).join("") + "</sitemapindex>";
  return {
    get: async (target, options) => {
      assert.equal(options.maxRedirects, 0);
      const url = new URL(target);
      assert.equal(url.origin, app);
      assert.equal(options.headers, sitemapHeaders);
      if (url.pathname === "/sitemap.xml") return response(index);
      const name = url.pathname.split("-")[1].split(".")[0];
      const urls = name === empty ? [] : Array.from(
        { length: 700 }, (_, i) => name === "shorts" && stockLoc
          ? stockLoc(i)
          : `https://shorted.com.au/${name}/B${i}`,
      );
      if (privatePath && name === "core") {
        urls.push(`https://shorted.com.au${privatePath}`);
      }
      return response("<urlset>" + urls.map((loc) => `<url><loc>${loc}</loc></url>`).join("") + "</urlset>");
    },
  };
}

test("sitemap uses the requested deployment and rejects an empty child", async () => {
  await checkSitemap(sitemapRequest(), app, sitemapHeaders);
  await assert.rejects(checkSitemap(sitemapRequest({ empty: "housing" }), app, sitemapHeaders), /sitemap-housing.xml is empty/);
});

test("sitemap requires each intended child exactly once", async () => {
  const missing = sitemapChildren.filter((name) => name !== "ownership");
  for (const fixture of [
    { children: missing },
    { children: [...missing, "reports"] },
    { children: [...missing, "market"] },
    { indexOrigin: "https://other.example" },
    { indexOrigin: "https://test:sample-credential@shorted.com.au" },
  ]) {
    await assert.rejects(checkSitemap(sitemapRequest(fixture), app, sitemapHeaders), (error) => {
      assert.match(error.message, /intended child sitemap/);
      assert.doesNotMatch(error.message, /sample-credential/);
      return true;
    });
  }
});

test("sitemap rejects foreign and noncanonical stock URLs without printing their values", async () => {
  const sample = "sample-credential";
  for (const stockLoc of [
    (i) => `https://other.example/shorts/B${i}`,
    () => "not-a-url",
    (i) => `${app}/shorts/B${i}`,
    (i) => `https://shorted.com.au/shorts/B${i}?token=${sample}`,
    (i) => `https://shorted.com.au/shorts/B${i}#${sample}`,
    (i) => `https://test:${sample}@shorted.com.au/shorts/B${i}`,
  ]) {
    await assert.rejects(checkSitemap(sitemapRequest({ stockLoc }), app, sitemapHeaders), (error) => {
      assert.match(error.message, /sitemap-shorts.xml advertises a noncanonical page URL/);
      assert.doesNotMatch(error.message, new RegExp(sample));
      return true;
    });
  }
});

test("sitemap rejects private portfolio and account paths", async () => {
  for (const privatePath of ["/portfolio", "/portfolio/settings", "/%70ortfolio", "/account", "/billing/portal", "/developer"]) {
    await assert.rejects(checkSitemap(sitemapRequest({ privatePath }), app, sitemapHeaders), /private or account URL/);
  }
  await checkSitemap(sitemapRequest({ privatePath: "/portfolio-guide" }), app, sitemapHeaders);
});

test("API edge check rejects a challenge and empty application data", async () => {
  const request = (challenge, empty) => ({
    get: async (url, options) => {
      assert.equal(options.maxRedirects, 0);
      assert.equal(url, api + "/health");
      return response("healthy", challenge ? { "cf-mitigated": "challenge" } : {});
    },
    post: async (url, options) => {
      assert.equal(options.maxRedirects, 0);
      if (url.endsWith("/GetStockData")) {
        assert.deepEqual(options.data, { productCode: "BHP" });
        return response(JSON.stringify({ productCode: "BHP", points: empty ? [] : [1] }));
      }
      assert.match(url, /GetTopShorts$/);
      assert.deepEqual(options.data, { limit: 7 });
      return response('{"timeSeries":[1]}');
    },
  });
  await checkApiEdge(request(false, false), api);
  await assert.rejects(checkApiEdge(request(true, false), api), /was challenged/);
  await assert.rejects(checkApiEdge(request(false, true), api), /should return points/);
});
