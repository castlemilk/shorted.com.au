import "~/styles/uplift/tools2.css";
import { ROUTES_IN } from "~/app/docs/data-licence/routes-in";
import { BreadcrumbStructuredData } from "~/@/components/seo/breadcrumbs";
import { DocsFrame } from "~/@/components/uplift/docs/docs-frame";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { RowList, Section, TextLink } from "~/@/components/uplift/primitives";
import { siteConfig } from "~/@/config/site";
import { ASIC_COPYRIGHT_URL } from "~/@/lib/seo/asic-source";
import { STEERED_CRAWLERS } from "~/@/lib/seo/crawl-policy";

/**
 * `/docs/data-licence` in the uplift. The current one is app/docs/data-licence/page.tsx: the
 * licence, the routes in and the crawl policy are worded as there.
 */
export { metadata } from "~/app/docs/data-licence/page";

// As app/docs/data-licence/page.tsx.
export const revalidate = 86400;

export default function DataLicencePage() {
  return (
    <DocsFrame>
      <BreadcrumbStructuredData items={[{ label: "Data licence", href: "/docs/data-licence" }]} />
      <PageHead
        kicker="Docs"
        title="Data licence and bulk access"
        lead={
          <>
            Choose a documented access method and check the conditions for the dataset you need.
            Section 13 of the <TextLink href="/terms">terms of use</TextLink> requires a valid API
            token for programmatic access.
          </>
        }
      />

      <Section id="routes" title="Getting the data">
        <RowList
          label="Ways to get the data"
          rows={ROUTES_IN.map(({ title, href, body }) => ({ key: href, title, href, meta: body }))}
        />
      </Section>

      <Section id="licence" title="Licence">
        <div className="sh-doctext">
          <p>
            <a className="sh-lnk" href={ASIC_COPYRIGHT_URL}>
              ASIC’s copyright notice
            </a>{" "}
            covers verbatim short selling position reporting data under CC BY 4.0 (item 10).
            Acknowledge ASIC’s ownership and follow its exclusions and any specific notices. Credit
            Shorted.com.au when citing our work.
          </p>
          <p>
            The{" "}
            <a className="sh-lnk" href="/openapi.json">
              OpenAPI specification
            </a>{" "}
            lists CC BY 4.0 for the specification. Check the relevant provider’s terms for historical
            prices and ASX Appendix 3Y filings. For Shorted’s derived series, commentary and API,
            consult the <TextLink href="/terms">terms of use</TextLink>. Access to an endpoint does
            not establish redistribution or training rights.
          </p>
        </div>
      </Section>

      <Section id="policy" title="Crawl policy">
        <div className="sh-doctext">
          <ul>
            <li>
              Search engines may crawl every public page. The RPC endpoints, the private pages and
              the parameterised views are disallowed because nothing there can be indexed.
            </li>
            <li>
              AI crawlers may read the listed content sections with a Crawl-delay of five seconds.
              Verified AI crawlers are also rate limited at the edge, per address.
            </li>
            <li>
              The agents named below are steered here. A crawler that ignores robots.txt is redirected
              before it reaches the site.
            </li>
            <li>
              The machine-readable statements are{" "}
              <a className="sh-lnk" href="/robots.txt">
                robots.txt
              </a>
              ,{" "}
              <a className="sh-lnk" href="/ai.txt">
                ai.txt
              </a>{" "}
              and{" "}
              <a className="sh-lnk" href="/llms.txt">
                llms.txt
              </a>
              .
            </li>
          </ul>
        </div>
      </Section>

      <Section id="why" title="If a crawler sent you here">
        <div className="sh-doctext">
          <p>
            Your user agent is on the list below. Those agents are redirected to this page at the edge
            and asked not to crawl in robots.txt, because they either serve no readers of this site or
            were measured fetching the same pages thousands of times a day. Nothing else on the site
            answers them.
          </p>
          <ul className="sh-agents">
            {STEERED_CRAWLERS.map((agent) => (
              <li key={agent}>{agent}</li>
            ))}
          </ul>
          <p>
            If you operate one of them and want the data, use a route above. If you think the listing
            is a mistake, write to{" "}
            <a className="sh-lnk" href={`mailto:${siteConfig.contact.email}`}>
              {siteConfig.contact.email}
            </a>{" "}
            with the agent name and what it is for.
          </p>
        </div>
      </Section>
    </DocsFrame>
  );
}
