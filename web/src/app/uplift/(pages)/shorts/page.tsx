import "~/styles/uplift/list-pages.css";
import { bailOnEmptyRender } from "~/app/actions/config";
import { getTopShortsData } from "~/app/actions/getTopShorts";
import { metadata as current } from "~/app/shorts/page";
import { latestAsicDataDate } from "~/@/components/home/asic-data-freshness";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { JsonLd } from "~/@/components/seo/json-ld";
import { fixed, shortDate, signed } from "~/@/components/uplift/format";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { PositionList } from "~/@/components/uplift/positions/position-list";
import { FigureStrip, type Figure } from "~/@/components/uplift/figure-strip";
import { ButtonLink, Section, TextLink } from "~/@/components/uplift/primitives";
import { siteConfig } from "~/@/config/site";
import { FIRST_POSITIONS, addPositions, movers } from "~/@/lib/uplift/positions";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/shorts` in the uplift: every reported position. The current one is app/shorts/page.tsx. */

export const metadata = withShareImage(current, { alt: "ASX Short Positions — Shorted.com.au" });

// As app/shorts/page.tsx.
export const revalidate = 21600;

const URL = `${siteConfig.url}/shorts`;

export default async function ShortsPage() {
  const data = await getTopShortsData("3m", FIRST_POSITIONS, 0);
  const series = data?.timeSeries ?? [];
  if (series.length === 0) await bailOnEmptyRender();
  const positions = addPositions(
    [],
    { timeSeries: series, offset: data?.offset },
    { offset: 0, limit: FIRST_POSITIONS },
  );
  // Nothing on the page is dated without a report in the rows.
  const newest = latestAsicDataDate(series);

  return (
    <main id="content" className="sh-page sh-page--flat sh-lists">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "ASX Short Positions", url: URL },
        ]}
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "ItemList",
          name: "ASX Short Positions — All Shorted Stocks",
          description: "Daily-updated rankings of ASX-listed stocks by ASIC-reported short interest %.",
          numberOfItems: series.length,
          url: URL,
          itemListOrder: "https://schema.org/ItemListOrderDescending",
          isPartOf: { "@type": "WebSite", url: siteConfig.url, name: siteConfig.name },
          itemListElement: series.slice(0, 20).map((item, index) => ({
            "@type": "ListItem",
            position: index + 1,
            url: item.productCode ? `${URL}/${item.productCode}` : undefined,
            name: item.name || item.productCode,
          })),
        }}
      />

      <PageHead
        kicker="Shorts"
        title="ASX short positions, the full list"
        lead={
          <>
            Every short position reported to ASIC across the Australian Securities Exchange, most
            shorted first.
            {newest && (
              <>
                {" "}
                ASIC report for <time dateTime={isoDay(newest)}>{shortDate(isoDay(newest), true)}</time>,
                published four trading days later.
              </>
            )}
          </>
        }
        actions={
          <>
            <ButtonLink href="/top" icon="bars-down">
              Top 100
            </ButtonLink>
            <ButtonLink href="/screener" icon="filter">
              Screener
            </ButtonLink>
          </>
        }
      />

      <Figures positions={positions} />
      <PositionList initial={positions} />

      <Section id="about-positions" title="About this list">
        <div className="sh-prose">
          <p>
            The data comes from official ASIC short position reports, updated daily with a delay of four
            trading days, and covers every reported ASX stock. Use it to track short interest and see
            where short sellers are most active.
          </p>
          <p>
            For the leaders by industry and as a map,{" "}
            <TextLink href="/top">view the top 100 most shorted ASX stocks</TextLink>.
          </p>
        </div>
      </Section>
    </main>
  );
}

/** The largest figures among the rows in the HTML, over their three months. */
function Figures({ positions: { stocks } }: { positions: { stocks: Parameters<typeof movers>[0] } }) {
  const first = stocks[0];
  if (!first) return null;
  const { rose, fell, widest } = movers(stocks);
  const figure = (
    label: string,
    note: string,
    stock: (typeof stocks)[number] | undefined,
    value: string,
    unit: string,
  ): Figure[] =>
    stock
      ? [{ label, note, value, unit, stock, trend: stock.trend, href: `/shorts/${stock.code}` }]
      : [];
  const among = `Top ${stocks.length}, 3 months`;
  return (
    <FigureStrip
      label={`The ${stocks.length} most shorted in figures`}
      items={[
        ...figure("Most shorted", "Of its shares on issue", first, fixed(first.pct, 2), "%"),
        ...figure("Biggest rise", among, rose[0], signed(rose[0]?.change, 2), "pp"),
        ...figure("Biggest fall", among, fell[0], signed(fell[0]?.change, 2), "pp"),
        ...figure("Widest range", among, widest[0], fixed(widest[0]?.range, 2), "pp"),
      ]}
    />
  );
}

// ASIC dates a report at midnight in Sydney or UTC; eleven hours on, both are on its own day.
const isoDay = (date: Date) => new Date(date.getTime() + 11 * 3_600_000).toISOString().slice(0, 10);
