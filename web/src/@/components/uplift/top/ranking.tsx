"use client";

import { useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { EmbedDialog } from "~/@/components/ui/embed-dialog";
import { HOME_PERIODS, HOME_RANKED, type HomePeriod } from "~/@/lib/uplift/home-shorts";
import {
  TOP_VIEWS,
  inView,
  toTopStock,
  type TopStock,
  type TopView,
} from "~/@/lib/uplift/top-stocks";
import { useKept } from "../page/use-kept";
import { cx, fixed } from "../format";
import { SearchBox } from "../page/search-box";
import { StockCell } from "../page/stock-cell";
import { ViewTabs } from "../page/view-tabs";
import { Delta, NotComparable } from "../primitives";
import { RangePicker } from "../range-picker";
import { Sparkline } from "../sparkline";

// Drawn only when it is chosen.
const ShortsMap = dynamic(() => import("../home/shorts-map").then((m) => m.ShortsMap), {
  ssr: false,
  loading: () => <div className="sh-card sh-map-wait" aria-busy />,
});

const SHAPES = [
  { value: "table", label: "Table" },
  { value: "map", label: "Map" },
] as const;

/** The hundred most shorted stocks: ranked, or by what moved, as a table or a map. */
export function Ranking({ stocks: initial, asOf }: { stocks: TopStock[]; asOf: string }) {
  const [view, setView] = useKept<TopView>("top view", "rank");
  const [shape, setShape] = useKept<"table" | "map">("top shape", "table");
  const [query, setQuery] = useKept("top query", "");
  const [period, setPeriod] = useKept<HomePeriod>("top period", "3m");
  const [byPeriod, setByPeriod] = useKept<Partial<Record<HomePeriod, TopStock[]>>>("top rows", {
    "3m": initial,
  });
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const wanted = useRef<HomePeriod>(period);
  const stocks = byPeriod[period] ?? initial;
  const periodName = HOME_PERIODS.find(({ value }) => value === period)!.name;

  const choose = async (next: HomePeriod) => {
    wanted.current = next;
    setFailed(false);
    if (byPeriod[next]) {
      setPeriod(next);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { loadSeries } = await import("../home/load-rows");
      const industries = new Map(initial.map(({ code, industry }) => [code, industry]));
      const rows = (await loadSeries(next, HOME_RANKED, 0)).map((raw, index) =>
        toTopStock(raw, index + 1, industries.get(raw.productCode)),
      );
      if (rows.length === 0) throw new Error("no rows");
      setByPeriod((current) => ({ ...current, [next]: rows }));
      if (wanted.current === next) setPeriod(next);
    } catch {
      if (wanted.current === next) setFailed(true);
    } finally {
      if (wanted.current === next) setLoading(false);
    }
  };

  const rows = useMemo(() => {
    const text = query.trim().toLowerCase();
    const all = inView(stocks, view);
    return text
      ? all.filter(
          ({ code, name }) =>
            code.toLowerCase().includes(text) || name.toLowerCase().includes(text),
        )
      : all;
  }, [stocks, view, query]);

  return (
    <section className="sh-section sh-topsection" aria-label="Rankings">
      <div className="sh-tool-bar">
        <ViewTabs id="top-view" label="Order" options={TOP_VIEWS} value={view} onChange={setView} />
        <RangePicker label="Show as" options={SHAPES} value={shape} onChange={setShape} />
      </div>
      {shape === "map" ? (
        <ShortsMap stocks={initial} asOf={asOf} />
      ) : (
        <>
          <div className="sh-tool-bar">
            <SearchBox
              label="Find a stock in the list"
              placeholder="Code or company"
              value={query}
              onChange={setQuery}
            />
            <div className="sh-tool-bar">
              <RangePicker
                label="Change over"
                options={HOME_PERIODS}
                value={loading ? wanted.current : period}
                onChange={(next) => void choose(next)}
              />
              <EmbedDialog target={{ kind: "top-shorts", limit: 20 }} />
            </div>
          </div>
          {failed && <p role="alert">That period did not load. Choose it again to retry.</p>}
          <div
            id="top-view-panel"
            role="tabpanel"
            aria-labelledby={`top-view-${view}`}
            className={cx("sh-table-wrap", loading && "is-stale")}
            aria-busy={loading}
          >
            <table className="sh-table sh-toplist">
              <caption>
                Short interest as a percentage of shares on issue, ASIC report for {asOf}. Change
                and trend are over {periodName}. n/c marks a stock whose two ends cannot be
                compared.
              </caption>
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Stock</th>
                  <th scope="col" className="is-wide">
                    Industry
                  </th>
                  <th scope="col" className="is-num">
                    Short
                  </th>
                  <th scope="col" className="is-num is-wide">
                    {view === "range" ? "High less low" : "Change"}
                  </th>
                  <th scope="col" className="is-num">
                    Trend
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((stock) => {
                  const moved =
                    view === "range" ? (
                      `${fixed(stock.range, 2)} pp`
                    ) : stock.change === null ? (
                      <NotComparable note={stock.note ?? "No comparable figure"} />
                    ) : (
                      <Delta value={stock.change} />
                    );
                  return (
                    <tr key={stock.code}>
                      <td className="sh-rank sh-num">{stock.rank}</td>
                      <th scope="row">
                        <StockCell code={stock.code} name={stock.name} />
                      </th>
                      <td className="is-wide">{stock.industry ?? "–"}</td>
                      <td className="is-num">
                        {fixed(stock.pct, 2)}%
                        {/* A phone has one column for both, which leaves room for the chart. */}
                        <span className="sh-toplist-moved">{moved}</span>
                      </td>
                      <td className="is-num is-wide">{moved}</td>
                      <td className="is-num sh-toplist-trend">
                        <Sparkline
                          values={stock.trend}
                          width={132}
                          height={40}
                          label={`${stock.code} short interest, ${periodName}`}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {rows.length === 0 && (
              <p className="sh-table-none">
                {query.trim()
                  ? `No stock in the list matches “${query.trim()}”.`
                  : "No stock to show."}
              </p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
