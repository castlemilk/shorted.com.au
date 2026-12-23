import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const mainTf = readFileSync(new URL("./main.tf", import.meta.url), "utf8");
const variablesTf = readFileSync(new URL("./variables.tf", import.meta.url), "utf8");
const prodMainTf = readFileSync(new URL("../../environments/prod/main.tf", import.meta.url), "utf8");
const prodVariablesTf = readFileSync(new URL("../../environments/prod/variables.tf", import.meta.url), "utf8");
const prodImportCloudflareSh = readFileSync(
  new URL("../../environments/prod/import-existing-cloudflare.sh", import.meta.url),
  "utf8",
);
const terraformDeployYml = readFileSync(
  new URL("../../../.github/workflows/terraform-deploy.yml", import.meta.url),
  "utf8",
);
// The DEPLOYED sync job. Since the jobs-monolith cutover (2026-08-21) the
// `shorts-data-sync` Cloud Run Job runs `shorted short-data-sync` from the
// consolidated Go binary; the Python trees (services/daily-sync,
// services/short-data-sync) were deleted in the cleanup slice. The
// cache-bust contract this file guards moved with it, verbatim, into
// revalidateRequest().
const shortDataSyncJobGo = readFileSync(
  new URL(
    "../../../services/jobs/internal/jobs/shortdatasync/job.go",
    import.meta.url,
  ),
  "utf8",
);

function ruleBlockByDescription(description) {
  const descriptionIndex = mainTf.indexOf(`description = "${description}"`);
  assert.ok(descriptionIndex > 0, `${description} rule should be present`);

  const start = mainTf.lastIndexOf("action      = \"set_cache_settings\"", descriptionIndex);
  const nextRule = mainTf.indexOf("\n    {", descriptionIndex + description.length);
  return mainTf.slice(start, nextRule > -1 ? nextRule : mainTf.length);
}

test("strict Cloudflare rate limit only targets the API hostname", () => {
  const rateLimitBlockMatch = mainTf.match(
    /description\s+=\s+"Rate limit — API host usage"[\s\S]*?ratelimit\s+=\s+\{/,
  );
  assert.ok(rateLimitBlockMatch, "rate-limit rule block should be present");

  const rateLimitBlock = rateLimitBlockMatch[0];
  assert.match(rateLimitBlock, /expression\s+=\s+local\.api_rate_limit_expression/);
  assert.match(mainTf, /api_rate_limit_host_expression\s+=\s+"http\.host eq \\"api\.shorted\.com\.au\\""/);
  assert.doesNotMatch(rateLimitBlock, /www\.shorted\.com\.au/);
  assert.doesNotMatch(rateLimitBlock, /\/api\/search|\/api\/community|\/api\/stripe|\/chat\.v1\.ChatService/);
});

test("Cloudflare testing bypass requires both a test user-agent and secret header", () => {
  const localsBlock = mainTf.match(/locals \{[\s\S]*?\n\}/)?.[0] ?? "";

  assert.match(localsBlock, /api_rate_limit_expression\s+=\s+local\.api_rate_limit_host_expression/);
  assert.doesNotMatch(localsBlock, /api_rate_limit_expression\s+=\s+"\$\{local\.api_rate_limit_host_expression\} and not \$\{local\.testing_bypass_expression\}"/);
  assert.doesNotMatch(localsBlock, /rate_limit_testing_bypass_clause/);
  assert.match(mainTf, /testing_bypass_expression/);
  assert.match(mainTf, /var\.rate_limit_testing_bypass_secret != ""/);
  assert.match(mainTf, /http\.user_agent contains \\"\$\{var\.rate_limit_testing_bypass_user_agent\}\\"/);
  assert.match(
    mainTf,
    /any\(http\.request\.headers\[\\"\$\{var\.rate_limit_testing_bypass_header_name\}\\"\]\[\*\] eq \\"\$\{var\.rate_limit_testing_bypass_secret\}\\"\)/,
  );
});

test("testing bypass inputs are explicit and safe by default", () => {
  assert.match(variablesTf, /variable "rate_limit_testing_bypass_secret"/);
  assert.match(variablesTf, /sensitive\s+=\s+true/);
  assert.match(variablesTf, /default\s+=\s+""/);
  assert.match(variablesTf, /variable "rate_limit_testing_bypass_header_name"/);
  assert.match(variablesTf, /default\s+=\s+"x-shorted-testing-bypass"/);
  assert.match(variablesTf, /variable "rate_limit_testing_bypass_user_agent"/);
  assert.match(variablesTf, /default\s+=\s+"Shorted-E2E"/);
  assert.match(
    mainTf,
    /: "false"/,
  );
  assert.doesNotMatch(mainTf, /__shorted-testing-bypass-disabled\.invalid__/);
});

test("production environment passes testing bypass inputs into Cloudflare edge module", () => {
  assert.match(prodVariablesTf, /variable "rate_limit_testing_bypass_secret"/);
  assert.match(prodVariablesTf, /sensitive\s+=\s+true/);
  assert.match(prodMainTf, /rate_limit_testing_bypass_secret\s+=\s+var\.rate_limit_testing_bypass_secret/);
  assert.match(prodMainTf, /rate_limit_testing_bypass_header_name\s+=\s+var\.rate_limit_testing_bypass_header_name/);
  assert.match(prodMainTf, /rate_limit_testing_bypass_user_agent\s+=\s+var\.rate_limit_testing_bypass_user_agent/);
});

test("Cloudflare SSR bypass requires both the SSR user-agent and secret header", () => {
  const localsBlock = mainTf.match(/locals \{[\s\S]*?\n\}/)?.[0] ?? "";

  // The SSR bypass must never be folded into the rate-limit expression itself
  // (Cloudflare's basic rate-limit phase rejects header/user-agent fields).
  assert.match(localsBlock, /api_rate_limit_expression\s+=\s+local\.api_rate_limit_host_expression/);
  assert.doesNotMatch(localsBlock, /rate_limit_ssr_bypass_clause/);

  assert.match(mainTf, /ssr_bypass_expression/);
  assert.match(mainTf, /var\.rate_limit_ssr_bypass_secret != ""/);
  assert.match(mainTf, /http\.user_agent contains \\"\$\{var\.rate_limit_ssr_bypass_user_agent\}\\"/);
  assert.match(
    mainTf,
    /any\(http\.request\.headers\[\\"\$\{var\.rate_limit_ssr_bypass_header_name\}\\"\]\[\*\] eq \\"\$\{var\.rate_limit_ssr_bypass_secret\}\\"\)/,
  );
  // UA-only bypass is never acceptable: the UA check must be conjoined with
  // the secret header check inside a single parenthesised clause.
  const ssrLocal = mainTf.match(/ssr_bypass_expression\s+=\s+var\.rate_limit_ssr_bypass_secret[^\n]*/)?.[0] ?? "";
  assert.match(ssrLocal, /contains[\s\S]*and[\s\S]*any\(http\.request\.headers/);
});

test("SSR bypass inputs are explicit and disabled by default", () => {
  assert.match(variablesTf, /variable "rate_limit_ssr_bypass_secret"/);
  assert.match(
    variablesTf,
    /variable "rate_limit_ssr_bypass_secret"[\s\S]*?sensitive\s+=\s+true[\s\S]*?default\s+=\s+""/,
  );
  assert.match(variablesTf, /variable "rate_limit_ssr_bypass_header_name"/);
  assert.match(variablesTf, /default\s+=\s+"x-shorted-ssr-bypass"/);
  assert.match(variablesTf, /variable "rate_limit_ssr_bypass_user_agent"/);
  assert.match(variablesTf, /default\s+=\s+"shorted-web-ssr"/);

  // Disabled state collapses to a literal false so the skip rule cannot match.
  const ssrLocal = mainTf.match(/ssr_bypass_expression\s+=\s+var\.rate_limit_ssr_bypass_secret[^\n]*/)?.[0] ?? "";
  assert.match(ssrLocal, /: "false"$/);
});

test("testing and SSR bypasses are independent rules over the same skip ruleset", () => {
  const skipRulesetMatch = mainTf.match(
    /resource "cloudflare_ruleset" "app_api_security_skip" \{[\s\S]*?\n\}/,
  );
  assert.ok(skipRulesetMatch, "app API security skip ruleset should be present");
  const skipRuleset = skipRulesetMatch[0];

  assert.match(skipRuleset, /local\.testing_bypass_expression/);
  assert.match(skipRuleset, /local\.ssr_bypass_expression/);
  assert.match(skipRuleset, /Allow first-party Vercel SSR traffic/);

  // Both bypass rules skip the rate-limit phase; each carries its own secret.
  const ratelimitSkips = skipRuleset.match(/phases\s+=\s+\["http_request_sbfm", "http_ratelimit"\]/g) ?? [];
  assert.equal(ratelimitSkips.length, 2);

  // A request with both secrets matches both rules; neither rule references
  // the other's variables, so enabling one never enables the other.
  const ssrRuleIndex = skipRuleset.indexOf("Allow first-party Vercel SSR traffic");
  const ssrRuleStart = skipRuleset.lastIndexOf("action      = \"skip\"", ssrRuleIndex);
  const ssrRule = skipRuleset.slice(ssrRuleStart, ssrRuleIndex);
  assert.doesNotMatch(ssrRule, /testing_bypass_expression/);
});

test("production environment passes SSR bypass inputs into Cloudflare edge module", () => {
  assert.match(prodVariablesTf, /variable "rate_limit_ssr_bypass_secret"/);
  assert.match(
    prodVariablesTf,
    /variable "rate_limit_ssr_bypass_secret"[\s\S]*?sensitive\s+=\s+true/,
  );
  assert.match(prodMainTf, /rate_limit_ssr_bypass_secret\s+=\s+var\.rate_limit_ssr_bypass_secret/);
  assert.match(prodMainTf, /rate_limit_ssr_bypass_header_name\s+=\s+var\.rate_limit_ssr_bypass_header_name/);
  assert.match(prodMainTf, /rate_limit_ssr_bypass_user_agent\s+=\s+var\.rate_limit_ssr_bypass_user_agent/);
});

test("CI supplies both bypass secrets to terraform plan and apply", () => {
  const planEnvs = terraformDeployYml.match(
    /TF_VAR_rate_limit_ssr_bypass_secret: \$\{\{ secrets\.CLOUDFLARE_SSR_BYPASS_SECRET \}\}/g,
  ) ?? [];
  assert.equal(planEnvs.length, 2);
  const testingEnvs = terraformDeployYml.match(
    /TF_VAR_rate_limit_testing_bypass_secret: \$\{\{ secrets\.CLOUDFLARE_TESTING_BYPASS_SECRET \}\}/g,
  ) ?? [];
  assert.equal(testingEnvs.length, 2);
});

test("frontend and API app endpoints skip bot/browser challenges without broad WAF skips", () => {
  const skipRulesetMatch = mainTf.match(
    /resource "cloudflare_ruleset" "app_api_security_skip" \{[\s\S]*?\n\}/,
  );
  assert.ok(skipRulesetMatch, "app API security skip ruleset should be present");

  const skipRuleset = skipRulesetMatch[0];
  assert.match(skipRuleset, /phase\s+=\s+"http_request_firewall_custom"/);
  assert.match(skipRuleset, /action\s+=\s+"skip"/);
  assert.match(skipRuleset, /phases\s+=\s+\["http_request_sbfm"\]/);
  assert.match(skipRuleset, /phases\s+=\s+\["http_request_sbfm", "http_ratelimit"\]/);
  assert.match(skipRuleset, /products\s+=\s+\["bic", "securityLevel"\]/);
  assert.match(skipRuleset, /local\.testing_bypass_expression/);
  assert.match(skipRuleset, /Allow trusted E2E\/load-test traffic/);

  assert.match(skipRuleset, /\$\{var\.domain\}/);
  assert.match(prodMainTf, /domain\s+=\s+"api\.shorted\.com\.au"/);
  assert.match(skipRuleset, /shorted\.com\.au/);
  assert.match(skipRuleset, /www\.shorted\.com\.au/);
  assert.match(skipRuleset, /\/shorts\.v1alpha1\./);
  assert.match(skipRuleset, /\/marketdata\.v1\./);
  assert.match(skipRuleset, /\/chat\.v1\./);
  assert.match(skipRuleset, /\/api\/auth\//);
  assert.match(skipRuleset, /\/api\/market-data\//);
  assert.match(skipRuleset, /\/api\/community\//);

  assert.doesNotMatch(skipRuleset, /http_request_firewall_managed/);
  assert.doesNotMatch(skipRuleset, /"waf"/);
  assert.doesNotMatch(skipRuleset, /"rateLimit"/);
});

test("production Cloudflare import sweep covers the app API security skip ruleset", () => {
  assert.match(
    prodImportCloudflareSh,
    /module\.edge\.cloudflare_ruleset\.app_api_security_skip\[0\]/,
  );
  assert.match(
    prodImportCloudflareSh,
    /module\.edge\.cloudflare_ruleset\.response_header_transforms\[0\]/,
  );
});

test("production Cloudflare import sweep skips already-managed addresses without importing", () => {
  assert.match(
    prodImportCloudflareSh,
    /terraform state show -no-color "\$addr" >\/dev\/null 2>&1/,
  );
  assert.doesNotMatch(
    prodImportCloudflareSh,
    /terraform state list 2>\/dev\/null \| grep -Fxq "\$addr"/,
  );
});

test("production Cloudflare DNS imports use provider v5 zone and record IDs", () => {
  const dnsImports = prodImportCloudflareSh.match(
    /tf_import 'module\.edge\.cloudflare_dns_record\.[^']+'[^\n]+/g,
  ) ?? [];

  assert.equal(dnsImports.length, 4);

  for (const line of dnsImports) {
    assert.match(line, /"\$\{ZONE_ID\}\/[0-9a-f]{32}"/);
    assert.doesNotMatch(line, /zones\/\$\{ZONE_ID\}\/dns_records/);
  }
});

test("Access-protected Omega VKE API origin skips SBFM without dropping WAF", () => {
  const vkeSkipBlock = mainTf.match(
    /local\.vke_api_origin_active \? \[\{[\s\S]*?\}\] : \[\]/,
  )?.[0];
  assert.ok(vkeSkipBlock, "expected conditional SBFM skip rule for VKE API origin");
  assert.match(vkeSkipBlock, /http\.host eq \\"\$\{var\.vke_api_origin_hostname\}\\"/);
  assert.match(vkeSkipBlock, /phases\s*=\s*\["http_request_sbfm"\]/);
  assert.match(vkeSkipBlock, /products\s*=\s*\["bic", "securityLevel"\]/);
  assert.doesNotMatch(vkeSkipBlock, /http_request_firewall_managed|http_ratelimit/);
});

test("Cloudflare static asset cache rules do not cache non-2xx responses", () => {
  const cachedAssetRules = [
    "Cache Next.js static assets (JS/CSS/WASM) at edge",
    "Cache Next.js page data (RSC/JSON) at edge",
    "Cache static image assets at edge",
    "Cache static font assets at edge",
  ];

  for (const description of cachedAssetRules) {
    const rule = ruleBlockByDescription(description);

    assert.match(rule, /cache\s+=\s+true/);
    assert.match(rule, /edge_ttl\s+=\s+\{/);
    assert.match(rule, /mode\s+=\s+"override_origin"/);
    assert.match(rule, /default\s+=\s+31536000/);
    assert.match(rule, /from\s+=\s+200[\s\S]*to\s+=\s+299[\s\S]*value\s+=\s+31536000/);
    assert.match(rule, /from\s+=\s+300[\s\S]*value\s+=\s+0/);
    assert.match(rule, /browser_ttl\s+=\s+\{[\s\S]*mode\s+=\s+"respect_origin"/);
  }
});

test("Cloudflare strips immutable browser caching from missing Next.js assets", () => {
  assert.match(mainTf, /cloudflare_ruleset" "response_header_transforms"/);

  const transformIndex = mainTf.indexOf("Prevent browser caching of missing Next.js static assets");
  assert.ok(transformIndex > 0, "missing Next.js asset response transform should be present");

  const transformRuleStart = mainTf.lastIndexOf(
    'resource "cloudflare_ruleset" "response_header_transforms"',
    transformIndex,
  );
  const transformRule = mainTf.slice(transformRuleStart, mainTf.indexOf("# =============================================================================", transformIndex));
  assert.match(transformRule, /phase\s+=\s+"http_response_headers_transform"/);
  assert.match(transformRule, /http\.request\.uri\.path contains \\"\/_next\/static\/\\"/);
  assert.match(transformRule, /http\.response\.code ge 400/);
  assert.match(transformRule, /"Cache-Control"\s+=\s+\{/);
  assert.match(transformRule, /operation\s+=\s+"set"/);
  assert.match(transformRule, /value\s+=\s+"no-store, max-age=0, must-revalidate"/);
});

test("only anonymous public HTML navigations override the general bypass", () => {
  const request = mainTf.split("stock_document_request = trimspace(<<-EXPR")[1].split("EXPR")[0];
  const responsePath = mainTf.split("public_document_path = trimspace(<<-EXPR")[1].split("EXPR")[0];
  assert.doesNotMatch(responsePath, /\bssl\b|raw\.http/);
  assert.ok(responsePath.includes('http.host eq "shorted.com.au"'));
  for (const encodedTraversal of ['"%2e"', '"%2f"', '"%5c"', '"%00"']) {
    assert.ok(responsePath.includes(encodedTraversal), encodedTraversal);
    assert.ok(request.includes(encodedTraversal), encodedTraversal);
  }
  // Encoded colons (e.g. /ownership/funds/asx%3A*) must not be blanket-blocked.
  assert.doesNotMatch(responsePath, /contains "%"/);
  assert.doesNotMatch(request, /contains "%"/);
  for (const excluded of ['"/api/"', '"/_next/"', '"/admin"', '"/dashboards"', '"/strategies/my"', '"/opengraph-image"']) {
    assert.ok(responsePath.includes(excluded), excluded);
  }
  const publicMapDocs = mainTf.split("public_map_documents = toset([")[1].split("])")[0];
  for (const hub of [
    '"housing/calculators"',
    '"ownership/connections"',
    '"ownership/notices"',
    '"ownership/changes"',
    '"ownership/funds"',
    '"politicians/compare"',
    '"politicians/gifts"',
    '"calculators"',
    '"strategies/short-backtest"',
    '"top"',
  ]) {
    assert.ok(publicMapDocs.includes(hub), hub);
  }
  assert.match(mainTf, /resource "cloudflare_workers_route" "public_home_document"[\s\S]*?pattern = "https:\/\/shorted\.com\.au\/"/);
  assert.match(mainTf, /resource "cloudflare_workers_script" "image_cache"[\s\S]*?main_module\s*=\s*"image-cache\.js"/);
  assert.match(mainTf, /resource "cloudflare_workers_route" "image_cache_apex"[\s\S]*?pattern = "https:\/\/shorted\.com\.au\/_next\/image\*"/);
  assert.match(mainTf, /resource "cloudflare_workers_route" "image_cache_www"[\s\S]*?pattern = "https:\/\/www\.shorted\.com\.au\/_next\/image\*"/);
  for (const fragment of ["ssl and", 'raw.http.request.uri.path', 'http.request.method eq "GET"', 'http.request.uri.query eq ""',
    'http.cookie eq ""', 'len(http.request.headers.names) le 40', 'contains "text/html"', 'contains "*/*"',
    'not any(http.request.headers["accept"][*] contains "text/x-component")',
    'not any(lower(http.request.headers["cache-control"][*])[*] contains "no-store")',
    'not any(lower(http.request.headers.names[*])[*] in']) assert.ok(request.includes(fragment), fragment);
  assert.doesNotMatch(request, /all\(lower\(http\.request\.headers\.names/);
  for (const header of ["cookie", "authorization", "rsc", "next-action", "next-router-prefetch",
    "range", "x-forwarded-host", "x-shorted-testing-bypass", "x-shorted-ssr-bypass"]) {
    assert.ok(request.includes(`"${header}"`), header);
  }
  const rules = mainTf.split('resource "cloudflare_ruleset" "cache_rules"')[1];
  const index = rules.indexOf('ref         = "cache_public_stock_documents"');
  assert.ok(index > rules.indexOf("Bypass edge cache for HTML pages"));
  assert.ok(index > rules.indexOf("Bypass edge cache for frontend API routes"));
  const stock = rules.slice(index, rules.indexOf('ref         = "cache_next_image_optimizer"'));
  assert.match(stock, /expression\s+= local\.stock_document_request/);
  assert.match(stock, /mode = "bypass_by_default"/);
  assert.doesNotMatch(stock, /override_origin/);
});

test("public HTML needs a published, public Vercel response before Cloudflare stores it", () => {
  const responsePath = mainTf.split("public_document_path = trimspace(<<-EXPR")[1].split("EXPR")[0];
  assert.ok(responsePath.includes('http.request.uri.path eq "/auth" or starts_with(http.request.uri.path, "/auth/")'));
  assert.doesNotMatch(responsePath, /starts_with\(http\.request\.uri\.path, "\/auth"\)/);

  const contract = mainTf.split("published_stock_document_contract = trimspace(<<-EXPR")[1].split("EXPR")[0];
  const published = mainTf.split("published_stock_document = trimspace(<<-EXPR")[1].split("EXPR")[0];
  const stale = mainTf.split("published_stock_document_stale = trimspace(<<-EXPR")[1].split("EXPR")[0];
  const anyPublished = mainTf.split("published_stock_document_any = trimspace(<<-EXPR")[1].split("EXPR")[0];

  for (const guard of ["http.response.code eq 200", "public-stock-isr-v1", "public-isr-v1",
    '"text/html; charset=utf-8"', 'all(http.response.headers["cache-control"]',
    '"public, max-age=0, must-revalidate"', '"set-cookie"', '"cf-mitigated"', '"content-range"',
    'lower(http.response.headers["vary"]', 'contains "nonce-"']) assert.ok(contract.includes(guard), guard);

  assert.ok(published.includes('"HIT" "REVALIDATED" "PRERENDER" "MISS"'));
  assert.ok(stale.includes('eq "STALE"'));
  assert.ok(anyPublished.includes('"HIT" "REVALIDATED" "PRERENDER" "MISS" "STALE"'));
  assert.ok(mainTf.includes('(${local.public_document_path}) and not (${local.published_stock_document_any})'));
  assert.ok(mainTf.includes('value = var.stock_page_cache_ttl, cloudflare_only = true'));
  assert.ok(mainTf.includes('ref         = "published_stock_document_stale_ttl"'));
  assert.ok(mainTf.includes('value = 60, cloudflare_only = true'));
  assert.match(variablesTf, /variable "stock_page_cache_ttl"[^}]*default\s+= 21600/);

  // Keep expanded Cloudflare ruleset expressions safely within the 4096-char limit.
  const expandedNoStoreLength = responsePath.length + contract.length + anyPublished.length + 32;
  assert.ok(expandedNoStoreLength < 3500, `unpublished_stock_document_no_store expression too long: ${expandedNoStoreLength}`);
});

test("Next.js optimized WebP images and public feeds override the HTML bypass safely", () => {
  const rules = mainTf.split('resource "cloudflare_ruleset" "cache_rules"')[1];
  const htmlBypass = rules.indexOf("Bypass edge cache for HTML pages");
  const nextImageIdx = rules.indexOf('ref         = "cache_next_image_optimizer"');
  const feedsIdx = rules.indexOf('ref         = "cache_public_feeds_and_metadata"');
  assert.ok(nextImageIdx > htmlBypass, "next/image cache rule must run after HTML bypass");
  assert.ok(feedsIdx > htmlBypass, "feeds/metadata cache rule must run after HTML bypass");
  const nextImageRule = rules.slice(nextImageIdx, feedsIdx);
  assert.ok(nextImageRule.includes('/_next/image'));
  assert.ok(nextImageRule.includes('image/webp'));
  assert.match(nextImageRule, /from = 300[\s\S]*?value = 0/);
  const feedsRule = rules.slice(feedsIdx, rules.indexOf('ref         = "cache_public_social_cards"'));
  for (const path of ["/sitemap.xml", "/feed.xml", "/llms.txt", "/openapi.json"]) {
    assert.ok(feedsRule.includes(path), path);
  }
  assert.match(feedsRule, /from = 300[\s\S]*?value = 0/);
});

test("daily short data sync preserves the broad cache invalidation fallback", () => {
  // The job sends this broad request when it cannot name the changes, or when
  // a targeted request fails. Guard its tag / path list / flush family.
  const revalidateFn = shortDataSyncJobGo.match(
    /func revalidateRequest\(changes \*changeSet\)[\s\S]*?\n\}/,
  )?.[0];
  assert.ok(revalidateFn, "revalidateRequest should be present in job.go");

  assert.match(revalidateFn, /Tag:\s+"shorts-data,scan-results"/);
  assert.match(revalidateFn, /Flush:\s+"shorts"/);

  // platform.PingRevalidate joins Paths comma-separated into ?path=, so this
  // list is the wire value the old Python job sent as one string.
  const paths = (revalidateFn.match(/Paths: \[\]string\{([\s\S]*?)\}/)?.[1] ?? "")
    .split(",")
    .map((p) => p.trim().replace(/^"|"$/g, ""))
    .filter(Boolean);
  assert.deepEqual(paths, [
    "/",
    "/top",
    "/news",
    "/screener",
    "/industry",
    "/shorts/[stockCode]",
    "/statistics",
    "/scans",
  ]);
});

// ---------------------------------------------------------------------------
// The MCP bucket
//
// Terraform is the source of truth for every edge limit; the worker's
// compiled-in numbers are the fail-safe used only when a var is missing (local
// `node --test`, a not-yet-applied deploy). If they disagree, the number an
// operator reads in variables.tf is not the number in force — which is the
// worst failure mode a limit can have, because nothing breaks and nobody looks.
// ---------------------------------------------------------------------------

test("the MCP bucket has both windows, wired to distinct namespaces", () => {
  const main = readFileSync(
    new URL("./main.tf", import.meta.url),
    "utf8",
  );
  assert.match(main, /name\s+=\s+"MCP_ANON_BURST_RATE_LIMITER"/);
  assert.match(main, /name\s+=\s+"MCP_ANON_RATE_LIMITER"/);
  // The Cloudflare binding's `period` is a hard enum of 10 or 60, which is why
  // burst and sustained cannot be one binding.
  assert.match(
    main,
    /MCP_ANON_BURST_RATE_LIMITER[\s\S]{0,200}?period\s+=\s+10/,
  );
  assert.match(
    main,
    /MCP_ANON_RATE_LIMITER[\s\S]{0,200}?period\s+=\s+60/,
  );
  // And the worker has to be told the numbers, or it falls back to its own.
  assert.match(main, /name = "RATE_LIMIT_MCP_ANON_BURST"/);
  assert.match(main, /name = "RATE_LIMIT_MCP_ANON_LIMIT"/);
});

test("Terraform's MCP defaults are the same numbers the worker compiles in", () => {
  const variables = readFileSync(
    new URL("./variables.tf", import.meta.url),
    "utf8",
  );
  const worker = readFileSync(
    new URL("../../../services/edge-worker/worker.js", import.meta.url),
    "utf8",
  );

  const tfDefault = (name) => {
    const block = variables.slice(variables.indexOf(`variable "${name}"`));
    return Number(/default\s+=\s+(\d+)/.exec(block)?.[1]);
  };
  const mcpBucket = worker.slice(worker.indexOf('"mcp-anon": {'));
  const workerDefault = (key) =>
    Number(new RegExp(`${key}:\\s*(\\d+)`).exec(mcpBucket)?.[1]);

  assert.equal(tfDefault("edge_rate_limit_mcp_anon_burst_requests"), 60);
  assert.equal(tfDefault("edge_rate_limit_mcp_anon_requests_per_minute"), 300);
  assert.equal(workerDefault("burstDefault"), 60);
  assert.equal(workerDefault("sustainedDefault"), 300);
});

// A namespace id collision silently merges two buckets into one counter, so
// the tighter limit wins everywhere and neither number means what it says.
test("every rate limit namespace id is unique", () => {
  const variables = readFileSync(
    new URL("./variables.tf", import.meta.url),
    "utf8",
  );
  const ids = [
    ...variables.matchAll(
      /variable "edge_rate_limit_\w*namespace_id"[\s\S]*?default\s+=\s+"(\d+)"/g,
    ),
  ].map((m) => m[1]);

  assert.ok(ids.length >= 9, `namespace scan found only ${ids.length}`);
  assert.equal(new Set(ids).size, ids.length, `duplicate namespace id in ${ids}`);
});

test("only canonical public card requests become eligible after the HTML bypass", () => {
  const request = mainTf.split("social_card_request = trimspace(<<-EXPR")[1].split("EXPR")[0];
  for (const required of ['http.host eq "shorted.com.au"', 'http.request.uri.query eq ""',
    'starts_with(http.request.uri.query, "p=")', 'all(http.request.uri.args.names[*] eq "p")', 'not http.request.uri.query contains "&"',
    'http.cookie eq ""', 'len(http.request.headers.names) le 32', 'not any(lower(http.request.headers.names[*])[*] in',
    'http.request.method in {"GET" "HEAD"}', 'not http.request.uri.path strict wildcard "/shorts/*/*/opengraph-image"',
    'not http.request.uri.path strict wildcard "/housing/*/*/*/opengraph-image"', '"cookie"', '"authorization"', '"rsc"']) {
    assert.ok(request.includes(required), required);
  }
  const cache = ruleBlockByDescription("Cache canonical anonymous social card images");
  assert.match(cache, /expression\s+= local\.social_card_request/);
  assert.match(cache, /bypass_by_default/);
  assert.doesNotMatch(cache, /override_origin/);
  assert.ok(mainTf.indexOf(cache) > mainTf.indexOf("Bypass edge cache for HTML pages"));
  // Install the response-side gate before making these URLs eligible.
  assert.match(mainTf, /depends_on = \[cloudflare_ruleset\.social_card_responses\]/);
});

test("only published PNGs get a bounded shared TTL and other card responses get no-store", () => {
  const published = mainTf.split("published_social_card = trimspace(<<-EXPR")[1].split("EXPR")[0];
  for (const condition of ["not any(lower(http.response.headers.names[*])[*] in",
    "http.response.code eq 200", '"image/png"', '"set-cookie"', '"content-range"',
    '"cf-mitigated"', 'all(http.response.headers["cache-control"]', 'all(http.response.headers["vary"]']) {
    assert.ok(published.includes(condition), condition);
  }
  const rules = mainTf.split('resource "cloudflare_ruleset" "social_card_responses"')[1].split('resource "cloudflare_ruleset"')[0];
  assert.ok(rules.includes('and (${local.published_social_card})'));
  assert.ok(rules.includes('and not (${local.published_social_card})'));
  assert.match(rules, /s_maxage = \{ operation = "set", value = 86400, cloudflare_only = true \}/);
  assert.match(rules, /no_store = \{ operation = "set", cloudflare_only = true \}/);
});
