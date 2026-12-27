import { notFound } from "next/navigation";
import "~/styles/uplift/ideas.css";
import "~/styles/uplift/tools2.css";
import { bailOnEmptyRender } from "~/app/actions/config";
import { getScanResults } from "~/app/actions/getScanResults";
import { generateMetadata as current } from "~/app/scans/[slug]/page";
import {
  BreadcrumbListSchema,
  DatasetStructuredData,
  ItemListStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { shortDate } from "~/@/components/uplift/format";
import { Related } from "~/@/components/uplift/ideas/related";
import { ThemeStocks } from "~/@/components/uplift/ideas/theme-stocks";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { FigureStrip } from "~/@/components/uplift/figure-strip";
import { ButtonLink, Section, TextLink } from "~/@/components/uplift/primitives";
import { siteConfig } from "~/@/config/site";
import { SCANS, getScan } from "~/@/lib/scans/registry";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/scans/[slug]` in the uplift. The current one is app/scans/[slug]/page.tsx. */

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata(props: PageProps) {
  return withShareImage(await current(props), { alt: "ASX Short Interest Scan — Shorted.com.au" });
}

// As app/scans/[slug]/page.tsx. No loading.tsx here either: an unknown scan must be a real 404.
export const revalidate = 21600;
export const dynamicParams = true;
export function generateStaticParams(): Array<{ slug: string }> {
  return [];
}

export default async function ScanPage({ params }: PageProps) {
  const { slug } = await params;
  const scan = getScan(slug);
  if (!scan) notFound();

  const results = await getScanResults(scan.slug);
  const rows = results?.rows ?? [];
  if (!results) await bailOnEmptyRender();
  const url = `${siteConfig.url}/scans/${scan.slug}`;
  const all = results ? results.totalCount <= rows.length : true;
  const of = all ? `Of ${rows.length}` : `Of the first ${rows.length}`;
  /** How many, and the logos of those with the most of it. */
  const count = (by: (row: (typeof rows)[number]) => number) => {
    const those = rows.filter((row) => by(row) > 0).sort((a, b) => by(b) - by(a));
    return { value: String(those.length), logos: those.map(({ code }) => code) };
  };

  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Scans", url: `${siteConfig.url}/scans` },
          { name: scan.h1, url },
        ]}
      />
      <DatasetStructuredData
        datasetInfo={{
          name: scan.h1,
          description: scan.description,
          url,
          dateModified: results?.asOfDate,
        }}
      />
      {rows.length > 0 && (
        <ItemListStructuredData
          name={scan.h1}
          description={scan.description}
          items={rows.slice(0, 10).map((row) => ({
            name: `${row.code} - ${row.name}`,
            url: `${siteConfig.url}/shorts/${row.code}`,
            description: `${row.shortPct.toFixed(2)}% short interest, ${
              row.shortPctChange4w > 0 ? "+" : ""
            }${row.shortPctChange4w.toFixed(2)}pp over 4 weeks`,
          }))}
        />
      )}

      <PageHead
        crumbs={[{ label: "Scans", href: "/scans" }, { label: scan.h1 }]}
        kicker="Scan"
        title={scan.h1}
        lead={scan.dek}
        actions={
          <ButtonLink href="/screener" icon="filter">
            Screener
          </ButtonLink>
        }
      />

      {results && rows.length > 0 && (
        <FigureStrip
          label={`${scan.h1} in figures`}
          items={[
            {
              label: "Stocks in this scan",
              value: String(results.totalCount),
              sub: `ASIC report for ${shortDate(results.asOfDate, true)}`,
              logos: rows.map(({ code }) => code),
            },
            { label: "Shorts building", ...count((row) => row.shortPctChange4w), sub: `${of}, over 4 weeks` },
            { label: "Shorts leaving", ...count((row) => -row.shortPctChange4w), sub: `${of}, over 4 weeks` },
            { label: "Price up in a month", ...count((row) => row.priceChange1m), sub: of },
          ]}
        />
      )}

      {results && rows.length > 0 ? (
        <section className="sh-section" aria-label={`${scan.h1} results`}>
          <ThemeStocks
            rows={rows}
            caption={`${scan.h1}, ASIC report for ${shortDate(results.asOfDate, true)}, published four trading days later`}
          />
          {!all && (
            <p className="sh-section-sub">
              Showing the first {rows.length} of {results.totalCount} matches. Refine further in the{" "}
              <TextLink href="/screener">screener</TextLink>.
            </p>
          )}
        </section>
      ) : (
        <div className="sh-empty">
          <h2>{results ? "No stock matches this scan today" : "The scan did not load"}</h2>
          <p>
            {results
              ? "Check back after the next ASIC data drop."
              : "Scan data is temporarily unavailable. It refreshes automatically."}
          </p>
        </div>
      )}

      <Section id="about" title="About this scan">
        <div className="sh-prose">
          <p>{scan.blurb}</p>
          <p>
            All inputs come from official ASIC short position reports (published with a T+4 trading-day
            delay) joined with daily price and volume data; the scan is recomputed every trading day.
            Equities only: ETFs and debt securities are excluded.
          </p>
        </div>
      </Section>

      <Related
        groups={[
          {
            title: "Related scans",
            links: scan.related.flatMap((related) => {
              const other = SCANS[related];
              return other ? [{ href: `/scans/${other.slug}`, label: other.h1 }] : [];
            }),
          },
          {
            title: "Keep looking",
            links: [
              { href: "/themes", label: "Browse by theme" },
              { href: "/top", label: "Most shorted ASX stocks" },
              { href: "/battlegrounds", label: "Short squeeze candidates" },
              { href: "/statistics", label: "ASX short selling statistics" },
            ],
          },
        ]}
      />
    </main>
  );
}
