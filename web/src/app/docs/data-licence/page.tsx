import { ASIC_COPYRIGHT_URL } from "~/@/lib/seo/asic-source";
import { type Metadata } from "next";
import Link from "next/link";

import {
  Breadcrumbs,
  BreadcrumbStructuredData,
} from "~/@/components/seo/breadcrumbs";
import { siteConfig } from "~/@/config/site";
import { eyebrow, lede, pageTitle, sectionTitle } from "~/@/lib/typography";
import { STEERED_CRAWLERS } from "~/@/lib/seo/crawl-policy";

export const revalidate = 86400;

const PATH = "/docs/data-licence";
const URL = `${siteConfig.url}${PATH}`;
const TITLE = "Data licence and bulk access";
const DESCRIPTION =
  "How to use Shorted's ASX short position, ownership, housing and economy data at volume: the API, the MCP server, dataset sources, and the crawl policy that sends scrapers here.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: URL },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: URL,
    siteName: siteConfig.name,
    type: "article",
    locale: "en_AU",
  },
};

/** The ways in, each with the page that explains it. */
const ROUTES_IN = [
  {
    title: "The API",
    href: "/docs/api",
    body: "Consult the endpoint documentation for available fields, authentication, rate limits and usage quotas.",
  },
  {
    title: "The MCP server",
    href: "/docs/mcp.md",
    body: "See the MCP guide for supported tools and authentication.",
  },
  {
    title: "Short position panel",
    href: "/docs/api/get--v1-panel",
    body: "GET /v1/panel provides metered access to short positions. Check the quota cost before requesting a range and check for a terminal error before using a streamed response.",
  },
  {
    title: "Dataset sources",
    href: "/data",
    body: "Browse the datasets and find their sources, suggested citations and API documentation.",
  },
  {
    title: "The feed",
    href: "/feed.xml",
    body: "RSS for the reports, the blog and the news desk, so a reader does not need to poll pages.",
  },
];

/**
 * The page a steered crawler is sent to, and the page robots.txt points at
 * for bulk access. It says what the data is, how to get it without crawling,
 * and what the crawl policy is, so a crawler operator who lands here knows
 * what to do next. The steered list is the route's own, so the page cannot
 * name an agent robots.txt does not steer.
 */
export default function DataLicencePage() {
  const crumbs = [{ label: "Data licence", href: PATH }];
  return (
    <main className="min-h-screen">
      <BreadcrumbStructuredData items={crumbs} />
      <div className="container mx-auto max-w-3xl px-4 py-8">
        <div className="mb-6">
          <Breadcrumbs items={crumbs} />
        </div>

        <article className="prose prose-neutral max-w-none dark:prose-invert">
          <p className={eyebrow}>Documentation</p>
          <h1 className={pageTitle}>{TITLE}</h1>
          <p className={lede}>
            Choose a documented access method and check the conditions for
            the dataset you need. Section 13 of the{" "}
            <Link href="/terms">terms of use</Link> requires a valid API token
            for programmatic access.
          </p>

          <section aria-labelledby="why" className="not-prose mt-8">
            <h2 id="why" className={sectionTitle}>
              If a crawler sent you here
            </h2>
            <p className="mt-3 text-muted-foreground">
              Your user agent is on the list below. Those agents are redirected
              to this page at the edge and asked not to crawl in robots.txt,
              because they either serve no readers of this site or were measured
              fetching the same pages thousands of times a day. Nothing else on
              the site answers them.
            </p>
            <ul className="mt-3 flex flex-wrap gap-2 font-mono text-xs">
              {STEERED_CRAWLERS.map((agent) => (
                <li
                  key={agent}
                  className="rounded-md border border-border/60 px-2 py-1 text-muted-foreground"
                >
                  {agent}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-muted-foreground">
              If you operate one of them and want the data, use a route below.
              If you think the listing is a mistake, write to{" "}
              <a
                href={`mailto:${siteConfig.contact.email}`}
                className="underline underline-offset-4 hover:text-foreground"
              >
                {siteConfig.contact.email}
              </a>{" "}
              with the agent name and what it is for.
            </p>
          </section>

          <section aria-labelledby="routes" className="not-prose mt-8">
            <h2 id="routes" className={sectionTitle}>
              Getting the data
            </h2>
            <ul className="mt-4 space-y-4">
              {ROUTES_IN.map((route) => (
                <li key={route.href}>
                  <Link
                    href={route.href}
                    prefetch={false}
                    className="font-medium underline underline-offset-4 hover:text-primary"
                  >
                    {route.title}
                  </Link>
                  <p className="mt-1 text-sm text-muted-foreground">{route.body}</p>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="licence" className="not-prose mt-8">
            <h2 id="licence" className={sectionTitle}>
              Licence
            </h2>
            <p className="mt-3 text-muted-foreground">
              <a href={ASIC_COPYRIGHT_URL} className="underline">ASIC’s copyright notice</a>{" "}
              covers verbatim short selling position reporting data under CC BY 4.0
              (item 10). Acknowledge ASIC’s ownership and follow its exclusions
              and any specific notices. Credit Shorted.com.au when citing our work.
            </p>
            <p className="mt-3 text-muted-foreground">
              The <a href="/openapi.json" className="underline">OpenAPI specification</a>{" "}
              lists CC BY 4.0 for the specification. Check the relevant
              provider’s terms for historical prices and
              ASX Appendix 3Y filings. For Shorted’s derived series, commentary
              and API, consult the <Link href="/terms" className="underline">terms of use</Link>.
              Access to an endpoint does not establish redistribution or training rights.
            </p>
          </section>

          <section aria-labelledby="policy" className="not-prose mt-8">
            <h2 id="policy" className={sectionTitle}>
              Crawl policy
            </h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-muted-foreground">
              <li>
                Search engines may crawl every public page. The RPC endpoints,
                the private pages and the parameterised views are disallowed
                because nothing there can be indexed.
              </li>
              <li>
                AI crawlers may read the listed content sections with a
                Crawl-delay of five seconds. Verified AI crawlers are also rate
                limited at the edge, per address.
              </li>
              <li>
                The agents named above are steered here. A crawler that ignores
                robots.txt is redirected before it reaches the site.
              </li>
              <li>
                The machine-readable statements are{" "}
                <a href="/robots.txt" className="underline underline-offset-4">
                  robots.txt
                </a>
                ,{" "}
                <a href="/ai.txt" className="underline underline-offset-4">
                  ai.txt
                </a>{" "}
                and{" "}
                <a href="/llms.txt" className="underline underline-offset-4">
                  llms.txt
                </a>
                .
              </li>
            </ul>
          </section>
        </article>
      </div>
    </main>
  );
}
