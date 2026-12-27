import "~/styles/uplift/reading.css";
import {
  aboutPageSchema,
  getRankingsPreview,
  getStatisticsWithTimeout,
} from "~/app/about/about-data";
import { metadata as current } from "~/app/about/page";
import { EnhancedOrganizationSchema } from "~/@/components/seo/enhanced-structured-data";
import { JsonLd } from "~/@/components/seo/json-ld";
import { fixed } from "~/@/components/uplift/format";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { StockCell } from "~/@/components/uplift/page/stock-cell";
import { FigureStrip } from "~/@/components/uplift/figure-strip";
import { ButtonLink, Callout, Section, TextLink } from "~/@/components/uplift/primitives";
import { Company } from "~/@/components/uplift/reading/company";
import { Points } from "~/@/components/uplift/reading/points";
import { siteConfig } from "~/@/config/site";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/about` in the uplift. The current one is app/about/page.tsx. */

export const metadata = withShareImage(current, { alt: "About Shorted.com.au" });

// As app/about/page.tsx.
export const revalidate = 86400;

const MILESTONES = [
  {
    year: "2024",
    title: "Platform launch",
    text: "Shorted.com.au goes live with daily ASIC short position data ingestion, historical charts, and industry heatmaps.",
  },
  {
    year: "2024",
    title: "500+ companies tracked",
    text: "Coverage expands to track short positions across all reportable ASX-listed companies with full historical data.",
  },
  {
    year: "2025",
    title: "AI-powered chat (Gemini)",
    text: "Launch of Shorted AI, a conversational assistant powered by Gemini LLM with 8 API tools for real-time stock analysis.",
  },
  {
    year: "2025",
    title: "News sentiment analysis",
    text: "Automated RSS aggregation with Gemini 2.0 Flash batch sentiment classification, matching articles to ASX stocks.",
  },
  {
    year: "2025",
    title: "API launch with rate limiting",
    text: "Public API with free and paid developer tiers, per-tier rate limiting, and comprehensive documentation.",
  },
  {
    year: "2026",
    title: "Company enrichment engine",
    text: "GPT-4 powered metadata extraction with competitive analysis, risk factors, and AI-generated company summaries.",
  },
];

export default async function AboutPage() {
  const [statistics, rankings] = await Promise.all([
    getStatisticsWithTimeout(),
    getRankingsPreview(),
  ]);
  const name = typeof current.title === "string" ? current.title : siteConfig.name;

  return (
    <main id="content" className="sh-page sh-page--flat">
      <EnhancedOrganizationSchema />
      <JsonLd data={aboutPageSchema(name, current.description ?? "")} />

      <PageHead
        kicker="About"
        title="Decode market sentiment"
        lead="Track short positions across the ASX with data sourced directly from ASIC. Follow daily crowding signals, sector context, and cited evidence surfaces without digging through raw regulatory files."
        actions={
          <>
            <ButtonLink href="/top" variant="primary" iconRight="arrow-right">
              Explore short positions
            </ButtonLink>
            <ButtonLink href="/stocks" icon="search">
              Search stocks
            </ButtonLink>
          </>
        }
      />
      <p className="sh-rd-note">
        Founded by <a href="#founder">{siteConfig.founder.name}</a>. Built in{" "}
        {siteConfig.company.city}, {siteConfig.company.countryName}. Available worldwide.
      </p>
      <FigureStrip
        label="Shorted in figures"
        items={[
          { label: "Companies tracked", value: `${statistics.companyCount.toLocaleString("en-AU")}+` },
          { label: "Industries covered", value: `${statistics.industryCount}+` },
          { label: "Data updates", value: "Daily" },
          { label: "Historical data", value: "Since 2010" },
        ]}
      />

      <Company />

      <div className="sh-cols">
        <Section id="why" title="Why short position data matters">
          <div className="sh-prose">
            <p>
              Short interest reveals what institutional investors are betting against, giving
              intelligence for understanding market sentiment and potential price movements.
            </p>
            <p>
              <b>Sentiment indicator.</b> High short interest often signals bearish institutional
              sentiment, while covering can trigger short squeezes and rapid price increases.
            </p>
            <p>
              <b>ASIC-sourced data.</b> Official regulatory data reported by short sellers themselves,
              providing the most accurate and reliable short position information available.
            </p>
            <p>
              <b>Daily tracking.</b> Monitor position changes daily as they&apos;re reported (T+4
              delay). Spot trends early and stay ahead of market movements.
            </p>
          </div>
        </Section>
        <Section
          id="most-shorted"
          title="Most shorted ASX stocks"
          sub={
            rankings
              ? `Positions as of ${rankings.asOf}. ASIC data, T+4 trading-day delay.`
              : "Explore the latest reported short positions and their position date."
          }
        >
          {rankings && (
            <div className="sh-table-wrap">
              <table className="sh-table">
                <thead>
                  <tr>
                    <th scope="col">Stock</th>
                    <th scope="col" className="is-num">
                      Short
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rankings.rows.map(({ code, name, value }) => (
                    <tr key={code}>
                      <th scope="row">
                        <StockCell code={code} name={name} />
                      </th>
                      <td className="is-num">{fixed(value, 2)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p>
            <TextLink href="/top">View full rankings</TextLink>
          </p>
        </Section>
      </div>

      <Section
        id="industry-intelligence"
        title="Industry Intelligence connects sectors to stocks"
        sub="Start with ASIC short-interest crowding, then jump into the ranked companies, stock pages, and alert workflow for each sector."
      >
        <Points
          items={[
            {
              title: "Crowding",
              text: "Rank industries by average short interest and surface concentrated pressure.",
            },
            {
              title: "Top stocks",
              text: "Jump from an industry view to the top shorted companies and detail pages.",
            },
            {
              title: "Stock pages",
              text: "Move from an industry signal into company-level short-interest detail.",
            },
            {
              title: "Alerts",
              text: "Create daily or weekly alerts when a sector signal changes.",
            },
          ]}
        />
        <div className="sh-actions">
          <ButtonLink href="/industry-intelligence" iconRight="arrow-right">
            Open Industry Intelligence
          </ButtonLink>
          <ButtonLink href="/top">Compare top shorts</ButtonLink>
        </div>
        <p className="sh-rd-note">
          Public short-interest views stay free. Alerts are available for users who want ongoing
          monitoring.
        </p>
      </Section>

      <Section
        id="tools"
        title="Powerful analysis tools"
        sub="Everything you need to analyze short positions and make informed decisions"
      >
        <Points
          items={[
            {
              title: "Historical charts",
              text: "Track short interest changes over time with interactive historical charts and trend analysis.",
            },
            {
              title: "Industry heatmaps",
              text: "Visualize short interest across sectors with our industry treemap to spot sector-wide trends.",
            },
            {
              title: "Smart search",
              text: "Instantly find any ASX-listed company and view their complete short position history.",
            },
            {
              title: "Position alerts",
              text: "Get notified when significant changes occur in the stocks you're watching.",
            },
            {
              title: "Comprehensive data",
              text: "Access complete short position data for every reportable position on the ASX.",
            },
            {
              title: "Fast performance",
              text: "Optimized infrastructure delivers lightning-fast queries and daily data updates.",
            },
            {
              title: "Secure platform",
              text: "Google sign-in and industry-standard encryption protect your account and watchlist data.",
            },
            {
              title: "Live updates",
              text: "Data synced daily from ASIC ensuring you always have the latest information.",
            },
          ]}
        />
      </Section>

      <Section
        id="data"
        title="Data you can trust"
        sub="Our short position data is sourced directly from the Australian Securities and Investments Commission (ASIC), ensuring accuracy and reliability."
      >
        <FigureStrip
          label="The data"
          items={[
            { label: "Data source", value: "ASIC" },
            { label: "Update frequency", value: "Daily" },
            { label: "Historical data", value: "Since 2010" },
            { label: "Reporting lag", value: "T+4 days" },
          ]}
        />
        <div className="sh-prose">
          <p>
            <b>Regulatory-grade data pipeline.</b> Short positions of 0.01% of issued capital or
            $100,000 (whichever is less) must be reported to ASIC. We process these daily filings and
            transform them into actionable insights, enriched with company metadata and historical
            context.
          </p>
        </div>
      </Section>

      <Section
        id="milestones"
        title="Platform milestones"
        sub="Key moments in building Australia’s short position intelligence platform"
      >
        <ol className="sh-rd-milestones">
          {MILESTONES.map(({ year, title, text }) => (
            <li key={title}>
              <span className="sh-num">{year}</span>
              <div>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            </li>
          ))}
        </ol>
      </Section>

      <Section
        id="usage"
        title="Data access and usage policy"
        sub="Shorted sources short position data from ASIC and makes it available through our web dashboard and authenticated API. Please review our data usage guidelines below."
      >
        <Points
          items={[
            {
              title: "Web dashboard",
              text: "Free access for personal research and analysis. Browse short positions, charts, and insights directly on shorted.com.au.",
            },
            {
              title: "API access",
              text: "Requires authentication via API token. A free tier is available for developers building integrations and tools.",
            },
            {
              title: "Automated scraping",
              text: "Prohibited without API authentication. All programmatic access must use a valid API token.",
            },
            {
              title: "Commercial use",
              text: "Requires a Pro or Enterprise subscription. Contact us for commercial licensing and bulk data arrangements.",
            },
            {
              title: "Redistribution",
              text: "Not permitted without written consent. Data may not be resold, republished, or redistributed in any form.",
            },
          ]}
        />
        <p>
          <TextLink href="/docs/api">View API documentation</TextLink>. Full details on rate limits,
          authentication, and endpoints.
        </p>
      </Section>

      <Callout kicker="Where to start" title="Start with the industry story">
        <p>
          See where short interest is crowding, which stocks are driving the move, and where alerts can
          help you keep watch.
        </p>
        <p className="sh-actions">
          <ButtonLink href="/industry-intelligence" variant="primary" iconRight="arrow-right">
            Explore Industry Intelligence
          </ButtonLink>
          <ButtonLink href="/top">View top shorts</ButtonLink>
          <ButtonLink href="/stocks">Search all stocks</ButtonLink>
        </p>
        <p className="sh-rd-note">
          Public short-interest data remains free to browse. Alerts help users monitor the industries
          they care about.
        </p>
      </Callout>
    </main>
  );
}
