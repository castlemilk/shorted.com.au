import { notFound } from "next/navigation";
import "~/styles/uplift/ideas.css";
import { bailOnEmptyRender } from "~/app/actions/config";
import { getThemeSnapshot } from "~/app/actions/getThemeData";
import { generateMetadata as current } from "~/app/themes/[slug]/page";
import { fetchThemeNews } from "~/app/themes/[slug]/theme-news";
import {
  BreadcrumbListSchema,
  DatasetStructuredData,
  ItemListStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { ThemeShortInterestChart } from "~/@/components/themes/theme-charts";
import { fixed, shortDate, signed } from "~/@/components/uplift/format";
import { Related } from "~/@/components/uplift/ideas/related";
import { ThemeNews } from "~/@/components/uplift/ideas/theme-news";
import { ThemeStocks } from "~/@/components/uplift/ideas/theme-stocks";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { FigureStrip } from "~/@/components/uplift/figure-strip";
import { ButtonLink, ChartCard, Section, TextLink } from "~/@/components/uplift/primitives";
import { siteConfig } from "~/@/config/site";
import { createSlug } from "~/@/lib/industry-slug";
import { THEMES, getTheme } from "~/@/lib/themes/registry";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/themes/[slug]` in the uplift. The current one is app/themes/[slug]/page.tsx. */

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata(props: PageProps) {
  return withShareImage(await current(props), { alt: "ASX Stock Theme — Shorted.com.au" });
}

// As app/themes/[slug]/page.tsx.
export const revalidate = 21600;
export const maxDuration = 60;
/** None at build time: the first visitor of each makes it, so the build does not grow twice. */
export function generateStaticParams(): Array<{ slug: string }> {
  return [];
}

export default async function ThemePage({ params }: PageProps) {
  const { slug } = await params;
  const theme = getTheme(slug);
  if (!theme) notFound();

  const snapshot = await getThemeSnapshot(theme.slug);
  const rows = snapshot?.rows ?? [];
  const series = snapshot?.series ?? [];
  // The words alone must not be cached for the whole window.
  if (rows.length === 0) await bailOnEmptyRender();
  const news = rows.length ? await fetchThemeNews(rows.map((row) => row.code)) : [];
  const url = `${siteConfig.url}/themes/${theme.slug}`;

  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Themes", url: `${siteConfig.url}/themes` },
          { name: theme.h1, url },
        ]}
      />
      <DatasetStructuredData
        datasetInfo={{
          name: theme.h1,
          description: theme.description,
          url,
          dateModified: snapshot?.asOfDate,
        }}
      />
      {rows.length > 0 && (
        <ItemListStructuredData
          name={theme.h1}
          description={theme.description}
          items={rows.slice(0, 15).map((row) => ({
            name: `${row.code} - ${row.name}`,
            url: `${siteConfig.url}/shorts/${row.code}`,
            description: `${row.shortPct.toFixed(2)}% short interest, ${
              row.shortPctChange4w > 0 ? "+" : ""
            }${row.shortPctChange4w.toFixed(2)}pp over 4 weeks`,
          }))}
        />
      )}

      <PageHead
        crumbs={[{ label: "Themes", href: "/themes" }, { label: theme.h1 }]}
        kicker="Theme"
        title={theme.h1}
        lead={theme.dek}
        actions={
          <ButtonLink href="/screener" icon="filter">
            Screener
          </ButtonLink>
        }
      />

      {snapshot && rows.length > 0 && (
        <FigureStrip
          label={`${theme.h1} summary`}
          items={[
            {
              label: "Median short",
              value: fixed(snapshot.stats.medianShortPct, 2),
              unit: "%",
              sub: `Across ${snapshot.stats.constituents} stocks`,
            },
            {
              label: "Most shorted",
              value: snapshot.stats.mostShorted ? fixed(snapshot.stats.mostShorted.shortPct, 2) : "–",
              unit: snapshot.stats.mostShorted ? "%" : undefined,
              sub: snapshot.stats.mostShorted ? undefined : "No live short data",
              stock: snapshot.stats.mostShorted ?? undefined,
              href: snapshot.stats.mostShorted
                ? `/shorts/${snapshot.stats.mostShorted.code}`
                : undefined,
            },
            {
              label: "Biggest rise",
              note: "4 weeks",
              value: snapshot.stats.biggestRiser ? signed(snapshot.stats.biggestRiser.changePp, 2) : "–",
              unit: snapshot.stats.biggestRiser ? "pp" : undefined,
              sub: snapshot.stats.biggestRiser ? undefined : "Nothing rose over 4 weeks",
              stock: snapshot.stats.biggestRiser ?? undefined,
              href: snapshot.stats.biggestRiser
                ? `/shorts/${snapshot.stats.biggestRiser.code}`
                : undefined,
            },
            {
              label: "Above 5% short",
              value: String(snapshot.stats.aboveFivePct),
              sub: `Of ${snapshot.stats.constituents} stocks`,
              logos: rows.filter(({ shortPct }) => shortPct >= 5).map(({ code }) => code),
            },
          ]}
        />
      )}

      {rows.length > 0 ? (
        <Section
          id="stocks"
          title="Stocks in the theme"
          sub={
            <>
              {rows.length} stocks, most shorted first.
              {snapshot?.asOfDate && (
                <>
                  {" "}
                  Short positions as of{" "}
                  <time dateTime={snapshot.asOfDate}>{shortDate(snapshot.asOfDate, true)}</time>, from
                  ASIC, with a T+4 delay.
                </>
              )}
            </>
          }
        >
          <ThemeStocks rows={rows} caption={theme.h1} />
          <p className="sh-fineprint">
            Membership is curated and verified against company metadata. A wrong member is worse than a
            missing one. Refine further in the <TextLink href="/screener">screener</TextLink>.
          </p>
        </Section>
      ) : (
        <p className="sh-card sh-muted">
          {snapshot
            ? "No live short data for this theme’s stocks. Check back after the next ASIC report."
            : "Theme data is temporarily unavailable. It refreshes automatically."}
        </p>
      )}

      {series.length > 0 && (
        <ChartCard
          id="theme-chart-heading"
          title="Theme short interest over time"
          sub="Weekly average. The shaded band runs from the least to the most shorted stock in it."
        >
          <div className="sh-kept">
            <ThemeShortInterestChart points={series} themeName={theme.h1} />
          </div>
        </ChartCard>
      )}

      {news.length > 0 && (
        <Section id="theme-news-heading" title={`Latest ${theme.name.toLowerCase()} news`}>
          <ThemeNews items={news} />
        </Section>
      )}

      <Section id="about" title="About this theme">
        <div className="sh-prose">
          <p>{theme.blurb}</p>
          <p>
            Short positions come from official ASIC short position reports (published with a T+4
            trading-day delay) joined with daily price and volume data. The chart averages the stocks
            reporting in each week and shades the range between the least and most shorted of them. A
            member with no data that week is absent from the average rather than counted as zero.
          </p>
        </div>
      </Section>

      <Related
        groups={[
          {
            title: "Related themes",
            links: theme.relatedThemes.flatMap((related) => {
              const other = THEMES[related];
              return other ? [{ href: `/themes/${other.slug}`, label: other.h1 }] : [];
            }),
          },
          {
            title: "Related industries",
            links: theme.relatedIndustries.map((industry) => ({
              href: `/industry/${createSlug(industry)}`,
              label: industry,
            })),
          },
          {
            title: "More lists",
            links: [
              { href: "/themes", label: "All themes" },
              { href: "/scans", label: "Short interest scans" },
              { href: "/top", label: "Most shorted ASX stocks" },
              { href: "/statistics", label: "ASX short selling statistics" },
            ],
          },
        ]}
      />
    </main>
  );
}
