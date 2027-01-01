// @ts-nocheck
/**
 * Run `build` or `dev` with `SKIP_ENV_VALIDATION` to skip env validation. This is especially useful
 * for Docker builds.
 */
await import("./src/env.js");

import packageJson from "./package.json" with { type: "json" };
import { legacyTabRedirects } from "./src/config/stock-tab-redirects.mjs";
import { strategyRedirects } from "./src/config/strategy-redirects.mjs";
import { discordActivityRedirect } from "./src/config/discord-activity.mjs";
import { buildIdentityEnv } from "./src/config/build-identity.mjs";
import { upliftRewrites } from "./src/config/uplift-rewrites.mjs";
import { takeSourceMaps } from "./src/config/source-maps.mjs";
import { execSync } from "child_process";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Version from git if available, fallback to package.json
let gitVersion;
try {
  gitVersion = execSync("git describe --tags --always --dirty", {
    encoding: "utf8",
  }).trim();
} catch (e) {
  console.warn(
    "Git not available, using package.json version:",
    packageJson.version,
  );
}

// The build identity /api/version reports (src/config/build-identity.mjs).
// It is baked into the artifact through `env` below, not read at runtime.
const buildIdentityValues = buildIdentityEnv({
  env: process.env,
  now: new Date(),
  gitVersion,
  packageVersion: packageJson.version,
});

// A production build on a machine with little memory (docs/web-ui-uplift.md, "Building it").
const LEAN_BUILD = process.env.SHORTED_LEAN_BUILD === "1";

// Where a release wants the browser code's source maps (src/config/source-maps.mjs). Unset: none.
const SOURCE_MAPS_DIR = process.env.SHORTED_SOURCE_MAPS_DIR;

// Bundle analyzer configuration (optional - only if installed)
// Install with: npm install --save-dev @next/bundle-analyzer
/**@type {(config: import("next").NextConfig) => import("next").NextConfig} */
let withBundleAnalyzer = (config) => config;
if (process.env.ANALYZE === "true") {
  try {
    const analyzer = await import("@next/bundle-analyzer");
    withBundleAnalyzer = analyzer.default({ enabled: true });
  } catch (e) {
    console.warn("Bundle analyzer not installed, skipping...");
  }
}
/** @type {import("next").NextConfig} */
const normalizeApiBaseUrl = (value) => {
  const compact = value?.trim().replace(/\s+/g, "");
  if (!compact) return undefined;
  return compact.replace(/\/+$/, "");
};

const firstNonEmpty = (...values) => {
  for (const value of values) {
    const normalized = normalizeApiBaseUrl(value);
    if (normalized) return normalized;
  }
  return undefined;
};

// Browser rewrites should flow through the public API hostname so client-side
// reads hit the Cloudflare Worker cache. Server actions use direct origins via
// src/app/actions/config.ts.
const shortsApiUrl =
  firstNonEmpty(
    process.env.NEXT_PUBLIC_API_URL,
    process.env.SHORTS_API_URL,
    process.env.NEXT_PUBLIC_SHORTS_SERVICE_ENDPOINT,
    process.env.SHORTS_SERVICE_ENDPOINT,
  ) ?? "http://localhost:9091";
const edgeApiUrl =
  firstNonEmpty(
    process.env.NEXT_PUBLIC_EDGE_API_URL,
    process.env.SHORTED_EDGE_API_URL,
    process.env.SHORTS_EDGE_API_URL,
  ) ?? "https://api.shorted.com.au";
// Firebase auth-helper origin for the same-origin sign-in popup. When
// NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN is set to shorted.com.au, the SDK loads
// /__/auth/* from OUR domain and this rewrite proxies it to the real helper
// on <project>.firebaseapp.com — removing the cross-origin iframe handshake
// (~0.5-2s) from signInWithPopup. Inert until the env var is flipped.
// Prereqs before flipping: shorted.com.au in Firebase authorized domains AND
// https://shorted.com.au/__/auth/handler added to the OAuth client's
// redirect URIs.
const firebaseAuthHelperOrigin = `https://${
  (process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "rosy-clover-477102-t5")
    .trim()
    .replace(/\s+/g, "")
}.firebaseapp.com`;

const config = {
  output: "standalone", // Enable standalone mode for Docker
  // On non-Vercel standalone deployments (DeepHost on Omega VKE), share ISR
  // pages across replicas via Redis L2 while keeping Vercel's native ISR
  // cache untouched.
  ...(process.env.VERCEL !== "1" &&
  process.env.NODE_ENV === "production" &&
  process.env.DISABLE_REDIS_CACHE_HANDLER !== "1"
    ? {
        cacheHandler: path.join(__dirname, "cache-handler.cjs"),
        cacheMaxMemorySize: 64 * 1024 * 1024,
      }
    : {}),
  poweredByHeader: false,
  // Prebuilt Vercel releases must carry the same ID in the framework and
  // Build Output API so a browser stays on the deployment that served it.
  deploymentId: process.env.NEXT_DEPLOYMENT_ID || undefined,
  // Bake the build identity into the artifact: runtime env changes cannot make
  // an old build report a newer release. These values are public metadata.
  env: buildIdentityValues,
  // Proxy Connect-RPC and backend API requests to avoid CORS issues.
  // Client-side code uses relative URLs; Next.js rewrites proxy them to the backend.
  async headers() {
    return [
      // Only published ISR documents on these opt-in public routes are eligible at Cloudflare.
      ...[
        "/shorts/:code([A-Z0-9]{1,4})",
        "/shorts/:code([A-Z0-9]{1,4})/:tab(company|news|financials|short-interest|strategy|community)",
      ].map((source) => ({
        source,
        headers: [{ key: "X-Shorted-Document", value: "public-stock-isr-v1" }],
      })),
      ...[
        "/",
        "/top",
        "/shorts",
        "/stocks",
        "/battlegrounds",
        "/squeeze-radar",
        "/squeeze",
        "/capital-raisings",
        "/short-flow",
        "/cash-runway",
        "/screener",
        "/market",
        "/market/:date([0-9]{4}-[0-9]{2}-[0-9]{2})",
        "/market-moves",
        "/price-drops",
        "/scans",
        "/scans/:slug",
        "/statistics",
        "/themes",
        "/themes/:slug",
        "/reports",
        "/reports/:path*",
        "/news",
        "/news/:slug",
        "/blog",
        "/blog/:path*",
        "/learn",
        "/learn/:slug",
        "/authors",
        "/authors/:slug",
        "/features",
        "/features/:slug",
        "/calculators",
        "/calculators/:path*",
        "/templates",
        "/insider-trading",
        "/insider-trading/:stockCode([A-Z0-9]{1,4})",
        "/industry-intelligence",
        "/industry/:slug",
        "/housing",
        "/housing/calculators",
        "/housing/capitals",
        "/housing/capitals/:slug",
        "/housing/rankings",
        "/housing/rankings/:slug",
        "/housing/property/:addressKey",
        "/housing/:state(act|nsw|nt|qld|sa|tas|vic|wa)/council",
        "/housing/:state(act|nsw|nt|qld|sa|tas|vic|wa)/council/:slug",
        "/housing/:state(act|nsw|nt|qld|sa|tas|vic|wa)/:suburb",
        "/economy",
        "/economy/:state(act|nsw|nt|qld|sa|tas|vic|wa)",
        "/economy/:state(act|nsw|nt|qld|sa|tas|vic|wa)/:topic",
        "/politicians",
        "/politicians/:path*",
        "/ownership",
        "/ownership/:section(notices|stocks|map|activity|funds|holders|changes)",
        "/ownership/funds/:fund",
        "/ownership/stocks/:code([A-Z0-9]{1,4})",
        "/ownership/traders",
        "/ownership/traders/:slug",
        "/ownership/traders/australia",
        "/ownership/traders/australia/:slug",
        "/ownership/traders/asx/:code([A-Z0-9]{1,4})",
        "/ownership/traders/asx/:code([A-Z0-9]{1,4})/holders",
        "/ownership/connections/explore",
        "/ownership/connections/explore/:path*",
        "/strategies",
        "/strategies/changelog",
        "/strategies/compare",
        "/strategies/short-backtest",
        "/strategies/:strategy(zanger-breakout|canslim|minervini-trend-template|crowded-short-breakout|quality-compounders)",
        "/strategies/:strategy(zanger-breakout|canslim|minervini-trend-template|crowded-short-breakout|quality-compounders)/:tab(signals|rules|backtest|trades)",
        "/compare",
        "/compare/:pair",
        "/directory",
        "/directory/:letter",
        "/glossary",
        "/glossary/:term",
        "/pulse",
        "/pulse/digest",
        "/pulse/divergence",
        "/seasonality",
        "/methodology",
        "/metrics",
        "/pricing",
        "/privacy",
        "/terms",
        "/disclaimer",
        "/roadmap",
        "/technology",
        "/about",
        "/faq",
        "/press",
        "/data",
        "/docs",
        "/docs/:path*",
      ].map((source) => ({
        source,
        headers: [{ key: "X-Shorted-Document", value: "public-isr-v1" }],
      })),
      {
        // RFC 8288 Link headers for agent discovery (api-catalog per RFC 9727)
        source: "/",
        headers: [
          {
            key: "Link",
            value:
              '</.well-known/api-catalog>; rel="api-catalog", </openapi.json>; rel="service-desc"; type="application/json", </docs/api>; rel="service-doc"',
          },
        ],
      },
      {
        // An agent that lands on the docs (from a search result, a citation, or
        // llms.txt) should be one header away from the machine-readable spec
        // and the JS-free markdown twin, without parsing HTML.
        source: "/docs/:path*",
        headers: [
          {
            key: "Link",
            value:
              '</.well-known/api-catalog>; rel="api-catalog", </openapi.json>; rel="service-desc"; type="application/json", </docs/api.md>; rel="alternate"; type="text/markdown"',
          },
        ],
      },
      {
        // The chart share page (/chart/CODE) is noindex in its metadata too.
        // The header is what a crawler reads without rendering the page, and
        // it still holds on Next 15, where a dynamic page can stream its
        // metadata past </head>. `:code` is one path segment, so the card at
        // /chart/CODE/image is outside this rule: unfurlers fetch that one and
        // it carries no robots header.
        source: "/chart/:code",
        headers: [{ key: "X-Robots-Tag", value: "noindex, follow" }],
      },
      {
        // HSTS for every path. All subdomains (api, www) are HTTPS via
        // Cloudflare; preload directive included but hstspreload.org
        // submission is a separate manual step.
        source: "/:path*",
        headers: [
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
        ],
      },
      {
        // Enforced Content-Security-Policy.
        //
        // Scoped to everything EXCEPT /embed/* via negative lookahead: embed
        // routes need `frame-ancestors *` to be iframe-embeddable, and emitting
        // a second CSP header there (the browser intersects multiple CSPs) with
        // a global `frame-ancestors 'self'` would silently break embedding.
        //
        // 'unsafe-inline' / 'unsafe-eval' are required by Next.js hydration and
        // GTM. `frame-src` allowlists the Firebase Auth handler iframe used by
        // signInWithPopup (authDomain *.firebaseapp.com) and Google accounts —
        // without it, Google sign-in breaks. `connect-src https:` covers the
        // Connect-RPC API, Firebase, Algolia and Upstash (proxied via API routes).
        // Promoted from Content-Security-Policy-Report-Only after auditing every
        // external origin the app loads (Feb–Jun 2026).
        source: "/((?!embed).*)",
        headers: [
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://*.googletagmanager.com https://*.google-analytics.com https://va.vercel-scripts.com https://*.cloudflareinsights.com https://cdn.flaggr.dev https://apis.google.com https://accounts.google.com https://www.gstatic.com",
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "img-src 'self' data: blob: https:",
              "font-src 'self' data: https://fonts.gstatic.com",
              "connect-src 'self' https:",
              "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com https://*.google.com",
              "frame-ancestors 'self'",
              "object-src 'none'",
              "base-uri 'self'",
            ].join("; "),
          },
        ],
      },
      {
        source: "/_next/static/:path*",
        headers: [
          {
            key: "Cache-Control",
            // Prod chunks are content-hashed → safe to cache immutably forever.
            // Dev chunks have STABLE names, so `immutable` makes the browser pin
            // stale chunks for a year (breaks HMR/refresh) — never cache in dev.
            value:
              process.env.NODE_ENV === "production"
                ? "public, max-age=31536000, immutable"
                : "no-store, must-revalidate",
          },
        ],
      },
      {
        source: "/fonts/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      {
        source: "/images/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=86400, stale-while-revalidate=604800",
          },
        ],
      },
      {
        source: "/assets/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, stale-while-revalidate=604800",
          },
        ],
      },
      {
        source: "/geo/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=86400, s-maxage=31536000, stale-while-revalidate=604800",
          },
        ],
      },
      {
        source: "/housing-icons/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      {
        // Security headers for all routes
        source: "/:path*",
        headers: [
          {
            key: "X-Frame-Options",
            value: "SAMEORIGIN",
          },
          {
            // Legacy header — a no-op on modern browsers (which dropped the XSS
            // auditor) but still graded by scanners; harmless and the safe value
            // for the older browsers that honour it.
            key: "X-XSS-Protection",
            value: "1; mode=block",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
      {
        // Allow embedding of /embed/* routes in iframes (overrides SAMEORIGIN
        // above). These routes are excluded from the global enforced CSP, so
        // they carry their own full policy here — identical hardening but with
        // `frame-ancestors *` so the chart widgets are embeddable anywhere.
        source: "/embed/:path*",
        headers: [
          {
            // NOTE: third-party framing is granted by `frame-ancestors *` in
            // the CSP below, NOT by this header. "ALLOWALL" is not a valid
            // X-Frame-Options token and every browser ignores it; it is kept
            // only so this route does not inherit the global SAMEORIGIN (a
            // more specific Next header rule REPLACES the global one for the
            // same key rather than appending, so exactly one XFO is served).
            // Verified 2026-07-28 by framing /embed/chart from example.com.
            key: "X-Frame-Options",
            value: "ALLOWALL",
          },
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://*.googletagmanager.com https://*.google-analytics.com https://va.vercel-scripts.com https://*.cloudflareinsights.com https://cdn.flaggr.dev",
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "img-src 'self' data: blob: https:",
              "font-src 'self' data: https://fonts.gstatic.com",
              "connect-src 'self' https:",
              "frame-ancestors *",
              "object-src 'none'",
              "base-uri 'self'",
            ].join("; "),
          },
          {
            key: "Cache-Control",
            value: "public, s-maxage=300, stale-while-revalidate=600",
          },
        ],
      },
    ];
  },
  async redirects() {
    return [
      // Legacy `/shorts/BHP?tab=financials` deep links -> the tab's own route,
      // matched on the query at Vercel's routing layer so no function runs.
      // Next forwards the request's query string on a redirect, so a
      // destination that matches its own source would loop. Every destination
      // here is a deeper path than `/shorts/:code`, and `?tab=overview` has no
      // entry: it renders the Overview like any value outside the map. The map
      // and the reasoning live in src/config/stock-tab-redirects.mjs.
      ...legacyTabRedirects(),
      // The stock picker moved from `/picks` to `/strategies`: every old URL is a
      // permanent redirect (src/config/strategy-redirects.mjs).
      ...strategyRedirects(),
      // The Discord Activity loads `/` with its launch parameters; only those
      // requests go to the Activity page (src/config/discord-activity.mjs).
      discordActivityRedirect(),
      { source: "/housing/suburbs", destination: "/housing", permanent: true },
      {
        source: "/short-squeeze",
        destination: "/battlegrounds",
        permanent: true,
      },
      {
        source: "/short-squeeze-radar",
        destination: "/squeeze-radar",
        permanent: true,
      },
      { source: "/traders", destination: "/ownership/traders", permanent: true },
      {
        source: "/traders/:slug",
        destination: "/ownership/traders/:slug",
        permanent: true,
      },
      {
        source: "/investors",
        destination: "/ownership/traders/australia",
        permanent: true,
      },
      {
        source: "/investors/:slug",
        destination: "/ownership/traders/australia/:slug",
        permanent: true,
      },
      {
        source: "/politicians/funding",
        destination: "/politicians/donations",
        permanent: true,
      },
      {
        source: "/politicians/travel",
        destination: "/politicians/gifts",
        permanent: true,
      },
      { source: "/gifts", destination: "/politicians/gifts", permanent: true },
    ];
  },
  async rewrites() {
    return [
      ...upliftRewrites(),
      // `/squeeze-radar` used to redirect here for good, and browsers remember
      // that. Serve the page at this address too: a redirect back would loop.
      { source: "/squeeze", destination: "/squeeze-radar" },
      {
        // RFC 9727 API catalog — app router can't host dot-prefixed paths
        source: "/.well-known/api-catalog",
        destination: "/api/agent/api-catalog",
      },
      {
        // MCP server card (SEP-1649) for agent discovery
        source: "/.well-known/mcp/server-card.json",
        destination: "/api/agent/mcp-server-card",
      },
      {
        source: "/edge/v1/:path*",
        destination: `${edgeApiUrl}/edge/v1/:path*`,
      },
      {
        // Same-origin Firebase auth helper (see firebaseAuthHelperOrigin).
        source: "/__/auth/:path*",
        destination: `${firebaseAuthHelperOrigin}/__/auth/:path*`,
      },
      {
        // The auth helper fetches its own SDK config from /__/firebase/.
        source: "/__/firebase/:path*",
        destination: `${firebaseAuthHelperOrigin}/__/firebase/:path*`,
      },
      {
        // Every shorts.v1alpha1 service — the legacy ShortedStocksService and
        // the per-domain services (MarketService, HousingService, ...) from
        // the shorts.proto split. One regex-constrained param instead of a
        // hand-maintained service list: new domain services proxy without
        // touching this file.
        source: "/:service(shorts\\.v1alpha1\\.[A-Za-z]+Service)/:path*",
        destination: `${shortsApiUrl}/:service/:path*`,
      },
      {
        source: "/register.v1.RegisterService/:path*",
        destination: `${shortsApiUrl}/register.v1.RegisterService/:path*`,
      },
      {
        source: "/api/stocks/:path*",
        destination: `${shortsApiUrl}/api/stocks/:path*`,
      },
      {
        source: "/api/algolia/:path*",
        destination: `${shortsApiUrl}/api/algolia/:path*`,
      },
    ];
  },
  // Optionally, add any other Next.js config below
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "storage.googleapis.com",
        port: "",
        pathname: "**",
      },
      {
        protocol: "https",
        hostname: "media.licdn.com",
        port: "",
        pathname: "**",
      },
    ],
  },
};

import nextMDX from "@next/mdx";
import rehypePrismPlus from "rehype-prism-plus";
const withMDX = nextMDX({
  extension: /\.mdx|.md?$/,
  options: {
    rehypePlugins: [rehypePrismPlus],
  },
});

export default withBundleAnalyzer(
  withMDX({
    ...config,
    pageExtensions: ["js", "jsx", "mdx", "md", "ts", "tsx"],
    reactStrictMode: true,
    // Next 15.2+ streams a dynamic page's metadata (title, canonical, robots,
    // description) after the shell, for browsers and for JS-running crawlers
    // such as Googlebot. Measured on /industry, /search and /alerts, the tags then
    // sat in <body>, where Google does not read canonical or robots from. The
    // pattern below makes every request that sends a User-Agent resolve metadata
    // before the shell, as Next 14 did. A request with no User-Agent still
    // streams it: Next blocks metadata only for a User-Agent the pattern matches
    // (shouldServeStreamingMetadata). It changes metadata only: the body still
    // streams.
    htmlLimitedBots: /.*/,
    staticPageGenerationTimeout: 180,
    // Externalize protobuf and connect packages to prevent SSR bundling issues
    serverExternalPackages: [
      "@bufbuild/protobuf",
      "@connectrpc/connect",
      "@connectrpc/connect-web",
      "firebase-admin",
    ],
    // The sitemap (force-dynamic) and feed (ISR regeneration) read
    // web/_blogs from the filesystem AT REQUEST TIME in the lambda —
    // readdirSync isn't statically traced, so without this the directory
    // is missing from the serverless bundle and the routes 500 with
    // ENOENT /var/task/web/_blogs.
    outputFileTracingIncludes: {
      // The blog posts now live in the core child sitemap (the index itself
      // fetches nothing). Both keys are kept: /sitemap.xml still exists as
      // the index route.
      "/sitemap.xml": ["./_blogs/**/*"],
      "/sitemap-core.xml": ["./_blogs/**/*"],
      "/feed.xml": ["./_blogs/**/*"],
      // getOgLogo() reads these through computed filesystem paths in the
      // shared OG card helper, which nft cannot discover. Apply them to every
      // OG route so new shared-card importers are covered automatically.
      "/**/opengraph-image": [
        "./public/icon-512.png",
        "./public/logo.png",
      ],
      // The shared chart link's og:image is a route handler, not an
      // opengraph-image file, so the glob above misses it; it draws the
      // same getOgLogo() mark.
      "/chart/[code]/image": ["./public/icon-512.png", "./public/logo.png"],
      // The Discord bot draws the same card for the charts it posts
      // (lib/discord/chart-card.ts).
      "/api/discord/interactions": [
        "./public/icon-512.png",
        "./public/logo.png",
      ],
      // OG card assets. The scene JPEGs and the state-boundary topojson are
      // read with readFileSync at REQUEST time inside opengraph-image
      // lambdas, and nft does not trace those reads — measured on prod
      // 2026-08-09: the suburb card had shipped scene-less since it landed,
      // and the state silhouettes fell back to plain cards. Inline-literal
      // paths did NOT fix it (tried); these explicit includes are the same
      // mechanism the sitemap/feed routes above rely on.
      "/housing/opengraph-image": ["./public/housing-banners/og/**/*"],
      "/housing/[state]/[suburb]/opengraph-image": [
        "./public/housing-banners/og/**/*",
        "./public/geo/suburbs/*.topojson",
        "./public/geo/states.topojson",
        "./public/icon-512.png",
        "./public/logo.png",
      ],
      // The suburb PAGE projects its banner inset and state locator from the
      // same boundary files during ISR (lib/housing/suburb-geometry.server).
      // Computed readFileSync paths again — untraced without this, and the
      // maps would silently vanish on prod while passing every local test.
      "/housing/[state]/[suburb]": [
        "./public/geo/suburbs/*.topojson",
        "./public/geo/states.topojson",
      ],
      "/housing/[state]/opengraph-image": [
        "./public/geo/states.topojson",
        "./public/icon-512.png",
        "./public/logo.png",
      ],
      "/housing/calculators/opengraph-image": [
        "./public/icon-512.png",
        "./public/logo.png",
      ],
      "/price-drops/opengraph-image": [
        "./public/icon-512.png",
        "./public/logo.png",
      ],
      "/economy/[state]/opengraph-image": ["./public/geo/states.topojson"],
    },
    experimental: {
      // Next 15 prerenders this many pages at once in each build worker (its
      // default is 8). Kept at 1 after measuring CI (CLAUDE.md, "React 19 /
      // Next 15", Build concurrency): the prerender takes 8 to 12 s with no
      // rate-limit or fallback lines, so 8 would save seconds at up to 8x the
      // concurrent API and database load.
      staticGenerationMaxConcurrency: 1,
      // For a machine with little memory: the server and browser code compile in
      // a process each, one after the other. See `webpack` below for the rest.
      ...(LEAN_BUILD && {
        webpackBuildWorker: true,
        webpackMemoryOptimizations: true,
      }),
      // Next 15 defaults the client router cache for dynamic pages to 0 s
      // (Next 14 used 30 s). Keep 30 s, so a Link to a dynamic page reuses one
      // fetched in the last 30 s and the browser sends the same requests as before.
      staleTimes: { dynamic: 30 },
      // Belt-and-suspenders alongside deephost-router's trusted-forwarded-hosts
      // allowlist so Server Actions behind Cloudflare Workers/DeepHost always
      // accept our public apex and www origins.
      serverActions: {
        allowedOrigins: ["shorted.com.au", "www.shorted.com.au"],
      },
      optimizePackageImports: [
        "@radix-ui/react-icons",
        "lucide-react",
        "@visx/axis",
        "@visx/brush",
        "@visx/group",
        "@visx/hierarchy",
        "@visx/scale",
        "@visx/shape",
        "@visx/tooltip",
        "@visx/pattern",
        "@visx/gradient",
        "@visx/event",
        "@visx/vendor",
        "@visx/curve",
        "@visx/responsive",
      ],
    },
    ...(SOURCE_MAPS_DIR && {
      compiler: {
        runAfterProductionCompile: async ({ distDir }) => {
          const kept = await takeSourceMaps({ distDir, outDir: SOURCE_MAPS_DIR });
          console.log(`Took ${kept} source maps out of the build.`);
        },
      },
    }),
    // Optimize bundle splitting
    webpack: (config, { dev, isServer }) => {
      // "hidden": the served files do not say that a map exists, so they stay as they were.
      if (SOURCE_MAPS_DIR && !dev && !isServer) config.devtool = "hidden-source-map";

      // The build cache holds every compiled module in memory, and nothing reads
      // it when the machine starts empty each time.
      if (LEAN_BUILD) config.cache = false;

      // Existing webpack config for fallbacks
      config.resolve.fallback = {
        fs: false,
        net: false,
        dns: false,
        child_process: false,
        tls: false,
      };

      return config;
    },
    images: {
      ...config.images,
      remotePatterns: [
        {
          protocol: "https",
          hostname: "storage.googleapis.com",
        },
        {
          protocol: "https",
          hostname: "lh3.googleusercontent.com",
        },
        {
          protocol: "https",
          hostname: "shorted.com.au",
        },
        {
          protocol: "http",
          hostname: "localhost",
          port: "3020",
        },
        // News publisher CDNs — lets NewsCard thumbnails flow through the
        // /_next/image optimizer (resized AVIF/WebP) instead of shipping the
        // publisher's full-size JPEG. KEEP IN SYNC with OPTIMIZED_HOSTS in
        // src/@/components/news/news-image.tsx (unlisted hosts fall back to a
        // plain <img>, so drift degrades quality, it never crashes).
        { protocol: "https", hostname: "stockhead.com.au" },
        { protocol: "https", hostname: "www.stockhead.com.au" },
        { protocol: "https", hostname: "smallcaps.com.au" },
        { protocol: "https", hostname: "www.smallcaps.com.au" },
        { protocol: "https", hostname: "fool.com.au" },
        { protocol: "https", hostname: "www.fool.com.au" },
        // Kalkine is no longer in OPTIMIZED_HOSTS (its thumbnails load as a
        // plain <img>). These two entries stay only so pages cached before that
        // change, which still point at /_next/image for Kalkine, keep loading
        // until they revalidate. Safe to remove after a few days.
        { protocol: "https", hostname: "kalkinemedia.com" },
        { protocol: "https", hostname: "www.kalkinemedia.com" },
        // Wikimedia Commons — the ONLY host `politicians.photo_url` holds
        // (measured: 241/241 non-empty URLs). Portraits are served into 32-96px
        // avatar boxes and Commons ships 300-500px PNG/JPEG originals, so
        // routing them through the optimizer is the single biggest transfer win
        // on /politicians. KEEP IN SYNC with OPTIMIZED_PORTRAIT_HOSTS in
        // src/@/components/politicians/politician-avatar.tsx — an unlisted host
        // there falls back to a plain <img>, so drift degrades, never crashes.
        { protocol: "https", hostname: "upload.wikimedia.org" },
      ],
      formats: ["image/webp"],
      deviceSizes: [640, 828, 1080, 1200, 1920],
      imageSizes: [32, 48, 64, 96, 128, 256],
      minimumCacheTTL: 2678400, // 31 days — company logos, portraits & news images are static
    },
  }),
);
// Force rebuild Wed Feb  4 20:36:09 AEDT 2026
