import { siteConfig } from "~/@/config/site";
import { SITEMAP_CHILDREN } from "~/@/lib/seo/sitemap-xml";
import { DATA_LICENCE_PATH, PRIVATE_CRAWL_ROOTS, STEERED_CRAWLERS } from "~/@/lib/seo/crawl-policy";

export const dynamic = "force-static";

// Explicit route handler instead of the typed app/robots.ts metadata route:
// MetadataRoute.Robots cannot express Content-Signal directives
// (https://contentsignals.org/), which agent-readiness scanners check for.
// This replaces both the old app/robots.ts and the stale public/robots.txt.

const PRIVATE_PATHS = [
  // Keep similarly named public URLs outside these segment boundaries.
  ...PRIVATE_CRAWL_ROOTS.flatMap((root) => [`${root}$`, `${root}?`, `${root}/`]),
  "/api/",
  "/embed/",
  "/subscribe/",
  "/metrics/",
  // Paths reserved for the strategy workspace's private pages. /strategies/my and
  // /strategies/compare are built; /strategies/alerts is not yet.
  // Each path names the whole segment: a bare "/strategies/my" is safe only
  // because no strategy slug starts with it (private-prefix.test.ts), and
  // "/strategies/mine" would have swallowed /strategies/minervini-trend-template.
  "/strategies/my",
  "/strategies/alerts",
  "/strategies/compare",
];

/**
 * Connect-RPC endpoints. Public, but they return protobuf-JSON — there is
 * nothing here a search engine can index, and every hit is pure crawl-budget
 * waste.
 *
 * These live at the ROOT (`/shorts.v1alpha1.StockService/GetStock`), not under
 * `/api/`, because `next.config.mjs` rewrites them straight through to
 * api.shorted.com.au for worker-cache hits. So the existing `Disallow: /api/`
 * never covered them, and Googlebot executes them while rendering.
 *
 * Measured on 2026-08-23, Googlebot on shorted.com.au over 24h:
 *   1,124 of 1,983 hits (56.7%) went to `/shorts.v1alpha1.*Service` paths.
 *   Actual content pages got ~19% (/shorts 198, /housing 89, /market 43,
 *   /reports 39, /compare 4) against a 8,748-URL sitemap.
 *
 * Blocking these is SAFE because every indexable surface is server-rendered —
 * verified against the raw HTML with no JS executed: /shorts/BHP carries the
 * company name and the live short percentage, /housing/<state>/<suburb> the
 * medians and prices, /economy/<state> the series values. The RPC calls
 * Googlebot makes are client-side hydration for charts, which are visual and
 * carry no indexable text.
 *
 * Do NOT add `/_next/` here — Google needs the JS and CSS to render the page,
 * and blocking it is a classic way to tank rendering.
 */
const RPC_PATHS = [
  "/shorts.v1alpha1.",
  "/marketdata.v1.",
  "/chat.v1.",
  "/register.v1.",
];

/**
 * Views that are one page under many URLs. The workspace selection (`?sel=`),
 * the strategy status and sort chips, and the notices feed's window are read
 * by islands and change nothing a crawler can index, yet every link that
 * carries one is a fresh URL to fetch. `?period=`
 * and `?view=` are NOT here: the chart share links carry them and must stay
 * fetchable by unfurlers (robots-rpc-disallow.test.ts).
 */
const VIEW_PARAMETERS = [
  "sel",
  "status",
  "sort",
  "window",
  "director",
  "issuer",
  "name",
];

function parameterisedViews(pathPattern: string) {
  return VIEW_PARAMETERS.flatMap((key) => [
    `${pathPattern}?${key}=`,
    `${pathPattern}?*&${key}=`,
  ]);
}

// These product sections carry the views described above. Their AI Allows
// outrank the generic query patterns, so use rules specific to their prefixes.
const AI_PARAMETERISED_VIEWS = [
  "/ownership",
  "/ownership/*",
  "/strategies",
  "/strategies/*",
].flatMap(parameterisedViews);

const AI_CRAWLERS = [
  "OAI-SearchBot",
  "GPTBot",
  "ChatGPT-User",
  "Google-Extended",
  "PerplexityBot",
  "ClaudeBot",
  "anthropic-ai",
  "CCBot",
];

/**
 * The sections an AI crawler may read. The group ends with `Disallow: /`, so
 * this list is the whole of what those agents get; under RFC 9309 the longest
 * matching rule wins, so each Allow beats that Disallow for its own prefix.
 * The homepage is `/$` on purpose: a bare `Allow: /` is a prefix of every
 * path and would allow everything (which it did until 2026-11-07).
 */
const AI_ALLOWED_PATHS = [
  "/$",
  "/shorts",
  "/shorts/",
  "/top",
  "/battlegrounds",
  "/statistics",
  "/scans",
  "/scans/",
  "/themes",
  "/themes/",
  "/pulse",
  "/pulse/",
  "/calculators",
  "/calculators/",
  "/templates",
  "/templates/",
  "/strategies",
  "/strategies/",
  "/industry",
  "/industry/",
  "/industry-intelligence",
  "/reports",
  "/reports/",
  "/market/",
  "/market",
  "/market-moves",
  "/screener",
  "/seasonality",
  "/compare",
  "/compare/",
  "/directory/",
  "/directory",
  "/housing/",
  "/housing",
  "/price-drops",
  "/price-drops/",
  "/economy/",
  "/economy",
  "/ownership/",
  "/ownership",
  "/politicians/",
  "/politicians",
  "/features",
  "/features/",
  "/glossary",
  "/glossary/",
  "/learn",
  "/learn/",
  "/faq",
  "/methodology",
  "/about",
  "/press",
  "/pricing",
  "/blog",
  "/blog/",
  "/docs/",
  // Machine-readable API discovery surfaces. `/.well-known/` covers the RFC
  // 9727 api-catalog and the MCP server card; both are rewritten to /api/agent/*
  // internally, but a crawler only ever sees the /.well-known/ URL, so this
  // Allow is sufficient and `Disallow: /api/` can stay.
  "/openapi.json",
  "/openapi.yaml",
  "/.well-known/",
  "/news/",
  "/news",
  "/insider-trading/",
  "/insider-trading",
  "/data",
  "/search",
  "/authors/",
  "/authors",
  "/llms.txt",
  "/llms-full.txt",
  "/ai.txt",
];

/**
 * Seconds between fetches asked of the AI group. ClaudeBot, Bingbot and CCBot
 * document honouring Crawl-delay; GPTBot does not, so this is a partial lever.
 * The edge rate limit on verified AI crawlers (terraform/modules/cloudflare-edge)
 * is the one that holds for every agent.
 */
const AI_CRAWL_DELAY_SECONDS = 5;


/**
 * Carved out of `Disallow: /api/` for EVERY user-agent.
 *
 * The MCP server lives at /api/mcp/mcp, inside the private `/api/` prefix. MCP
 * clients do not consult robots.txt — the protocol has no such step, and a
 * client only connects because a human or an agent framework pointed it there
 * from the server card. So this is not load-bearing for MCP itself.
 *
 * It is added anyway because some agent frameworks fetch robots.txt before ANY
 * request to a host, and a blanket `Disallow: /api/` would refuse the handshake
 * for an endpoint we advertise in llms.txt, the api-catalog and the server card.
 * Under RFC 9309 the longest matching rule wins, so this Allow beats the
 * Disallow without widening anything else under /api/.
 */
const MACHINE_ALLOWED_PATHS = ["/api/mcp/"];

export function GET() {
  // RPC paths are disallowed for AI crawlers too — the same reasoning applies:
  // the indexable content is in the HTML, and protobuf-JSON is not useful to
  // them either.
  const disallows = [...PRIVATE_PATHS, ...RPC_PATHS, ...parameterisedViews("/*")]
    .map((p) => `Disallow: ${p}`)
    .join("\n");
  const machineAllows = MACHINE_ALLOWED_PATHS.map((p) => `Allow: ${p}`).join(
    "\n",
  );

  const body = `# robots.txt for ${siteConfig.url}
# Official ASIC short position data for ASX stocks — we WANT this content
# discoverable and usable by search engines and AI systems (see /ai.txt).
# Bulk or programmatic access: ${siteConfig.url}${DATA_LICENCE_PATH}

User-Agent: *
Allow: /
${machineAllows}
${disallows}

# Content Signals (https://contentsignals.org/) — consistent with /ai.txt
Content-Signal: search=yes, ai-input=yes, ai-train=yes

# AI crawlers — welcome on the content sections listed, nowhere else.
${AI_CRAWLERS.map((ua) => `User-Agent: ${ua}`).join("\n")}
Crawl-delay: ${AI_CRAWL_DELAY_SECONDS}
${AI_ALLOWED_PATHS.map((p) => `Allow: ${p}`).join("\n")}
${machineAllows}
${disallows}
${AI_PARAMETERISED_VIEWS.map((path) => `Disallow: ${path}`).join("\n")}
Disallow: /

# Crawlers steered to the data-licence page (the edge redirects them there too).
${STEERED_CRAWLERS.map((ua) => `User-Agent: ${ua}`).join("\n")}
Allow: ${DATA_LICENCE_PATH}
Disallow: /

Host: ${siteConfig.url}
# /sitemap.xml is a sitemapindex; the children are listed too so a crawler that
# does not follow index files still finds every section.
Sitemap: ${siteConfig.url}/sitemap.xml
${SITEMAP_CHILDREN.map((child) => `Sitemap: ${siteConfig.url}/${child}`).join("\n")}
`;

  return new Response(body, {
    headers: {
      "Content-Type": "text/plain",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
