"use client";

import { useMemo, useState } from "react";
import { CHART_PERIOD_PHRASE } from "~/@/components/charts/chart-views";
import type { ChartPoint } from "~/@/components/charts/types";
import { useStockChartData } from "~/@/components/charts/use-stock-chart-data";
import { gapOf, pairSeries, rebased } from "~/@/lib/uplift/pair-series";
import { shortDate, signed } from "../format";
import { LineChart } from "../page/line-chart";
import { ChartCard } from "../primitives";
import { RangePicker } from "../range-picker";

const PERIODS = [
  { value: "3m", label: "3M" },
  { value: "6m", label: "6M" },
  { value: "1y", label: "1Y" },
  { value: "2y", label: "2Y" },
  { value: "max", label: "Max" },
] as const;
type Period = (typeof PERIODS)[number]["value"];

const VIEWS = [
  { value: "both", label: "Both" },
  { value: "short", label: "Short interest" },
  { value: "price", label: "Price" },
] as const;
type View = (typeof VIEWS)[number]["value"];

export interface PairStock {
  code: string;
  short: readonly ChartPoint[];
  price: readonly ChartPoint[];
}

/** Two stocks' charts on one time axis, by the calls the stock page's own chart makes. */
export function PairChart({ codes: [a, b] }: { codes: [string, string] }) {
  const [period, setPeriod] = useState<Period>("1y");
  const [view, setView] = useState<View>("both");
  const first = useStockChartData(a, period);
  const second = useStockChartData(b, period);
  return (
    <ChartCard
      id="pair-chart"
      title="Short interest and price"
      sub={`${a} and ${b}, ${CHART_PERIOD_PHRASE[period]}.`}
      tools={
        <div className="sh-mk-filter">
          <RangePicker label="Show" options={VIEWS} value={view} onChange={setView} />
          <RangePicker label="Period" options={PERIODS} value={period} onChange={setPeriod} />
        </div>
      }
      foot="Source: ASIC short position reports and ASX closing prices. Between two reports the line holds the last one."
    >
      <PairPanes
        a={{ code: a, short: first.short, price: first.price }}
        b={{ code: b, short: second.short, price: second.price }}
        view={view}
        loading={first.anyLoading || second.anyLoading}
      />
    </ChartCard>
  );
}

const percent = (value: number, decimals: number) => `${value.toFixed(decimals)}%`;
const index = (value: number, decimals: number) => value.toFixed(Math.min(decimals, 1));
const points = (value: number, decimals: number) => `${signed(value, decimals)} pp`;

/** The panes themselves, from series already read. */
export function PairPanes({
  a,
  b,
  view,
  loading,
}: {
  a: PairStock;
  b: PairStock;
  view: View;
  loading: boolean;
}) {
  const short = useMemo(() => pairSeries(a.short, b.short), [a.short, b.short]);
  const price = useMemo(
    () => pairSeries(a.price, b.price, { overlap: true }),
    [a.price, b.price],
  );
  const from = (labels: readonly string[]) => shortDate(labels[0] ?? "", true);
  const missing = (what: string) => (
    <p className="sh-muted">
      {what} did not load for both stocks. Choose another period, or open either stock’s own page.
    </p>
  );
  const wait = <span className="sh-pending sh-mk-panewait" aria-hidden />;

  return (
    <div className="sh-mk-panes" aria-busy={loading}>
      {view !== "price" && (
        <section aria-label="Short interest">
          <h3>Short interest, % of shares on issue</h3>
          {loading ? (
            wait
          ) : short ? (
            <LineChart
              label={`Short interest of ${a.code} and ${b.code} from ${from(short.labels)}`}
              labels={short.labels}
              series={[
                { name: a.code, values: short.a },
                { name: b.code, values: short.b },
              ]}
              format={percent}
            />
          ) : (
            missing("Short interest")
          )}
        </section>
      )}
      {view !== "short" && (
        <section aria-label="Price">
          <h3>
            Price{price && !loading ? `, where ${from(price.labels)} is 100` : ", as an index"}
          </h3>
          {loading ? (
            wait
          ) : price ? (
            <LineChart
              label={`Price of ${a.code} and ${b.code} as an index, ${from(price.labels)} is 100`}
              labels={price.labels}
              series={[
                { name: a.code, values: rebased(price.a) },
                { name: b.code, values: rebased(price.b) },
              ]}
              format={index}
              zero={false}
              marks={[{ value: 100, label: "Start" }]}
            />
          ) : (
            missing("Prices")
          )}
        </section>
      )}
      {view === "short" && !loading && short && (
        <section aria-label="Gap in short interest">
          <h3>
            Gap in short interest, {a.code} less {b.code}
          </h3>
          <LineChart
            label={`${a.code} short interest less ${b.code} from ${from(short.labels)}`}
            labels={short.labels}
            series={[{ name: `${a.code} less ${b.code}`, values: gapOf(short), slot: 8 }]}
            format={points}
          />
        </section>
      )}
    </div>
  );
}
