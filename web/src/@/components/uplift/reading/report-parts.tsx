import type { ReactNode } from "react";
import { LinkifiedNarrative } from "~/@/components/reports/linkified-narrative";
import type { TopStockRow } from "~/@/components/reports/top-stocks-table";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { safeExternalHref } from "~/@/lib/safe-external-href";
import type {
  EnhancedReportMover,
  EnhancedWeeklyReportNarrative,
  ReportCitation,
  ReportIndustryStat,
} from "~/app/actions/reports/getReportData";
import { cx, fixed } from "../format";
import { StockCell } from "../page/stock-cell";
import { FigureStrip, type Figure } from "../figure-strip";
import { Delta, SectorIcon, TextLink } from "../primitives";
import { Sparkline } from "../sparkline";
import { StockLogo } from "../stock-logo";
import { TrendChart } from "./trend-chart";

/** The parts of a weekly, monthly or yearly report. Reports before mid 2026 lack some fields. */

const TREND = { width: 96, height: 28 };
/** Fewer weeks than this are no trend. */
const FEWEST_WEEKS = 3;

/** A paragraph of the report's own text, with its citations and its stocks as links. */
export function Narrative({
  text,
  citations,
  codes,
}: {
  text: string;
  citations: ReportCitation[];
  codes: string[];
}) {
  return (
    <p className="sh-kept sh-rd-p">
      <LinkifiedNarrative text={text} citations={citations} validCodes={codes} />
    </p>
  );
}

/** What the report cites. A citation in the text links to its line here. */
export function Sources({ citations }: { citations: ReportCitation[] }) {
  return (
    <ol className="sh-rd-sources">
      {citations.map((citation) => {
        const href = safeExternalHref(citation.url);
        return (
          <li key={citation.id} id={citation.id}>
            {href ? (
              <a href={href} target="_blank" rel="noopener noreferrer" className="sh-lnk">
                {citation.source}
              </a>
            ) : (
              citation.source
            )}
            {citation.date && ` (${citation.date})`}
            {citation.type && `, ${citation.type.replace(/_/g, " ")}`}
          </li>
        );
      })}
    </ol>
  );
}

/** Logos of the first few stocks of a report. */
export function Stack({ codes, size = 26 }: { codes: readonly string[]; size?: number }) {
  return (
    <span className="sh-lstack" aria-hidden>
      {codes.map((code) => (
        <span key={code} className="sh-lstack-item">
          <StockLogo code={code} size={size} />
        </span>
      ))}
    </span>
  );
}

/** The most shorted stock of the report and its last thirteen weeks. */
export function TopStockCard({ stock }: { stock: TopStockRow }) {
  const weeks = stock.history ?? [];
  if (weeks.length < FEWEST_WEEKS) return null;
  return (
    <aside className="sh-card sh-rd-top" aria-label={`Most shorted: ${stock.name}`}>
      <div className="sh-rd-top-head">
        <StockCell code={stock.code} name={stock.name} />
        <span className="sh-badge sh-badge--coral">Most shorted</span>
      </div>
      <TrendChart code={stock.code} weeks={weeks} />
      <p className="sh-rd-note">
        {stock.code} is {fixed(stock.shortPct, 2)}% short. The line is its short interest each week.
      </p>
    </aside>
  );
}

/** A strip of any number of figures from three to eight. */
export function ReportFigures({ items }: { items: Figure[] }) {
  return (
    <div className="sh-rd-figs" data-n={items.length}>
      <FigureStrip label="The report in figures" items={items} />
    </div>
  );
}

/** The figures of a report, with what the plain ASIC data has where the report has none. */
export function reportFigures({
  stats,
  stocks,
  top,
  days,
}: {
  stats: EnhancedWeeklyReportNarrative["marketStats"];
  stocks: number;
  top?: { code: string; shortPercent: number };
  days?: number;
}): Figure[] {
  const items: Figure[] = [
    { label: "Stocks shorted", value: String(stats?.totalStocksShorted ?? stocks) },
  ];
  const most = stats
    ? { code: stats.maxShortCode, pct: stats.maxShortPct }
    : top && { code: top.code, pct: top.shortPercent };
  items.push({
    label: "Most shorted",
    value: most ? most.pct.toFixed(2) : "–",
    unit: most ? "%" : undefined,
    sub: most?.code,
    href: most?.code ? `/shorts/${most.code}` : undefined,
  });
  if (stats) {
    items.push({
      label: "Average short",
      value: stats.avgShortPct.toFixed(2),
      unit: "%",
      sub: <Delta value={stats.wowAvgChange} />,
    });
    if (stats.medianShortPct > 0) {
      items.push({ label: "Median short", value: stats.medianShortPct.toFixed(2), unit: "%" });
    }
    if (stats.riserCount > 0 || stats.fallerCount > 0) {
      items.push(
        { label: "Shorts rising", value: String(stats.riserCount), sub: "Stocks" },
        { label: "Shorts falling", value: String(stats.fallerCount), sub: "Stocks" },
      );
    }
    if (stats.stocksAbove10Pct > 0) {
      items.push({
        label: "Above 10% short",
        value: String(stats.stocksAbove10Pct),
        sub: stats.stocksAbove5Pct > 0 ? `${stats.stocksAbove5Pct} above 5%` : undefined,
      });
    }
  }
  if (days !== undefined) items.push({ label: "Trading days", value: String(days) });
  return items;
}

export function TopStocks({
  stocks,
  change,
}: {
  stocks: readonly TopStockRow[];
  /** What the change is over, `week on week`. Left out where the report has none. */
  change?: string;
}) {
  const trend = stocks.some(({ history }) => (history?.length ?? 0) >= FEWEST_WEEKS);
  const cover = stocks.some(({ daysToCover }) => (daysToCover ?? 0) > 0);
  return (
    <div className="sh-table-wrap">
      <table className="sh-table">
        <caption>
          Short interest as a percentage of shares on issue.
          {change && ` Change is ${change}.`}
          {trend && " Trend is the last 13 weeks."}
          {cover &&
            " Days to cover is the reported short shares over the 20-day average volume."}
        </caption>
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">Stock</th>
            <th scope="col" className="is-wide">
              Industry
            </th>
            {trend && (
              <th scope="col" className="is-num is-wide">
                Trend
              </th>
            )}
            {cover && (
              <th scope="col" className="is-num is-wide">
                Days to cover
              </th>
            )}
            <th scope="col" className="is-num">
              Short
            </th>
            {change && (
              <th scope="col" className="is-num">
                Change
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {stocks.map((stock) => (
            <tr key={stock.code}>
              <td className="sh-rank sh-num">{stock.rank}</td>
              <th scope="row">
                <StockCell code={stock.code} name={stock.name} />
                {stock.isNewEntrant && <span className="sh-rd-under">New to the list</span>}
              </th>
              <td className="is-wide">{industryLabel(stock.industry) || "–"}</td>
              {trend && (
                <td className="is-num is-wide">
                  <Trend code={stock.code} history={stock.history} />
                </td>
              )}
              {cover && (
                <td className="is-num is-wide">
                  {(stock.daysToCover ?? 0) > 0 ? fixed(stock.daysToCover, 1) : "–"}
                </td>
              )}
              <td className="is-num">{fixed(stock.shortPct, 2)}%</td>
              {change && (
                <td className="is-num">
                  <Delta value={stock.wowChange} />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Movers({ movers }: { movers: readonly EnhancedReportMover[] }) {
  const trend = movers.some(({ history }) => (history?.length ?? 0) >= FEWEST_WEEKS);
  return (
    <div className="sh-table-wrap">
      <table className="sh-table">
        <thead>
          <tr>
            <th scope="col">Stock</th>
            <th scope="col" className="is-wide">
              Industry
            </th>
            {trend && (
              <th scope="col" className="is-num is-wide">
                Trend, 13 weeks
              </th>
            )}
            <th scope="col" className="is-num is-wide">
              Before
            </th>
            <th scope="col" className="is-num">
              Now
            </th>
            <th scope="col" className="is-num">
              Change
            </th>
          </tr>
        </thead>
        <tbody>
          {movers.map((mover) => {
            const unusual = Math.abs(mover.zScore ?? 0);
            const streak = mover.streakWeeks ?? 0;
            return (
              <tr key={mover.code}>
                <th scope="row">
                  <StockCell code={mover.code} name={mover.name} />
                  {(unusual >= 2 || streak >= 3) && (
                    <span className="sh-rd-under">
                      {unusual >= 2 && (
                        <span title="Standard deviations against this stock's own 13-week change history">
                          <b>Unusual move</b>
                          <span className="sh-phone-off">
                            , {unusual.toFixed(1)}σ against its 13-week norm
                          </span>
                        </span>
                      )}
                      {unusual >= 2 && streak >= 3 && ". "}
                      {streak >= 3 && `${streak} weeks in a row the same way`}
                    </span>
                  )}
                </th>
                <td className="is-wide">{industryLabel(mover.industry) || "–"}</td>
                {trend && (
                  <td className="is-num is-wide">
                    <Trend code={mover.code} history={mover.history} />
                  </td>
                )}
                <td className="is-num is-wide">{fixed(mover.previousPct, 2)}%</td>
                <td className="is-num">{fixed(mover.currentPct, 2)}%</td>
                <td className="is-num">
                  <Delta value={mover.change} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Average short interest by industry, the highest first. */
export function Industries({
  industries,
  change,
}: {
  industries: readonly ReportIndustryStat[];
  change: string;
}) {
  const rows = industries
    // The report groups by the raw field: the ASX's "Class Pend" is no industry.
    .filter(({ industry }) => industryLabel(industry))
    .sort((a, b) => b.avgShortPct - a.avgShortPct);
  const most = Math.max(...rows.map(({ avgShortPct }) => avgShortPct), 0.0001);
  if (rows.length === 0) return null;
  return (
    <div className="sh-table-wrap">
      <table className="sh-table">
        <caption>Average short interest of the stocks in each industry. Change is {change}.</caption>
        <thead>
          <tr>
            <th scope="col">Industry</th>
            <th scope="col" className="is-wide">
              <span className="sh-visually-hidden">Against the highest</span>
            </th>
            <th scope="col" className="is-num">
              Average
            </th>
            <th scope="col" className="is-num">
              Change
            </th>
            <th scope="col" className="is-num is-wide">
              Stocks
            </th>
            <th scope="col" className="is-num is-wide">
              Most shorted in it
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.industry}>
              <th scope="row">
                <span className="sh-iconcell">
                  <SectorIcon industry={row.industry} size={24} />
                  {industryLabel(row.industry)}
                </span>
              </th>
              <td className="is-wide" aria-hidden>
                <span className="sh-rd-bar">
                  <span style={{ width: `${Math.max((row.avgShortPct / most) * 100, 1.5).toFixed(1)}%` }} />
                </span>
              </td>
              <td className="is-num">{fixed(row.avgShortPct, 2)}%</td>
              <td className="is-num">
                <Delta value={row.wowChange} />
              </td>
              <td className="is-num is-wide">{row.stockCount}</td>
              <td className="is-num is-wide">
                {row.topStockCode ? (
                  <>
                    <TextLink href={`/shorts/${row.topStockCode}`}>{row.topStockCode}</TextLink>{" "}
                    {fixed(row.topStockPct, 2)}%
                  </>
                ) : (
                  "–"
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Trend({ code, history = [] }: { code: string; history?: number[] }) {
  if (history.length < FEWEST_WEEKS) return <>–</>;
  return <Sparkline values={history} {...TREND} label={`${code} short interest, 13 weeks`} />;
}

/** The report's own summary, set large, beside its most shorted stock. */
export function Story({ summary, aside }: { summary?: ReactNode; aside?: ReactNode }) {
  if (!summary && !aside) return null;
  return (
    <section className={cx("sh-rd-story", !aside && "sh-rd-story--solo")} aria-label="The story">
      {summary && <div className="sh-rd-summary">{summary}</div>}
      {aside}
    </section>
  );
}
