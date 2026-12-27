import type { IndustryStats } from "~/app/actions/industry/getIndustryData";
import { getStockCrowdingStatus, type StockCrowdingStatus } from "~/@/lib/industry-intelligence";
import { industryCover } from "~/@/lib/uplift/markets";
import { fixed } from "../format";
import { FigureStrip } from "../figure-strip";
import { Delta } from "../primitives";
import { SecurityCell } from "./security-cell";

export interface IndustryStock {
  code: string;
  name: string;
  shortPercent: number;
  change?: number;
}

const LEVELS: { key: StockCrowdingStatus; name: string; says: string }[] = [
  { key: "crowded", name: "Crowded", says: "10% or more" },
  { key: "elevated", name: "Elevated", says: "5% to 9.99%" },
  { key: "watching", name: "Watching", says: "Below 5%" },
];
const LEVEL_NAME = Object.fromEntries(LEVELS.map(({ key, name }) => [key, name]));

/** Whether the changes loaded. Every one at zero is no figure at all. */
export const hasChanges = (stocks: readonly IndustryStock[]) =>
  stocks.some(({ change }) => change !== undefined && change !== 0);

export function IndustryFigures({
  industry,
  stocks,
}: {
  industry: IndustryStats;
  stocks: IndustryStock[];
}) {
  const top = industry.topStock;
  const crowded = stocks.filter(({ shortPercent }) => shortPercent > 10);
  const rising = stocks
    .filter(({ change }) => (change ?? 0) > 0)
    .sort((a, b) => b.change! - a.change!);
  return (
    <FigureStrip
      label={`${industry.name} in figures`}
      items={[
        {
          label: "Average short position",
          value: fixed(industry.avgShortPercent, 2),
          unit: "%",
          sub: industryCover(industry.name, industry.stockCount),
        },
        { label: "Stocks tracked", value: String(industry.stockCount), sub: "With a reported position" },
        {
          label: "Highly shorted",
          value: String(crowded.length),
          sub: `Above 10%, of the ${stocks.length} tracked`,
          logos: crowded.map(({ code }) => code),
        },
        hasChanges(stocks)
          ? {
              label: "Short interest rising",
              value: String(rising.length),
              sub: "Against 3 months ago",
              logos: rising.map(({ code }) => code),
            }
          : {
              label: "Most shorted",
              value: fixed(top?.shortPercent, 2),
              unit: "%",
              stock: top ? { code: top.code, name: stocks.find(({ code }) => code === top.code)?.name } : undefined,
              href: top ? `/shorts/${top.code}` : undefined,
            },
      ]}
    />
  );
}

/** How the industry's stocks split between the three levels the site uses. */
export function IndustryMix({ name, stocks }: { name: string; stocks: IndustryStock[] }) {
  const parts = LEVELS.map((level) => ({
    ...level,
    count: stocks.filter(({ shortPercent }) => getStockCrowdingStatus(shortPercent) === level.key)
      .length,
  }));
  return (
    <section className="sh-card sh-chartcard" aria-labelledby="industry-mix">
      <div>
        <h2 id="industry-mix" className="sh-chartcard-title">
          How crowded the shorts are
        </h2>
        <p className="sh-chartcard-sub">
          The {stocks.length} {name} stocks tracked, by the share of each that is sold short.
        </p>
      </div>
      <div className="sh-mk-mixbar" aria-hidden>
        {parts.map(
          ({ key, count }) => count > 0 && <i key={key} data-level={key} style={{ flex: count }} />,
        )}
      </div>
      <dl className="sh-mk-mix">
        {parts.map(({ key, name: level, says, count }) => (
          <div key={key}>
            <dt>
              <i data-level={key} aria-hidden />
              {level}
            </dt>
            <dd>
              <b>{count}</b>
              {says}
            </dd>
          </div>
        ))}
      </dl>
      <p className="sh-chartcard-foot">Source: ASIC, daily, published four trading days later.</p>
    </section>
  );
}

/** The industry's most shorted stocks. */
export function IndustryTable({ stocks, shown = 50 }: { stocks: IndustryStock[]; shown?: number }) {
  const changes = hasChanges(stocks);
  return (
    <div className="sh-table-wrap">
      <table className="sh-table">
        <caption>
          Short interest as a percentage of shares on issue.
          {changes && " Change is over three months."}
          {stocks.length > shown && ` Showing the first ${shown} of ${stocks.length} stocks.`}
        </caption>
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">Stock</th>
            <th scope="col">Level</th>
            <th scope="col" className="is-num">
              Short
            </th>
            {changes && (
              <th scope="col" className="is-num">
                Change
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {stocks.slice(0, shown).map((stock, index) => (
            <tr key={stock.code}>
              <td className="sh-rank sh-num">{index + 1}</td>
              <th scope="row">
                <SecurityCell code={stock.code} name={stock.name} />
              </th>
              <td>{LEVEL_NAME[getStockCrowdingStatus(stock.shortPercent)]}</td>
              <td className="is-num">{fixed(stock.shortPercent, 2)}%</td>
              {changes && (
                <td className="is-num">
                  {stock.change === undefined ? "n/a" : <Delta value={stock.change} />}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
