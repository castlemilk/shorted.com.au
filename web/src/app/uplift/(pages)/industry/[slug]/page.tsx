import "~/styles/uplift/markets.css";
import Link from "next/link";
import { bailOnEmptyRender } from "~/app/actions/config";
import { getIndustryData, getIndustryStocks } from "~/app/actions/industry/getIndustryData";
import { generateMetadata as current } from "~/app/industry/[slug]/page";
import { withThreeMonthChange } from "~/app/industry/three-month-change";
import { buildIndustryNarrative } from "~/app/industry/[slug]/industry-narrative";
import {
  BreadcrumbListSchema,
  ItemListStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { fixed } from "~/@/components/uplift/format";
import { AVERAGE_COVERS } from "~/@/components/uplift/markets/industry-ranking";
import {
  IndustryFigures,
  IndustryMix,
  IndustryTable,
  hasChanges,
} from "~/@/components/uplift/markets/industry-stocks";
import { PageHead } from "~/@/components/uplift/page/page-head";
import {
  ButtonLink,
  Callout,
  Section,
  SectorIcon,
  TextLink,
} from "~/@/components/uplift/primitives";
import { siteConfig } from "~/@/config/site";
import { hasStockPage } from "~/@/lib/stock-code";
import { themesForIndustry } from "~/@/lib/themes/registry";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/industry/[slug]` in the uplift: one industry and its most shorted stocks. */

export async function generateMetadata(props: Parameters<typeof current>[0]) {
  return withShareImage(await current(props), {
    alt: "Most shorted ASX stocks by industry — Shorted.com.au",
    twitter: true,
  });
}

// As app/industry/[slug]/page.tsx.
export const revalidate = 21600;
/** None at build time: the first visitor of each makes it, so the build does not grow twice. */
export function generateStaticParams(): Array<{ slug: string }> {
  return [];
}

export default async function IndustryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [{ industry, stocks: tracked, reason }, all] = await Promise.all([
    getIndustryStocks(slug),
    getIndustryData(),
  ]);
  if (!industry) {
    // A failed read is not kept for the whole window.
    if (reason === "unavailable") await bailOnEmptyRender();
    return (
      <main id="content" className="sh-page sh-page--flat sh-markets">
        <PageHead
          crumbs={[{ label: "Industries", href: "/industry" }, { label: "Industry" }]}
          title="Industry short positions"
          mark={<SectorIcon industry="other" size={48} />}
          lead={
            reason === "unavailable"
              ? "This industry’s figures did not load. Reload the page in a minute."
              : "There are no figures to show for this industry right now."
          }
          actions={
            <ButtonLink href="/industry" iconRight="arrow-right">
              All industries
            </ButtonLink>
          }
        />
      </main>
    );
  }

  const stocks = await withThreeMonthChange(tracked);
  if (!hasChanges(stocks)) await bailOnEmptyRender();
  const { name } = industry;
  const lower = name.toLowerCase();
  const narrative = buildIndustryNarrative({ industry, stocks });
  const others = all
    .filter((other) => other.slug !== slug)
    .sort((a, b) => b.avgShortPercent - a.avgShortPercent)
    .slice(0, 8);
  const themes = themesForIndustry(name);

  return (
    <main id="content" className="sh-page sh-page--flat sh-markets">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Industries", url: `${siteConfig.url}/industry` },
          { name, url: `${siteConfig.url}/industry/${slug}` },
        ]}
      />
      <ItemListStructuredData
        name={`Most Shorted ${name} Stocks on the ASX`}
        description={`Ranked list of ${industry.stockCount} ${lower} stocks by short interest percentage, sourced from official ASIC data.`}
        items={stocks
          .filter(({ code }) => hasStockPage(code))
          .slice(0, 20)
          .map(({ code, shortPercent }) => ({
            name: `${code} Short Position`,
            url: `${siteConfig.url}/shorts/${code}`,
            description: `${code} has ${shortPercent.toFixed(2)}% of shares sold short`,
          }))}
      />
      <LLMMeta
        title={`${name} Industry Short Positions - ASX`}
        description={`Short selling data for ${industry.stockCount} ${lower} stocks on the ASX. Average short interest: ${industry.avgShortPercent.toFixed(2)}%.`}
        keywords={[
          `${lower} short positions`,
          `${lower} ASX`,
          `most shorted ${lower} stocks`,
          "ASIC short data",
        ]}
        dataSource="ASIC"
        dataFrequency="daily"
        requiresAuth={false}
      />

      <PageHead
        crumbs={[{ label: "Industries", href: "/industry" }, { label: name }]}
        title={`${name} short positions`}
        mark={<SectorIcon industry={name} size={56} />}
        lead={`${industry.stockCount} ASX ${industry.stockCount === 1 ? "stock" : "stocks"} tracked in this industry. Source: ASIC, published four trading days later.`}
        actions={
          <>
            <ButtonLink href="/stocks" icon="search">
              Find a stock
            </ButtonLink>
            <ButtonLink href="/top" icon="list">
              All top shorts
            </ButtonLink>
          </>
        }
      />

      <IndustryFigures industry={industry} stocks={stocks} />

      {narrative && (
        <section className="sh-prose" aria-labelledby="industry-summary">
          <h2 id="industry-summary" className="sh-visually-hidden">
            {name} short selling summary
          </h2>
          <p>
            {narrative.segments.map((segment, index) =>
              segment.kind === "stock" ? (
                hasStockPage(segment.code) ? (
                  <TextLink key={`${segment.code}-${index}`} href={`/shorts/${segment.code}`}>
                    {segment.code}
                  </TextLink>
                ) : (
                  <b key={`${segment.code}-${index}`}>{segment.code}</b>
                )
              ) : (
                <span key={`t-${index}`}>{segment.text}</span>
              ),
            )}
          </p>
        </section>
      )}

      <Section id="industry-stocks" title={`Most shorted ${name} stocks`}>
        <IndustryTable stocks={stocks} />
      </Section>

      <IndustryMix name={name} stocks={stocks} />

      <Callout kicker="Industry intelligence" title={`Read ${name} in the wider evidence story`}>
        <p>
          Connect this industry to the most shorted list, the stock pages and alerts.
        </p>
        <p className="sh-actions">
          <ButtonLink
            href={`/industry-intelligence?industry=${slug}`}
            variant="primary"
            iconRight="arrow-right"
          >
            Open industry intelligence
          </ButtonLink>
        </p>
      </Callout>

      <Section id="about-industry" title={`About ${name} short selling on the ASX`}>
        <div className="sh-prose">
          <p>
            This ranking measures <TextLink href="/glossary/short-interest">short interest</TextLink>{" "}
            as a percentage of shares on issue: the aggregated net short position each market
            participant reports to ASIC, divided by the company&apos;s total shares outstanding.
            Positions must be reported once they exceed $100,000 or 0.01% of issued capital, so
            smaller positions in {lower} stocks never appear in the data. Rankings are compared
            against the same sector, since what counts as heavy short interest differs markedly
            between industries.
          </p>
          <p>{AVERAGE_COVERS}</p>
          <p>
            Short selling data is sourced from official ASIC reports, published with a T+4 trading
            day delay. High short interest in {lower} stocks may reflect sector-specific headwinds,
            commodity exposure, or broader market sentiment. Use the{" "}
            <TextLink href="/screener">stock screener</TextLink> to filter {lower} stocks by short
            interest, days to cover, and more.
          </p>
        </div>
      </Section>

      {themes.length > 0 && (
        <Section id="industry-themes" title="Related themes">
          <ul className="sh-mk-chips">
            {themes.map((theme) => (
              <li key={theme.slug}>
                <Link href={`/themes/${theme.slug}`} prefetch={false}>
                  {theme.h1}
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {others.length > 0 && (
        <Section
          id="other-industries"
          title="Other industries"
          sub="The most shorted on average, with their average."
          action={{ href: "/industry", label: "All industries" }}
        >
          <ul className="sh-mk-chips">
            {others.map((other) => (
              <li key={other.slug}>
                <Link href={`/industry/${other.slug}`} prefetch={false}>
                  <SectorIcon industry={other.name} size={20} />
                  {other.name}
                  {other.avgShortPercent > 0 && (
                    <span className="sh-num">{fixed(other.avgShortPercent, 1)}%</span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </main>
  );
}
