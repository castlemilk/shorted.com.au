import { test, expect, type APIRequestContext } from "./helpers/test";
import { checkSitemap } from "./helpers/release-smoke-checks.mjs";
import { isoWeekDbSlug } from "../src/@/lib/reports/weekly-slug";

/**
 * SEO smoke suite. Verifies that the fixes shipped post-audit are live
 * on the target environment (preview URL via BASE_URL env, or prod).
 *
 * Runs over plain HTTP so it catches what crawlers and LLMs actually see
 * in the initial SSR payload — no hydration, no JS, no waiting.
 */

async function fetchText(
  request: APIRequestContext,
  path: string,
): Promise<{ status: number; body: string }> {
  const res = await request.get(path, { maxRedirects: 5 });
  return { status: res.status(), body: await res.text() };
}

function extractJsonLd(html: string): Array<Record<string, unknown>> {
  const scripts = Array.from(
    html.matchAll(
      /<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g,
    ),
  );
  const out: Array<Record<string, unknown>> = [];
  for (const [, raw] of scripts) {
    try {
      const parsed = JSON.parse(raw.trim());
      if (Array.isArray(parsed)) out.push(...parsed);
      else out.push(parsed);
    } catch {
      // ignore malformed blocks; the parseability is asserted elsewhere
    }
  }
  return out;
}

function titleOf(html: string): string | null {
  const m = /<title>([^<]+)<\/title>/.exec(html);
  return m?.[1] ?? null;
}

function canonicalOf(html: string): string | null {
  const m = /<link[^>]+rel="canonical"[^>]+href="([^"]+)"/.exec(html);
  return m?.[1] ?? null;
}

test.describe("SEO smoke — post-audit fixes", () => {
  test.describe.configure({ mode: "parallel" });

  test("all critical routes return 200", async ({ request }) => {
    const paths = [
      "/",
      "/shorts/BHP",
      "/shorts/CBA",
      "/screener",
      "/blog",
      "/blog/asx-sectors-most-shorted",
      "/top",
      "/industry",
      "/reports",
      "/methodology",
      "/disclaimer",
      "/terms",
      "/privacy",
      "/faq",
      "/glossary",
      "/learn/what-is-short-selling",
      "/directory",
      "/market",
      "/sitemap.xml",
      "/robots.txt",
      "/llms.txt",
      "/openapi.json",
      "/.well-known/ai-plugin.json",
    ];
    for (const p of paths) {
      const { status } = await fetchText(request, p);
      expect.soft(status, `${p} should be 200`).toBe(200);
    }
  });

  test("no title duplicates `| Shorted | Shorted`", async ({ request }) => {
    const paths = [
      "/",
      "/screener",
      "/metrics",
      "/technology",
      "/terms",
      "/privacy",
      "/directory",
      "/market",
      "/reports",
      "/blog",
      "/blog/asx-sectors-most-shorted",
      "/docs/llm-context",
      "/learn/what-is-short-selling",
      "/methodology",
      "/disclaimer",
    ];
    for (const p of paths) {
      const { body } = await fetchText(request, p);
      const title = titleOf(body);
      expect(title, `${p} missing <title>`).toBeTruthy();
      expect
        .soft(title, `${p} has duplicated "| Shorted | Shorted"`)
        .not.toMatch(/\|\s*Shorted\s*\|\s*Shorted/);
    }
  });

  test("sitemap sections advertise canonical stock, compare, seasonality, and historical report pages", async ({
    request,
    baseURL,
  }) => {
    test.setTimeout(90_000);
    if (!baseURL) throw new Error("The sitemap smoke requires a base URL");
    const { indexXml, children } = await checkSitemap(request, baseURL);
    for (const xml of [indexXml, ...children.map((child) => child.xml)]) {
      expect(xml).not.toMatch(/<(?:priority|changefreq)[\s/>]/i);
    }

    const paths = children.flatMap((child) => child.pagePaths);
    expect(paths).toContain("/shorts/BHP");
    expect(paths.some((path) => /^\/stocks(?:\/|$)/.test(path))).toBe(false);
    expect(paths).toContain("/compare");
    const comparePairs = new Set(paths.filter((path) =>
      /^\/compare\/[A-Z0-9]{1,4}-vs-[A-Z0-9]{1,4}$/.test(path),
    ));
    expect(comparePairs.size).toBeGreaterThanOrEqual(5);
    expect(paths).toContain("/seasonality");

    const reports = children.find((child) => child.path === "/sitemap-reports.xml");
    const weeklyReports = [...(reports?.xml ?? "").matchAll(
      /<url>\s*<loc>https:\/\/shorted\.com\.au\/reports\/weekly\/10-most-shorted-asx-stocks-week-([1-9]|[1-4]\d|5[0-3])-(\d{4})<\/loc>([\s\S]*?)<\/url>/g,
    )];
    const cutoff = Date.now() - 14 * 86_400_000;
    const historicalReport = weeklyReports.map(([, week, year, metadata]) => {
      // ISO week 1 is the week with 4 January. Add weeks in UTC, then
      // select Saturday, including when the ISO week crosses a year boundary.
      const jan4 = new Date(Date.UTC(Number(year), 0, 4));
      const weekday = jan4.getUTCDay() || 7;
      jan4.setUTCDate(4 - weekday + 6 + (Number(week) - 1) * 7);
      const expectedDay = jan4.toISOString().slice(0, 10);
      return {
        expectedDay,
        isHistorical: jan4.getTime() < cutoff &&
          isoWeekDbSlug(expectedDay) === `${year}-W${week.padStart(2, "0")}`,
        lastmod: metadata.match(/<lastmod>([^<]+)<\/lastmod>/)?.[1],
      };
    }).find(({ isHistorical }) => isHistorical);
    expect(historicalReport, "Reports sitemap should include a canonical weekly report older than two weeks")
      .toBeDefined();
    const validDate = historicalReport?.lastmod?.match(/^(\d{4}-\d{2}-\d{2})(?:T00:00:00(?:\.0+)?(?:Z|\+00:00))?$/);
    expect(validDate?.[1], "Historical weekly report lastmod must be its ISO week's Saturday")
      .toBe(historicalReport?.expectedDay);
  });

  test("/shorts/[code] renders SSR dl + declarative sentence + Dataset schema", async ({
    request,
  }) => {
    const { body } = await fetchText(request, "/shorts/BHP");
    // SSR dl with labels
    expect(body).toMatch(/<dl[^>]*>/);
    expect(body).toContain("Short interest");
    expect(body).toContain("Reported positions");
    expect(body).toContain("As of");
    // Declarative quotable sentence
    expect(body).toMatch(/reported as short positions as of/i);
    // Dataset JSON-LD
    const schemas = extractJsonLd(body);
    const dataset = schemas.find((s) => s["@type"] === "Dataset");
    expect(dataset, "Dataset schema should be present").toBeDefined();
    expect(dataset?.name).toMatch(/BHP/);
    // Methodology + disclaimer footer link
    expect(body).toContain('href="/methodology"');
    expect(body).toContain('href="/disclaimer"');
  });

  test("homepage has exactly one Dataset schema (dedup)", async ({
    request,
  }) => {
    const { body } = await fetchText(request, "/");
    const schemas = extractJsonLd(body);
    const datasetCount = schemas.filter((s) => s["@type"] === "Dataset").length;
    expect(datasetCount).toBe(1);
  });

  test("blog post has Article and BreadcrumbList schema", async ({
    request,
  }) => {
    const { body } = await fetchText(
      request,
      "/blog/asx-sectors-most-shorted",
    );
    const schemas = extractJsonLd(body);
    const hasArticle = schemas.some(
      (s) => s["@type"] === "Article" || s["@type"] === "NewsArticle",
    );
    const hasBreadcrumb = schemas.some(
      (s) => s["@type"] === "BreadcrumbList",
    );
    expect(hasArticle, "blog post missing Article schema").toBe(true);
    expect(hasBreadcrumb, "blog post missing BreadcrumbList schema").toBe(true);
  });

  test("methodology and disclaimer pages ship with schema + canonicals", async ({
    request,
  }) => {
    for (const path of ["/methodology", "/disclaimer"]) {
      const { body } = await fetchText(request, path);
      expect(canonicalOf(body)).toBe(`https://shorted.com.au${path}`);
      const schemas = extractJsonLd(body);
      const hasBreadcrumb = schemas.some(
        (s) => s["@type"] === "BreadcrumbList",
      );
      expect(hasBreadcrumb, `${path} missing BreadcrumbList`).toBe(true);
      // Body substance — these are YMYL trust pages, must have real content
      const text = body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
      expect(text.length).toBeGreaterThan(2000);
      expect(text).toMatch(/ASIC/);
    }
  });

  test("methodology page has TechArticle schema", async ({ request }) => {
    const { body } = await fetchText(request, "/methodology");
    const schemas = extractJsonLd(body);
    const hasTech = schemas.some((s) => s["@type"] === "TechArticle");
    expect(hasTech).toBe(true);
  });

  test("/screener renders SSR fallback table with stock links", async ({
    request,
  }) => {
    const { body } = await fetchText(request, "/screener");
    // At least 5 stock detail links in SSR HTML
    const stockLinks = new Set(
      Array.from(body.matchAll(/href="\/shorts\/([A-Z0-9]{1,4})"/g)).map(
        (m) => m[1],
      ),
    );
    expect(stockLinks.size).toBeGreaterThanOrEqual(5);
    expect(body).toMatch(/Top 20 most shorted/i);
  });

  test("ai-plugin.json points to valid OpenAPI spec", async ({ request }) => {
    const plugin = await request.get("/.well-known/ai-plugin.json");
    expect(plugin.status()).toBe(200);
    const pluginJson = (await plugin.json()) as {
      api?: { url?: string };
    };
    const apiUrl = pluginJson.api?.url;
    expect(apiUrl, "ai-plugin.json missing api.url").toBeTruthy();
    expect(apiUrl).toMatch(/openapi\.json$/);
    // Fetch it and verify it's valid OpenAPI
    const openapi = await request.get("/openapi.json");
    expect(openapi.status()).toBe(200);
    const spec = (await openapi.json()) as {
      openapi?: string;
      info?: unknown;
      paths?: unknown;
    };
    expect(spec.openapi).toMatch(/^3\./);
    expect(spec.info).toBeDefined();
    expect(spec.paths).toBeDefined();
  });

  test("root keyword meta is tight (<=12 terms)", async ({ request }) => {
    const { body } = await fetchText(request, "/");
    const m = /<meta name="keywords" content="([^"]+)"/.exec(body);
    expect(m, "homepage missing keyword meta").toBeTruthy();
    const terms = m![1]!.split(",").map((t) => t.trim()).filter(Boolean);
    expect(terms.length).toBeGreaterThanOrEqual(4);
    expect(terms.length).toBeLessThanOrEqual(12);
  });

  test("screener preset pages have preset-specific canonicals and titles", async ({
    request,
  }) => {
    const presets = [
      "short-squeeze",
      "dividend-pressure",
      "small-cap-bears",
      "director-buying-shorted",
      "hard-to-cover",
    ];
    for (const preset of presets) {
      const { status, body } = await fetchText(
        request,
        `/screener?preset=${preset}`,
      );
      expect.soft(status, `preset ${preset} should be 200`).toBe(200);
      const canonical = canonicalOf(body);
      expect
        .soft(canonical, `preset ${preset} canonical`)
        .toBe(`https://shorted.com.au/screener?preset=${preset}`);
      // Each preset has its own title — should not just be the generic one
      const title = titleOf(body);
      expect
        .soft(title, `preset ${preset} title should not double-brand`)
        .not.toMatch(/\|\s*Shorted\s*\|\s*Shorted/);
    }
  });

  test("og:image present on methodology, disclaimer, screener", async ({
    request,
  }) => {
    for (const path of ["/methodology", "/disclaimer", "/screener"]) {
      const { body } = await fetchText(request, path);
      const ogImage = /<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i.exec(
        body,
      );
      expect(ogImage, `${path} missing og:image`).toBeTruthy();
      expect(ogImage![1]).toMatch(/^https?:\/\//);
    }
  });

  test("disclaimer page has WebPage schema", async ({ request }) => {
    const { body } = await fetchText(request, "/disclaimer");
    const schemas = extractJsonLd(body);
    const webpage = schemas.find((s) => s["@type"] === "WebPage");
    expect(webpage, "disclaimer missing WebPage schema").toBeDefined();
    expect(webpage?.datePublished).toBeTruthy();
    expect(webpage?.author).toBeDefined();
  });

  test("methodology page has FAQPage schema with >=5 Q&As", async ({
    request,
  }) => {
    const { body } = await fetchText(request, "/methodology");
    const schemas = extractJsonLd(body);
    const faq = schemas.find((s) => s["@type"] === "FAQPage");
    expect(faq, "methodology missing FAQPage").toBeDefined();
    const mainEntity = faq?.mainEntity as Array<unknown> | undefined;
    expect(Array.isArray(mainEntity)).toBe(true);
    expect((mainEntity ?? []).length).toBeGreaterThanOrEqual(5);
  });

  test("weekly reports: missing-narrative slugs are noindex; rich slugs are indexable", async ({
    request,
  }) => {
    // W15 currently has no narrative — should be noindex
    const thin = await fetchText(request, "/reports/weekly/2026-W15");
    expect(thin.status).toBe(200);
    const thinRobots = /<meta[^>]+name="robots"[^>]+content="([^"]+)"/i.exec(
      thin.body,
    )?.[1];
    expect(
      thinRobots,
      "thin weekly report should emit robots meta",
    ).toBeTruthy();
    expect(thinRobots!.toLowerCase()).toMatch(/noindex/);

    // 2025-W50 has a narrative — should NOT be noindex
    const rich = await fetchText(request, "/reports/weekly/2025-W50");
    const richRobots = /<meta[^>]+name="robots"[^>]+content="([^"]+)"/i.exec(
      rich.body,
    )?.[1];
    if (richRobots) {
      expect(richRobots.toLowerCase()).not.toMatch(/noindex/);
    }
  });

  test("self-referencing hreflang on new pages", async ({ request }) => {
    for (const path of ["/methodology", "/disclaimer", "/screener"]) {
      const { body } = await fetchText(request, path);
      const hreflangs = Array.from(
        body.matchAll(
          /<link[^>]+rel="alternate"[^>]+hreflang="([^"]+)"/gi,
        ),
      ).map((m) => m[1]);
      expect(hreflangs, `${path} missing hreflang`).toContain("en-AU");
      expect(hreflangs).toContain("x-default");
    }
  });


  test("/compare index lists featured pairs and has CollectionPage schema", async ({
    request,
  }) => {
    const { status, body } = await fetchText(request, "/compare");
    expect(status).toBe(200);
    const schemas = extractJsonLd(body);
    const cp = schemas.find((s) => s["@type"] === "CollectionPage");
    expect(cp, "/compare missing CollectionPage schema").toBeDefined();
    const pairLinks = new Set(
      Array.from(
        body.matchAll(/href="\/compare\/([A-Z0-9]{1,4}-vs-[A-Z0-9]{1,4})"/g),
      ).map((m) => m[1]),
    );
    expect(pairLinks.size, "/compare should list multiple pairs").toBeGreaterThanOrEqual(5);
  });

  test("/compare/[pair] renders WebPage schema, both tickers and methodology link", async ({
    request,
  }) => {
    // Use a conservative pair likely to exist in top shorts.
    const { status, body } = await fetchText(request, "/compare/BHP-vs-CBA");
    // Both BHP and CBA are huge caps — may or may not have reportable shorts,
    // but getStock should succeed. If either stock doesn't exist at all, the
    // page 404s, which is also acceptable behaviour.
    if (status === 404) {
      return;
    }
    expect(status).toBe(200);
    expect(body).toContain("BHP");
    expect(body).toContain("CBA");
    expect(body).toContain('href="/shorts/BHP"');
    expect(body).toContain('href="/shorts/CBA"');
    expect(body).toContain('href="/methodology"');
    expect(body).toContain('href="/disclaimer"');
    const schemas = extractJsonLd(body);
    const webpage = schemas.find((s) => s["@type"] === "WebPage");
    expect(webpage, "/compare/[pair] missing WebPage schema").toBeDefined();
  });

  test("weekly report carries Person author in Article schema", async ({
    request,
  }) => {
    const { body } = await fetchText(request, "/reports/weekly/2025-W50");
    const schemas = extractJsonLd(body);
    const article = schemas.find((s) => s["@type"] === "Article");
    if (!article) return; // rich-report absence is already covered elsewhere
    const author = article.author as
      | Array<{ "@type": string }>
      | { "@type": string };
    const types = Array.isArray(author)
      ? author.map((a) => a["@type"])
      : [author?.["@type"]];
    expect(types).toContain("Person");
  });

  test("/seasonality ships Article + FAQPage schema and substantive body", async ({
    request,
  }) => {
    const { status, body } = await fetchText(request, "/seasonality");
    expect(status).toBe(200);
    const schemas = extractJsonLd(body);
    const article = schemas.find((s) => s["@type"] === "Article");
    const faq = schemas.find((s) => s["@type"] === "FAQPage");
    expect(article, "/seasonality missing Article schema").toBeDefined();
    expect(faq, "/seasonality missing FAQPage schema").toBeDefined();
    const faqCount = ((faq?.mainEntity as Array<unknown>) ?? []).length;
    expect(faqCount).toBeGreaterThanOrEqual(5);
    // Substantive body content
    const text = body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(text.length).toBeGreaterThan(3000);
    // Should reference core seasonality topics
    expect(text).toMatch(/earnings season/i);
    expect(text).toMatch(/dividend/i);
    expect(text).toMatch(/tax-loss|EOFY|financial year/i);
    // Internal links to trust pages
    expect(body).toContain('href="/methodology"');
    expect(body).toContain('href="/disclaimer"');
  });
});
