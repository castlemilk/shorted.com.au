import { getHomeMarketMoves } from "~/app/actions/market-moves/getMarketMoves";
import { getReportsList } from "~/app/actions/reports/getReportData";
import { getMarketNews } from "~/app/actions/getStockNews";
import { MarketMoveCard } from "~/@/components/market-moves/market-move-card";
import { shortDate } from "~/@/components/uplift/format";
import { IconTile, RowList, Section, type RowItem } from "~/@/components/uplift/primitives";
import { StockLogo } from "~/@/components/uplift/stock-logo";
import { timestampToMs } from "~/@/lib/cache-freshness";
import { weeklyReportPath } from "~/@/lib/reports/weekly-slug";
import { safeExternalHref } from "~/@/lib/safe-external-href";
import { isLinkableStockCode } from "~/@/lib/stock-code";

/** What moved and why, as the market-moves workflow posts it. Nothing when there is none. */
export async function MarketMoves() {
  const moves = await getHomeMarketMoves();
  if (moves.length === 0) return null;
  return (
    <Section
      id="market-moves"
      title="Market moves"
      action={{ href: "/market-moves", label: "All market moves" }}
    >
      <ul className="sh-tiles sh-tiles--4">
        {moves.map((move) => (
          <li key={move.moveKey}>
            <MarketMoveCard move={move} variant="compact" className="h-full" />
          </li>
        ))}
      </ul>
    </Section>
  );
}

const sydneyDay = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Australia/Sydney",
});

async function newsRows(): Promise<RowItem[]> {
  const articles = (await getMarketNews(12).catch(() => undefined))?.articles ?? [];
  return articles.flatMap((article): RowItem[] => {
    // A scraped address: only a plain web one becomes a link.
    const href = safeExternalHref(article.url);
    if (!href) return [];
    const published = timestampToMs(article.publishedAt);
    const code = isLinkableStockCode(article.stockCode)
      ? article.stockCode.trim().toUpperCase()
      : null;
    return [
      {
        key: article.id,
        title: article.headline,
        href,
        external: true,
        meta: [
          code,
          published !== null && shortDate(sydneyDay.format(new Date(published))),
          article.source,
          article.isPriceSensitive && "price sensitive",
        ]
          .filter(Boolean)
          .join(" · "),
        lead: code ? <StockLogo code={code} size={28} /> : <IconTile name="news" size="sm" />,
      },
    ];
  });
}

const MONTH = new Intl.DateTimeFormat("en-AU", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

async function reportRows(): Promise<RowItem[]> {
  const reports = (await getReportsList("", 8)).filter(({ headline }) => headline);
  return reports.slice(0, 4).map((report) => {
    const weekly = report.reportType === "weekly";
    const period = weekly
      ? `Week ${Number(report.slug.slice(-2))}, ${report.slug.slice(0, 4)}`
      : report.reportType === "monthly"
        ? MONTH.format(new Date(`${report.slug}-01T00:00:00Z`))
        : report.slug;
    return {
      key: `${report.reportType}-${report.slug}`,
      title: report.headline,
      href: weekly
        ? weeklyReportPath(report.slug)
        : `/reports/${report.reportType}/${report.slug}`,
      meta: period,
      lead: <IconTile name="report" size="sm" />,
    };
  });
}

/** The newest coverage beside the site's own reports: two lists of links. */
export async function NewsAndReports() {
  const [news, reports] = await Promise.all([newsRows(), reportRows()]);
  const rows: RowItem[] = [
    ...reports,
    {
      key: "methodology",
      title: "How Shorted reads the ASIC report",
      href: "/methodology",
      meta: "Method, T+4 delay and partial days",
      lead: <IconTile name="docs" size="sm" />,
    },
  ];
  return (
    <div className={news.length > 0 ? "sh-cols sh-cols--wide-left" : undefined}>
      {news.length > 0 && (
        <Section
          id="news"
          title="In the news"
          action={{ href: "/news", label: "Latest ASX short selling news" }}
        >
          <RowList label="In the news" rows={news.slice(0, 6)} />
        </Section>
      )}
      <Section id="reports" title="Reports" action={{ href: "/reports", label: "All reports" }}>
        <RowList label="Reports" rows={rows} />
      </Section>
    </div>
  );
}
