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

test("sitemap uses the requested deployment and rejects an empty child", async () => {
  const children = ["shorts", "news", "housing", "market"];
  const index = "<sitemapindex>" + children.map((child) =>
    `<sitemap><loc>https://shorted.com.au/sitemap-${child}.xml</loc></sitemap>`).join("") + "</sitemapindex>";
  const fetchSitemap = (emptyMarket) => ({
    get: async (target, options) => {
      assert.equal(options.maxRedirects, 0);
      const url = new URL(target);
      assert.equal(url.origin, app);
      if (url.pathname === "/sitemap.xml") return response(index);
      const name = url.pathname.split("-")[1].split(".")[0];
      const urls = emptyMarket && name === "market" ? "" : Array.from(
        { length: 700 }, (_, i) => `<url><loc>${app}/${name}/B${i}</loc></url>`,
      ).join("");
      return response("<urlset>" + urls + "</urlset>");
    },
  });
  await checkSitemap(fetchSitemap(false), app);
  await assert.rejects(checkSitemap(fetchSitemap(true), app), /sitemap-market.xml is empty/);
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
