import "~/styles/uplift/markets.css";
import Link from "next/link";
import { bailOnEmptyRender } from "~/app/actions/config";
import { getTopShortsData } from "~/app/actions/getTopShorts";
import { buildFeaturedPairs, pairCollection } from "~/app/compare/featured-pairs";
import { metadata as current } from "~/app/compare/page";
import { latestAsicDataDate } from "~/@/components/home/asic-data-freshness";
import { BreadcrumbStructuredData } from "~/@/components/seo/breadcrumbs";
import { JsonLd } from "~/@/components/seo/json-ld";
import { shortDate } from "~/@/components/uplift/format";
import { PairCards } from "~/@/components/uplift/markets/pair-cards";
import { PairPicker } from "~/@/components/uplift/markets/pair-picker";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Section, TextLink } from "~/@/components/uplift/primitives";
import { withShareImage } from "~/@/lib/uplift/share-image";
import { toTopStock } from "~/@/lib/uplift/top-stocks";

/** `/compare` in the uplift: pick two stocks, or open a pair that is ready. */

export const metadata = withShareImage(current, { alt: "Compare ASX Stocks" });

// As app/compare/page.tsx.
export const revalidate = 86400;

const CARDS = 6;

export default async function ComparePage() {
  // The pairs come from this same read, so it is made once.
  const [pairs, top] = await Promise.all([
    buildFeaturedPairs(),
    getTopShortsData("1m", 30, 0).catch(() => undefined),
  ]);
  if (pairs.length === 0) await bailOnEmptyRender();
  const series = top?.timeSeries?.filter((item) => item != null) ?? [];
  const stocks = series.map((item, index) => toTopStock(item, index + 1));
  const reported = latestAsicDataDate(series);
  const rest = pairs.slice(CARDS);

  return (
    <main id="content" className="sh-page sh-page--flat sh-markets">
      {pairs.length === 0 && <span hidden data-isr-shell="empty" />}
      <BreadcrumbStructuredData items={[{ label: "Compare", href: "/compare" }]} />
      <JsonLd data={pairCollection(pairs)} />
      <PageHead
        kicker="Compare"
        title="Put two ASX stocks side by side"
        lead="How two stocks’ short interest, reported positions and industry compare, from official ASIC short position reports. Updated daily, four trading days behind."
      />
      <PairPicker />

      {pairs.length === 0 ? (
        <p>Comparison pairs are being built. Please check back shortly.</p>
      ) : (
        <Section
          id="featured-comparisons"
          title="Featured comparisons"
          sub={`Pairs from the 30 most shorted stocks.${reported ? ` Short interest at ${shortDate(isoDay(reported), true)}, with the change and the line over one month.` : ""}`}
        >
          <PairCards pairs={pairs.slice(0, CARDS)} stocks={stocks} />
          {rest.length > 0 && (
            <ul className="sh-mk-chips">
              {rest.map(({ slug, a, b, industry }) => (
                <li key={slug}>
                  <Link href={`/compare/${slug}`} prefetch={false} title={industry || undefined}>
                    {a} vs {b}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}

      <p className="sh-mk-note">
        Source: official ASIC short position reports (T+4 delay).{" "}
        <TextLink href="/methodology">Methodology</TextLink> ·{" "}
        <TextLink href="/disclaimer">Disclaimer, not financial advice</TextLink>
      </p>
    </main>
  );
}

// ASIC dates a report at midnight in Sydney or UTC; eleven hours on, both are on its own day.
const isoDay = (date: Date) => new Date(date.getTime() + 11 * 3_600_000).toISOString().slice(0, 10);
