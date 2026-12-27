import "~/styles/uplift/markets.css";
import { getBattlegrounds } from "~/app/actions/getBattlegrounds";
import { toBattlegroundRows } from "~/app/battlegrounds/types";
import { loadDivergence } from "~/app/pulse/divergence/load-divergence";
import { metadata as current } from "~/app/pulse/divergence/page";
import { BattlegroundView } from "~/gen/shorts/v1alpha1/market_pb";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";
import { BreadcrumbListSchema, DatasetStructuredData } from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { shortDate } from "~/@/components/uplift/format";
import { DivergenceBoard } from "~/@/components/uplift/markets/divergence-board";
import { ShortsPriceScatter } from "~/@/components/uplift/markets/shorts-price-scatter";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { FigureStrip } from "~/@/components/uplift/figure-strip";
import { ButtonLink } from "~/@/components/uplift/primitives";
import { siteConfig } from "~/@/config/site";
import { hasStockPage } from "~/@/lib/stock-code";
import { asicDate } from "~/@/lib/uplift/asic-date";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/pulse/divergence` in the uplift: where large holders disagree with short sellers. */

export const metadata = withShareImage(current, {
  alt: "ASX Short vs Insider & Substantial-Holder Divergence",
});

// As app/pulse/divergence/page.tsx.
export const revalidate = 3600;

const URL = `${siteConfig.url}/pulse/divergence`;
const TITLE = "Short vs. Insider & Substantial-Holder Divergence";
const DESCRIPTION =
  "Live ASX signal feed cross-referencing ASIC daily short positions with substantial-holder notices (Forms 603–605) and Appendix 3Y director trades.";

export default async function DivergencePage() {
  const [summary, crowded] = await Promise.all([
    loadDivergence(),
    // The read that loadDivergence makes; one request answers both.
    getBattlegrounds(BattlegroundView.SQUEEZE, 50, 0).catch(() => null),
  ]);
  const { counts, noticesAsOf } = summary;
  const shortAsOf = asicDate(summary.shortAsOf);
  // No match means none only when both sides were read. Otherwise it is a read that failed.
  const loaded = counts.total > 0 || (Boolean(crowded?.stocks.length) && noticesAsOf !== null);
  const dots = toBattlegroundRows(crowded?.stocks ?? [])
    .filter(
      ({ stockCode, latestPrice, shortPctChange4w, priceChange1m }) =>
        hasStockPage(stockCode) &&
        latestPrice > 0 &&
        Number.isFinite(shortPctChange4w) &&
        Number.isFinite(priceChange1m),
    )
    .map((row) => ({
      code: row.stockCode,
      name: row.companyName || row.stockCode,
      x: row.shortPctChange4w,
      y: row.priceChange1m,
      size: row.shortPct,
    }));

  return (
    <main id="content" className="sh-page sh-page--flat sh-markets">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Market Pulse", url: `${siteConfig.url}/pulse` },
          { name: "Divergence Signals", url: URL },
        ]}
      />
      <DatasetStructuredData
        datasetInfo={{
          name: TITLE,
          description: DESCRIPTION,
          url: URL,
          dateModified: shortAsOf ?? undefined,
        }}
      />
      <LLMMeta
        title={TITLE}
        description={DESCRIPTION}
        url={URL}
        keywords={[
          "ASX short divergence",
          "substantial holder notices",
          "Appendix 3Y director trades",
          "ASIC short positions",
        ]}
        dataSource="ASIC & ASX"
        dataFrequency="daily"
        lastUpdated={shortAsOf ?? undefined}
      />
      <PageHead
        crumbs={[{ label: "Pulse", href: "/pulse" }, { label: "Divergence" }]}
        title="Short sellers against insiders and large holders"
        lead="Elevated ASIC short positions set against substantial-holder filings and director trades, to show where institutional capital disagrees with short sellers."
        actions={
          <>
            <ButtonLink href="/ownership/notices" icon="docs">
              All substantial notices
            </ButtonLink>
            <ButtonLink href="/strategies/short-backtest" icon="backtest">
              Backtester
            </ButtonLink>
          </>
        }
      />

      {loaded ? (
        <>
          <FigureStrip
            label="Signals in figures"
            items={[
              {
                label: "Matched stocks",
                value: String(counts.total),
                sub: "2% short or more, with a filing in 90 days",
              },
              {
                label: "Institutions against shorts",
                value: String(counts.bullishDivergence),
                sub: "Accumulating into elevated shorts",
              },
              {
                label: "Shorts covering and holders buying",
                value: String(counts.squeezeFuel),
                sub: "Falling shorts, institutions adding",
              },
              {
                label: "Shorts and holders exiting",
                value: String(counts.bearishAlignment),
                sub: "Short pressure, holders reducing",
              },
            ]}
          />

          <DivergenceBoard summary={{ ...summary, shortAsOf }} />
        </>
      ) : (
        <p className="sh-dnote" role="status">
          The signals did not load. Please try again shortly.
        </p>
      )}

      {dots.length > 2 && (
        <ShortsPriceScatter
          items={dots}
          foot={`Source: ASIC short position reports${shortAsOf ? ` to ${shortDate(shortAsOf, true)}` : ""}, published four trading days later, and ASX closing prices.`}
        />
      )}

      <p className="sh-mk-note">
        Sources: ASIC daily short-position reports (T+4 publication lag
        {shortAsOf ? `, latest ${shortDate(shortAsOf, true)}` : ""}), ASX Forms 603, 604 and 605
        substantial-holder notices (trailing 90 days
        {noticesAsOf ? `, latest ${shortDate(noticesAsOf, true)}` : ""}), and ASX Appendix 3Y
        director-interest filings. A mechanical cross-reference only, not financial advice.
      </p>

      <div className="sh-kept">
        <DigestSubscribeStrip context="divergence" />
      </div>
    </main>
  );
}
