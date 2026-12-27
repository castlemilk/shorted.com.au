// Every page of the site with an address to open it at, read from src/app so that a new page is
// covered the day it is added. A page with a part to fill in needs a line in EXAMPLES.
import { readdirSync } from "node:fs";
import path from "node:path";
import { WEB } from "./services.mjs";

/** For each `[part]` page, addresses that are there, or { from, like }: the first such link on a page. */
const EXAMPLES = {
  "/authors/[slug]": ["/authors/ben-ebsworth"],
  "/blog/[slug]": { from: "/blog", like: /^\/blog\/(?!category)[a-z0-9-]+$/ },
  "/blog/category/[category]": ["/blog/category/guides"],
  "/chart/[code]": ["/chart/BHP"],
  "/compare/[pair]": ["/compare/BHP-vs-RIO"],
  "/directory/[letter]": ["/directory/b"],
  "/docs/api/[endpoint]": { from: "/docs/api", like: /^\/docs\/api\/(?!clients)[a-z0-9-]+$/ },
  "/docs/api/clients/[language]": ["/docs/api/clients/python"],
  "/economy/[state]": ["/economy/vic"],
  "/economy/[state]/[topic]": ["/economy/vic/approvals", "/economy/nsw/labour"],
  "/glossary/[term]": ["/glossary/short-selling"],
  "/housing/[state]": ["/housing/vic"],
  "/housing/[state]/[suburb]": ["/housing/vic/richmond-3121"],
  "/housing/[state]/council": ["/housing/vic/council"],
  "/housing/[state]/council/[slug]": ["/housing/vic/council/yarra"],
  "/housing/capitals/[slug]": ["/housing/capitals/greater-sydney"],
  "/housing/property/[addressKey]": ["/housing/property/1-sample-street-richmond-vic-3121"],
  "/housing/rankings/[slug]": { from: "/housing/rankings", like: /^\/housing\/rankings\/[a-z0-9-]+$/ },
  "/industry/[slug]": ["/industry/materials"],
  "/insider-trading/[stockCode]": ["/insider-trading/BHP"],
  "/learn/[slug]": ["/learn/what-is-short-selling"],
  "/market/[date]": { from: "/market", like: /^\/market\/\d{4}-\d\d-\d\d$/ },
  "/news/[slug]": { from: "/news", like: /^\/news\/[a-z0-9-]+$/ },
  "/ownership/[slug]": ["/ownership/example-index"],
  "/ownership/connections/explore/[[...node]]": ["/ownership/connections/explore"],
  "/ownership/funds/[fund]": ["/ownership/funds/asx%3ASMPL"],
  "/ownership/stocks/[code]": ["/ownership/stocks/BHP"],
  "/ownership/traders/[slug]": { from: "/ownership/traders", like: /^\/ownership\/traders\/(?!australia|asx)[^/]+$/ },
  "/ownership/traders/asx/[code]": ["/ownership/traders/asx/BHP"],
  "/ownership/traders/asx/[code]/holders": ["/ownership/traders/asx/BHP/holders"],
  "/ownership/traders/australia/[slug]": { from: "/ownership/traders/australia", like: /^\/ownership\/traders\/australia\/[^/]+$/ },
  "/politicians/[slug]": ["/politicians/alex-sample"],
  "/reports/monthly/[slug]": { from: "/reports", like: /^\/reports\/monthly\/.+$/ },
  "/reports/weekly/[slug]": { from: "/reports/weekly", like: /^\/reports\/weekly\/.+$/ },
  "/reports/yearly/[slug]": { from: "/reports", like: /^\/reports\/yearly\/.+$/ },
  "/scans/[slug]": ["/scans/heavily-shorted"],
  "/shorts/[stockCode]": ["/shorts/BHP", "/shorts/PLS", "/shorts/WA1"],
  "/shorts/[stockCode]/community": ["/shorts/PLS/community"],
  "/shorts/[stockCode]/community/[threadId]": ["/shorts/PLS/community/local-0"],
  "/shorts/[stockCode]/company": ["/shorts/BHP/company"],
  "/shorts/[stockCode]/financials": ["/shorts/BHP/financials"],
  "/shorts/[stockCode]/news": ["/shorts/BHP/news"],
  "/shorts/[stockCode]/short-interest": ["/shorts/BHP/short-interest"],
  "/shorts/[stockCode]/strategy": ["/shorts/BHP/strategy"],
  "/strategies/[strategy]": ["/strategies/canslim"],
  "/strategies/[strategy]/backtest": ["/strategies/canslim/backtest"],
  "/strategies/[strategy]/rules": ["/strategies/canslim/rules"],
  "/strategies/[strategy]/signals": ["/strategies/canslim/signals"],
  "/strategies/[strategy]/trades": ["/strategies/canslim/trades"],
  "/themes/[slug]": { from: "/themes", like: /^\/themes\/[a-z0-9-]+$/ },
};
/** Not for visitors: Ben's own pages, test pages, and the redesign's inner addresses. */
const LEFT_OUT = /^\/(uplift|admin|e2e-|design-system)/;

export function routes() {
  const app = path.join(WEB, "src/app");
  return readdirSync(app, { recursive: true }).filter((file) => path.basename(file) === "page.tsx")
    .map((file) => `/${path.dirname(file).split(path.sep).filter((part) => part !== "." && !/^\(.*\)$/.test(part)).join("/")}`)
    .filter((route) => !LEFT_OUT.test(route)).sort();
}

/** `open(address)` answers a page's HTML; it is asked only for the pages that links are read from. */
export async function pages(open) {
  const read = new Map();
  const problems = [];
  const found = await Promise.all(routes().map(async (route) => {
    if (!route.includes("[")) return [{ route, address: route }];
    const example = EXAMPLES[route];
    if (!example) { problems.push(`${route}: add an address for it to EXAMPLES in scripts/local/pages.mjs`); return []; }
    if (Array.isArray(example)) return example.map((address) => ({ route, address }));
    if (!read.has(example.from)) read.set(example.from, open(example.from));
    const address = [...(await read.get(example.from)).matchAll(/href="([^"#?]+)/g)].map(([, href]) => href).find((href) => example.like.test(href));
    if (!address) problems.push(`${route}: ${example.from} links to none`);
    return address ? [{ route, address }] : [];
  }));
  return { pages: found.flat(), problems };
}
