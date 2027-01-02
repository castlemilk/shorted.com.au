/**
 * The crawler policy at the edge must say what robots.txt says.
 *
 * Two rules, both Terraform-owned:
 *   - a Single Redirect that sends the steered crawlers (Baidu, the SEO and
 *     training scrapers, the two AI agents measured misbehaving) to the
 *     data-licence page before they reach the origin;
 *   - a rate limit on verified AI crawlers and AI search bots on the HTML host.
 *
 * The steered list lives in web/src/app/robots.txt/route.ts; the variable's
 * default here must equal it, so a crawler robots.txt steers is also steered
 * at the edge, and one the edge steers is told so in robots.txt.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const mainTf = readFileSync(new URL("./main.tf", import.meta.url), "utf8");
const variablesTf = readFileSync(new URL("./variables.tf", import.meta.url), "utf8");
const robotsRoute = readFileSync(
  new URL("../../../web/src/@/lib/seo/crawl-policy.ts", import.meta.url),
  "utf8",
);

function tfListDefault(variable) {
  const block = variablesTf.match(new RegExp(`variable "${variable}" \\{([\\s\\S]*?)\\n\\}`));
  assert.ok(block, `variable "${variable}" is declared`);
  const def = block[1].match(/default\s*=\s*\[([\s\S]*?)\]/);
  assert.ok(def, `variable "${variable}" has a list default`);
  return [...def[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

function tsListConst(name) {
  const m = robotsRoute.match(new RegExp(`export const ${name} = \\[([\\s\\S]*?)\\];`));
  assert.ok(m, `${name} is exported from the robots route`);
  return [...m[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

test("the edge steers exactly the crawlers robots.txt steers", () => {
  assert.deepEqual(tfListDefault("crawler_redirect_user_agents"), tsListConst("STEERED_CRAWLERS"));
});

// User-agent strings as the agents send them. Cloudflare's `contains` is a
// case-sensitive substring match, which is what String.includes does.
const steeredBy = (userAgent) =>
  tfListDefault("crawler_redirect_user_agents").filter((name) => userAgent.includes(name));

test("the edge steers the AI index crawlers by the names they send", () => {
  for (const [name, userAgent] of [
    ["RiverBot", "RiverBot/1.0 (+https://river.ai/bot)"],
    [
      "meta-webindexer",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 (compatible; meta-webindexer/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler))",
    ],
    [
      "Epochal-Search",
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36 (compatible; Epochal-Search/1.0; +https://crawler.epochal.com)",
    ],
  ]) {
    assert.deepEqual(steeredBy(userAgent), [name]);
  }
});

test("the edge leaves search engines, link previews, AI assistants and browsers alone", () => {
  for (const userAgent of [
    "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.8127.107 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Googlebot-Image/1.0",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/116.0.1938.76 Safari/537.36",
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "meta-externalfetcher/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36; compatible; OAI-SearchBot/1.4; +https://openai.com/searchbot",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-User/1.0; +claude-user@anthropic.com)",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0.1 Safari/605.1.15",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1",
    "Shorted-Public-Documents/1.0",
    "Shorted-Image-Cache/1.0",
    "vercel-cron/1.0",
  ]) {
    assert.deepEqual(steeredBy(userAgent), [], userAgent);
  }
});

test("the redirect expression stays within Cloudflare's 4,096 characters", () => {
  const agents = tfListDefault("crawler_redirect_user_agents")
    .map((name) => `http.user_agent contains "${name}"`)
    .join(" or ");
  const expr = mainTf
    .match(/crawler_redirect_expression = <<-EOT([\s\S]*?)EOT/)?.[1]
    .replace("${local.crawler_redirect_agent_expression}", agents);
  assert.ok(expr.includes(agents), "the agent list is part of the expression");
  assert.ok(expr.length < 4096, `${expr.length} characters`);
});

test("the redirect target is the robots route's data-licence path", () => {
  const path = robotsRoute.match(/export const DATA_LICENCE_PATH = "([^"]+)"/)?.[1];
  assert.ok(path, "DATA_LICENCE_PATH is exported");
  const target = variablesTf.match(/variable "crawler_redirect_target"[\s\S]*?default\s*=\s*"([^"]+)"/)?.[1];
  assert.equal(target, `https://shorted.com.au${path}`);
});

test("the redirect rule is a zone Single Redirect that leaves robots.txt and the licence page alone", () => {
  const block = mainTf.match(/resource "cloudflare_ruleset" "crawler_redirects" \{[\s\S]*?\n\}/)?.[0];
  assert.ok(block, "crawler_redirects ruleset exists");
  assert.match(block, /phase\s*=\s*"http_request_dynamic_redirect"/);
  assert.match(block, /action\s*=\s*"redirect"/);
  assert.match(block, /status_code\s*=\s*302/);
  assert.match(block, /preserve_query_string\s*=\s*false/);
  const expr = mainTf.match(/crawler_redirect_expression = <<-EOT([\s\S]*?)EOT/)?.[1];
  assert.ok(expr, "the expression is a local");
  assert.match(expr, /http\.request\.uri\.path eq "\/robots\.txt"/);
  assert.match(expr, /http\.request\.uri\.path eq "\$\{local\.crawler_redirect_target_path\}"/);
  assert.match(expr, /starts_with\(http\.request\.uri\.path, "\/_next\/static\/"\)/);
  // The user agents are matched on the HTML host only: api.shorted.com.au is
  // keyed and metered by the API's own rules.
  assert.match(expr, /http\.host eq "shorted\.com\.au"/);
  assert.doesNotMatch(expr, /api\.shorted\.com\.au/);
});

test("verified AI crawlers are rate limited on the HTML host, AI assistants are not", () => {
  const expr = mainTf.match(/ai_crawler_rate_limit_expression = <<-EOT([\s\S]*?)EOT/)?.[1];
  assert.ok(expr, "the expression is a local");
  assert.match(expr, /cf\.verified_bot_category eq "AI Crawler"/);
  assert.match(expr, /cf\.verified_bot_category eq "AI Search"/);
  // ChatGPT-User, Claude-User and Perplexity-User fetch on a reader's behalf.
  assert.doesNotMatch(expr, /AI Assistant/);
  assert.doesNotMatch(expr, /api\.shorted\.com\.au/);
  const rule = mainTf.match(/description = "Rate limit — verified AI crawlers"[\s\S]*?ratelimit = \{[\s\S]*?\}/)?.[0];
  assert.ok(rule, "the rule sits in the rate limit ruleset");
  assert.match(rule, /characteristics\s*=\s*\["ip\.src", "cf\.colo\.id"\]/);
  assert.match(rule, /period\s*=\s*var\.ai_crawler_rate_limit_period/);
  assert.match(rule, /requests_per_period\s*=\s*var\.ai_crawler_rate_limit_requests/);
});

test("the Pro plan's period and timeout constraints are declared on the variables", () => {
  const period = variablesTf.match(/variable "ai_crawler_rate_limit_period" \{([\s\S]*?)\n\}/)?.[1];
  assert.ok(period);
  assert.match(period, /contains\(\[10, 60\], var\.ai_crawler_rate_limit_period\)/);
  assert.match(period, /default\s*=\s*60/);
});
