// Regression coverage for the SBFM skip rule that keeps our PUBLISHED
// machine-readable surfaces fetchable by non-browser clients.
//
// Context (measured against prod 2026-08-27 with `-A 'my-app/1.0'`):
// `cloudflare_bot_management.ai_crawl_control` sets
// `sbfm_definitely_automated = "managed_challenge"`, so every non-verified
// automated client gets `403 / cf-mitigated: challenge` on any path SBFM does
// not consider a static resource. Cloudflare's static-resource bypass is
// extension-based (`.txt` yes, `.json`/`.yaml`/`.md`/`.xml` no) plus the
// `/.well-known/` path prefix — which is exactly why `/llms.txt`,
// `/robots.txt` and `/.well-known/*` returned 200 while `/openapi.json`,
// `/openapi.yaml` and `/docs/api.md` returned 403.
//
// The only supported way to carve exceptions out of SBFM is a WAF custom rule
// with the `skip` action, which is the rule asserted below. These tests parse
// the Terraform expression and EVALUATE it, so a path silently dropping out of
// the exemption fails here rather than in production.
//
// Run: node --test terraform/modules/cloudflare-edge/security-skip-expression.test.mjs

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const mainTf = readFileSync(new URL("./main.tf", import.meta.url), "utf8");

const SKIP_RULE_DESCRIPTION_PREFIX = "Allow non-verified feed readers";

/**
 * Pull the heredoc `expression` belonging to the rule whose description starts
 * with `descriptionPrefix`.
 */
function skipExpressionForDescription(descriptionPrefix) {
  const descriptionIndex = mainTf.indexOf(`description = "${descriptionPrefix}`);
  assert.ok(descriptionIndex > 0, `rule "${descriptionPrefix}…" should be present`);

  const expressionStart = mainTf.lastIndexOf("expression  = <<-EOT", descriptionIndex);
  assert.ok(
    expressionStart > 0 && expressionStart < descriptionIndex,
    "rule should carry a heredoc expression",
  );

  const bodyStart = mainTf.indexOf("\n", expressionStart) + 1;
  const bodyEnd = mainTf.indexOf("EOT", bodyStart);
  assert.ok(bodyEnd > bodyStart, "heredoc should terminate");

  return mainTf.slice(bodyStart, bodyEnd);
}

// ---------------------------------------------------------------------------
// A deliberately tiny evaluator for the Cloudflare rules-language subset used
// by these rules: parentheses, `and`/`or`, `<field> eq "<literal>"`,
// `<field> contains "<literal>"` and `starts_with(<field>, "<literal>")`.
// Anything outside that subset throws, so the test can never quietly "pass" on
// an expression it does not understand.
// ---------------------------------------------------------------------------

function tokenize(expression) {
  const tokens = [];
  const pattern =
    /\(|\)|,|\band\b|\bor\b|starts_with|ends_with|\beq\b|\bcontains\b|"((?:[^"\\]|\\.)*)"|[A-Za-z_][A-Za-z0-9_.]*/g;
  let match;
  let consumed = 0;
  let cursor = 0;

  while ((match = pattern.exec(expression)) !== null) {
    // Everything skipped between matches must be whitespace — otherwise the
    // expression contains syntax this evaluator does not model.
    const gap = expression.slice(cursor, match.index);
    assert.equal(gap.trim(), "", `unsupported token near: ${gap.trim()}`);
    cursor = match.index + match[0].length;
    consumed += match[0].length;

    if (match[1] !== undefined) {
      tokens.push({ type: "string", value: match[1] });
    } else {
      tokens.push({ type: "symbol", value: match[0] });
    }
  }

  assert.equal(expression.slice(cursor).trim(), "", "trailing unsupported tokens");
  assert.ok(consumed > 0, "expression should not be empty");
  return tokens;
}

function parse(tokens) {
  let position = 0;

  const peek = () => tokens[position];
  const next = () => tokens[position++];
  const expect = (value) => {
    const token = next();
    assert.ok(token && token.value === value, `expected ${value}, got ${token?.value}`);
    return token;
  };

  function parsePrimary() {
    const token = peek();
    assert.ok(token, "unexpected end of expression");

    if (token.value === "(") {
      next();
      const inner = parseOr();
      expect(")");
      return inner;
    }

    if (token.value === "starts_with" || token.value === "ends_with") {
      const fn = next().value;
      expect("(");
      const field = next();
      expect(",");
      const literal = next();
      expect(")");
      assert.equal(literal.type, "string", `${fn} needs a string literal`);
      return (request) => {
        const val = String(readField(request, field.value));
        return fn === "starts_with" ? val.startsWith(literal.value) : val.endsWith(literal.value);
      };
    }

    // `<field> eq "<literal>"` or `<field> contains "<literal>"`
    const field = next();
    assert.equal(field.type, "symbol", `expected a field, got ${field.value}`);
    const operator = next();
    assert.ok(
      operator && (operator.value === "eq" || operator.value === "contains"),
      `expected eq or contains, got ${operator?.value}`,
    );
    const literal = next();
    assert.equal(literal.type, "string", `${operator.value} needs a string literal`);
    if (operator.value === "contains") {
      return (request) => String(readField(request, field.value)).includes(literal.value);
    }
    return (request) => readField(request, field.value) === literal.value;
  }

  function parseAnd() {
    let left = parsePrimary();
    while (peek()?.value === "and") {
      next();
      const right = parsePrimary();
      const previous = left;
      left = (request) => previous(request) && right(request);
    }
    return left;
  }

  function parseOr() {
    let left = parseAnd();
    while (peek()?.value === "or") {
      next();
      const right = parseAnd();
      const previous = left;
      left = (request) => previous(request) || right(request);
    }
    return left;
  }

  const evaluate = parseOr();
  assert.equal(position, tokens.length, "unconsumed tokens in expression");
  return evaluate;
}

function readField(request, field) {
  switch (field) {
    case "http.host":
      return request.host;
    case "http.request.uri.path":
      return request.path;
    case "http.request.method":
      return request.method ?? "GET";
    case "http.request.uri.query":
      // Cloudflare's field is the query string without its leading "?".
      return request.query ?? "";
    default:
      throw new Error(`unsupported field: ${field}`);
  }
}

function compile(expression) {
  return parse(tokenize(expression));
}

const skips = compile(skipExpressionForDescription(SKIP_RULE_DESCRIPTION_PREFIX));

const FRONTEND_HOSTS = ["shorted.com.au", "www.shorted.com.au"];

function skipsOnFrontend(path) {
  return FRONTEND_HOSTS.every((host) => skips({ host, path }));
}

// ---------------------------------------------------------------------------
// Positive cases — everything the discovery spine advertises to agents.
// ---------------------------------------------------------------------------

const EXEMPT_PATHS = [
  // Pre-existing coverage; regression-guarded so a rewrite cannot drop them.
  "/sitemap.xml",
  "/feed.xml",
  // The OpenAPI document, in both renditions. `Link: rel=service-desc` points
  // at /openapi.json, so a 403 here breaks RFC 9727 discovery outright.
  "/openapi.json",
  "/openapi.yaml",
  // The JS-free markdown API reference and the rest of the public docs tree.
  "/docs/api.md",
  "/docs/api",
  "/docs/api-reference",
  "/docs/llm-context",
  "/docs/llm-context-raw",
  "/docs/api/clients",
  // Well-known discovery documents. Cloudflare's static-resource bypass covers
  // /.well-known/ implicitly today; we name it so the contract is ours.
  "/.well-known/api-catalog",
  "/.well-known/ai-plugin.json",
  "/.well-known/mcp/server-card.json",
  // Documented public GET in the OpenAPI spec: filters a hardcoded in-memory
  // list, mutates nothing, and keeps its own app-layer rate limit.
  "/api/search/stocks",
  "/privacy",
  "/privacy/",
  "/terms",
  "/terms/",
  "/faq",
  "/faq/",
  "/blog/shorted-custom-dashboards/llm",
  "/blog/asx-short-interest-going-into-2027/llm",
];

for (const path of EXEMPT_PATHS) {
  test(`SBFM skip covers ${path} on both frontend hosts`, () => {
    assert.equal(
      skipsOnFrontend(path),
      true,
      `${path} is advertised to agents but would be managed-challenged`,
    );
  });
}

// ---------------------------------------------------------------------------
// Negative cases — the exemption must stay narrow. These are genuinely
// non-public or state-changing paths and must still face SBFM.
// ---------------------------------------------------------------------------

const STILL_CHALLENGED_PATHS = [
  "/admin/register/politicians", // operator console
  "/admin/jobs",
  "/api/stripe/webhook", // takes money
  "/api/admin/broadcast", // sends email
  "/api/user/api-keys", // mints credentials
  "/api/search/stocks/export", // not the documented endpoint
  "/docs", // only the /docs/ TREE is exempt, not a prefix match on "/docs…"
  "/docsecret", // guards against a `starts_with(…, "/docs")` slip
  "/.well-knownsomething", // guards against a missing trailing slash
  "/openapi.json.bak",
  "/privacy/export",
  "/terms-admin",
  "/faq/api-keys",
  "/blog/shorted-custom-dashboards", // HTML blog posts stay under SBFM
  "/blog/shorted-custom-dashboards/llms", // only exact /llm suffix skips
  "/shorts/LYC/llm", // only /blog/*/llm skips
];

test("blog /llm markdown endpoints exempt only GET and HEAD", () => {
  for (const host of FRONTEND_HOSTS) {
    const path = "/blog/shorted-custom-dashboards/llm";
    for (const method of ["GET", "HEAD"]) assert.equal(skips({ host, path, method }), true);
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) assert.equal(skips({ host, path, method }), false);
  }
});

test("public listing pages exempt only GET and HEAD", () => {
  for (const host of FRONTEND_HOSTS) {
    for (const path of ["/privacy", "/privacy/", "/terms", "/terms/", "/faq", "/faq/"]) {
      for (const method of ["GET", "HEAD"]) assert.equal(skips({ host, path, method }), true);
      for (const method of ["POST", "PUT", "PATCH", "DELETE"]) assert.equal(skips({ host, path, method }), false);
    }
  }
});

// ---------------------------------------------------------------------------
// Child sitemaps. /sitemap.xml is a sitemapindex; a crawler that reads it and
// is then challenged on every child has no sitemap at all (each child answered
// 403 cf-mitigated: challenge on 2026-12-02 while the index answered 200).
// The rule names each child by exact path, and the list is held equal to the
// web app's registry, so a new child cannot ship without its line in the rule
// and a line cannot outlive the child it was written for.
// ---------------------------------------------------------------------------

const WEB_ROOT = new URL("../../../web/src/", import.meta.url);

function registeredSitemapChildren() {
  const source = readFileSync(new URL("@/lib/seo/sitemap-xml.ts", WEB_ROOT), "utf8");
  const registry = source.match(/export const SITEMAP_CHILDREN = \[([^\]]*)\] as const;/);
  assert.ok(registry, "SITEMAP_CHILDREN should be a literal array in sitemap-xml.ts");
  const names = [...registry[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  assert.ok(names.length > 0, "SITEMAP_CHILDREN should not be empty");
  return names.map((name) => `/${name}`).sort();
}

function sitemapChildRouteDirs() {
  return readdirSync(new URL("app/", WEB_ROOT), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^sitemap-.+\.xml$/.test(entry.name))
    .map((entry) => `/${entry.name}`)
    .sort();
}

const skipExpression = skipExpressionForDescription(SKIP_RULE_DESCRIPTION_PREFIX);

// Every string literal in the rule that mentions a sitemap, whatever operator
// it sits under.
const sitemapLiterals = tokenize(skipExpression)
  .filter((token) => token.type === "string" && token.value.includes("sitemap"))
  .map((token) => token.value)
  .sort();

test("the skipped child sitemaps are exactly the web app's registered children", () => {
  const registered = registeredSitemapChildren();
  assert.deepEqual(sitemapChildRouteDirs(), registered, "registry and route directories disagree");
  assert.deepEqual(
    sitemapLiterals,
    ["/sitemap.xml", ...registered].sort(),
    "the SBFM skip rule and SITEMAP_CHILDREN disagree: add or remove the child's line in main.tf",
  );
});

test("sitemaps are matched by exact path, never by prefix or substring", () => {
  for (const literal of sitemapLiterals) {
    assert.match(
      skipExpression,
      new RegExp(`http\\.request\\.uri\\.path eq "${literal.replaceAll(".", "\\.")}"`),
      `${literal} must be an exact path match`,
    );
  }
  assert.doesNotMatch(skipExpression, /(starts_with|ends_with|contains|matches|wildcard)[^\n]*sitemap/);
});

test("each child sitemap is skipped on GET and HEAD only, on the frontend hosts only", () => {
  for (const path of registeredSitemapChildren()) {
    for (const host of FRONTEND_HOSTS) {
      for (const method of ["GET", "HEAD"]) {
        assert.equal(skips({ host, path, method }), true, `${method} ${path}`);
      }
      for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
        assert.equal(skips({ host, path, method }), false, `${method} ${path}`);
      }
    }
    for (const host of ["api.shorted.com.au", "evil.example.com"]) {
      assert.equal(skips({ host, path }), false, `${host}${path}`);
    }
  }
});

test("no sitemap lookalike gains the skip", () => {
  for (const path of [
    "/sitemap-core.xml/",
    "/sitemap-core.xml.bak",
    "/sitemap-core",
    "/sitemap-core.XML",
    "/sitemap-admin.xml",
    "/sitemap-0.xml",
    "/sitemap-.xml",
    "/sitemap",
    "/sitemap/",
    "/sitemap.xml/",
    "/admin/sitemap-core.xml",
    "/api/sitemap-core.xml",
    "//sitemap-core.xml",
  ]) {
    for (const host of FRONTEND_HOSTS) {
      assert.equal(skips({ host, path }), false, path);
    }
  }
});

for (const path of STILL_CHALLENGED_PATHS) {
  test(`SBFM skip does NOT cover ${path}`, () => {
    for (const host of FRONTEND_HOSTS) {
      assert.equal(
        skips({ host, path }),
        false,
        `${path} must remain behind Super Bot Fight Mode`,
      );
    }
  });
}

test("SBFM skip is scoped to the frontend hosts only", () => {
  for (const path of EXEMPT_PATHS) {
    assert.equal(
      skips({ host: "api.shorted.com.au", path }),
      false,
      "the API host has its own skip rule; this one must not widen it",
    );
    assert.equal(skips({ host: "evil.example.com", path }), false);
  }
});

test("the skip only drops bot/security checks, never WAF or rate limiting", () => {
  const descriptionIndex = mainTf.indexOf(
    `description = "${SKIP_RULE_DESCRIPTION_PREFIX}`,
  );
  const ruleEnd = mainTf.indexOf("\n    },", descriptionIndex);
  const actionParameters = mainTf.slice(descriptionIndex, ruleEnd);

  assert.match(actionParameters, /phases\s+=\s+\["http_request_sbfm"\]/);
  assert.match(actionParameters, /products\s+=\s+\["bic",\s*"securityLevel"\]/);
  assert.doesNotMatch(
    actionParameters,
    /http_ratelimit/,
    "the documentation exemption must never skip rate limiting",
  );
  assert.doesNotMatch(
    actionParameters,
    /http_request_firewall_managed/,
    "the documentation exemption must never skip managed WAF rules",
  );
});

test("Super Bot Fight Mode remains the thing being skipped, not disabled", () => {
  // If any of these drift, the exemption above is solving the wrong problem.
  assert.match(mainTf, /sbfm_definitely_automated\s+=\s+"managed_challenge"/);
  assert.match(mainTf, /sbfm_verified_bots\s+=\s+"allow"/);
  assert.match(mainTf, /sbfm_static_resource_protection\s+=\s+false/);
});

// ---------------------------------------------------------------------------
// The app API/RPC rule. The Discord bot's interactions endpoint is the newest
// path in it: Discord's servers are an automated client, so without the skip
// every slash command would get a managed challenge instead of the bot, and
// the developer portal would refuse the endpoint URL. The route verifies each
// request's Ed25519 signature, so the skip opens nothing unsigned.
// ---------------------------------------------------------------------------

const appApiSkips = compile(
  skipExpressionForDescription("Allow app API/RPC traffic"),
);

test("app API skip covers the Discord interactions endpoint on both frontend hosts", () => {
  for (const host of FRONTEND_HOSTS) {
    assert.equal(appApiSkips({ host, path: "/api/discord/interactions" }), true);
  }
});

test("app API skip covers the Activity's proxy-auth check, which Discord's proxy forwards", () => {
  for (const host of FRONTEND_HOSTS) {
    assert.equal(appApiSkips({ host, path: "/api/discord/activity" }), true);
  }
});

test("app API skip still covers the RPC paths it always did", () => {
  for (const path of [
    "/shorts.v1alpha1.StockService/GetStock",
    "/api/auth/session",
    "/api/market-data/historical",
    "/api/revalidate",
    "/api/static-pages/warm-cache",
  ]) {
    for (const host of FRONTEND_HOSTS) {
      assert.equal(appApiSkips({ host, path }), true, path);
    }
  }
});

// The one-click unsubscribe routes (RFC 8058). Mail providers POST them from
// their servers, so SBFM must not challenge the POST. Only the POST is skipped:
// the routes act on POST alone, and a link scanner's GET keeps the challenge.
test("app API skip covers the one-click unsubscribe routes on POST", () => {
  for (const path of ["/api/alerts/unsubscribe", "/api/unsubscribe"]) {
    for (const host of FRONTEND_HOSTS) {
      assert.equal(appApiSkips({ host, path, method: "POST" }), true, path);
    }
  }
});

test("app API skip leaves the one-click unsubscribe routes challenged on GET", () => {
  for (const path of ["/api/alerts/unsubscribe", "/api/unsubscribe"]) {
    for (const host of FRONTEND_HOSTS) {
      assert.equal(appApiSkips({ host, path, method: "GET" }), false, path);
    }
  }
});

test("app API skip does not cover lookalikes of the unsubscribe routes", () => {
  for (const path of [
    "/api/alerts/unsubscribe/extra",
    "/api/alerts/unsubscribex",
    "/api/unsubscribe/extra",
    "/api/unsubscribex",
    "/unsubscribe",
  ]) {
    for (const host of FRONTEND_HOSTS) {
      assert.equal(appApiSkips({ host, path, method: "POST" }), false, path);
    }
  }
  assert.equal(
    appApiSkips({ host: "evil.example.com", path: "/api/unsubscribe", method: "POST" }),
    false,
  );
});

test("app API skip does not cover lookalikes of the Discord path", () => {
  for (const path of ["/api/discord", "/api/discordx/interactions", "/discord/interactions"]) {
    for (const host of FRONTEND_HOSTS) {
      assert.equal(appApiSkips({ host, path }), false, path);
    }
  }
  assert.equal(
    appApiSkips({ host: "evil.example.com", path: "/api/discord/interactions" }),
    false,
  );
});

// ---------------------------------------------------------------------------
// The Discord Activity. Discord's proxy fetches it from its own servers, an
// automated client, so without this rule the Activity is Cloudflare's
// "Just a moment..." page (both paths answered 403 cf-mitigated: challenge,
// 2026-10-23). It opens two documents and no more: the homepage only when it
// carries Discord's launch parameters, and the Activity page.
// ---------------------------------------------------------------------------

const activitySkips = compile(
  skipExpressionForDescription("Allow the Discord Activity"),
);

// What Discord sends: the mapping's root with its launch parameters.
const LAUNCH_QUERY =
  "instance_id=i-1234-gc-5678&location_id=gc-1&launch_id=99&referrer_id=1&custom_id=activity%3ABHP%3Acombined%3A6m&frame_id=abc123&platform=desktop";

test("Activity skip covers Discord's launch of the homepage on both frontend hosts", () => {
  for (const host of FRONTEND_HOSTS) {
    assert.equal(activitySkips({ host, path: "/", query: LAUNCH_QUERY }), true);
    assert.equal(
      activitySkips({ host, path: "/", query: "frame_id=x&instance_id=y" }),
      true,
    );
  }
});

test("Activity skip covers the Activity page, with or without a query", () => {
  for (const host of FRONTEND_HOSTS) {
    assert.equal(activitySkips({ host, path: "/embed/discord" }), true);
    assert.equal(
      activitySkips({ host, path: "/embed/discord", query: LAUNCH_QUERY }),
      true,
    );
  }
});

test("Activity skip leaves the homepage challenged without BOTH launch parameters", () => {
  for (const query of ["", "frame_id=x", "instance_id=y", "utm_source=discord"]) {
    for (const host of FRONTEND_HOSTS) {
      assert.equal(activitySkips({ host, path: "/", query }), false, `/?${query}`);
    }
  }
});

test("Activity skip opens no other page, whatever its query", () => {
  for (const path of [
    "/shorts/BHP",
    "/embed/chart",
    "/embed/discordx",
    "/embed/discord/extra",
    "/embed",
    "/admin/jobs",
  ]) {
    for (const host of FRONTEND_HOSTS) {
      assert.equal(activitySkips({ host, path, query: LAUNCH_QUERY }), false, path);
    }
  }
  for (const host of ["api.shorted.com.au", "evil.example.com"]) {
    assert.equal(activitySkips({ host, path: "/embed/discord" }), false, host);
    assert.equal(activitySkips({ host, path: "/", query: LAUNCH_QUERY }), false, host);
  }
});

test("the Activity skip only drops bot/security checks, never WAF or rate limiting", () => {
  const descriptionIndex = mainTf.indexOf(`description = "Allow the Discord Activity`);
  const ruleEnd = mainTf.indexOf("\n    },", descriptionIndex);
  const actionParameters = mainTf.slice(descriptionIndex, ruleEnd);

  assert.match(actionParameters, /phases\s+=\s+\["http_request_sbfm"\]/);
  assert.match(actionParameters, /products\s+=\s+\["bic",\s*"securityLevel"\]/);
  assert.doesNotMatch(actionParameters, /http_ratelimit/);
  assert.doesNotMatch(actionParameters, /http_request_firewall_managed/);
});
