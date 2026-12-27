"use client";

import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { getBattlegroundsClient } from "~/app/actions/client/getBattlegroundsClient";
import { getScoreboardClient } from "~/app/actions/client/getScoreboardClient";
import {
  toBattlegroundRows,
  toScoreboardData,
  type BattlegroundRow,
  type ScoreboardData,
  type ScoreboardRow,
} from "~/app/battlegrounds/types";
import { BattlegroundView } from "~/gen/shorts/v1alpha1/market_pb";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { useKept } from "../page/use-kept";
import { fixed, shortDate } from "../format";
import { StockCell } from "../page/stock-cell";
import { ViewTabs } from "../page/view-tabs";
import { Delta, FigureStrip, TextLink } from "../primitives";

const PAGE_LIMIT = 25;
const SCOREBOARD_LIMIT = 50;

const VIEWS = [
  { value: "squeeze", label: "Squeeze radar" },
  { value: "divergence", label: "Battlegrounds" },
  { value: "scoreboard", label: "Scoreboard" },
] as const;
type View = (typeof VIEWS)[number]["value"];

const ABOUT: Record<View, string> = {
  squeeze:
    "Stocks ranked by squeeze risk: a 0 to 100 score combining days to cover, short interest, recent price momentum, and short-position crowding.",
  divergence:
    "Live bull against bear conflicts: stocks where the price is rising while short sellers keep building positions. Ranked by divergence intensity (0 to 100).",
  scoreboard:
    "The short-seller scoreboard: every campaign where short interest peaked above 5% in the last 3 years, and what the price did 3 and 6 months later.",
};

/** The three views of /battlegrounds. The first comes with the page; the others load when chosen. */
export function Battlegrounds({
  initialRows,
  initialTotal,
}: {
  /** Undefined when the server's read failed: the browser asks again. */
  initialRows?: BattlegroundRow[];
  initialTotal?: number;
}) {
  const [view, setView] = useKept<View>("battle view", "squeeze");
  const { data, isLoading, isError } = useQuery({
    queryKey: ["battlegrounds", view, PAGE_LIMIT],
    queryFn: async () => {
      const response = await getBattlegroundsClient(
        view === "divergence" ? BattlegroundView.DIVERGENCE : BattlegroundView.SQUEEZE,
        PAGE_LIMIT,
        0,
      );
      return { rows: toBattlegroundRows(response.stocks), totalCount: response.totalCount };
    },
    ...(view === "squeeze" && initialRows
      ? { initialData: { rows: initialRows, totalCount: initialTotal ?? initialRows.length } }
      : {}),
    staleTime: 5 * 60 * 1000,
    enabled: view !== "scoreboard",
  });
  const rows = data?.rows ?? [];
  // What comes after the panel stays where it is while the next view loads.
  const panel = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState(0);
  const choose = (next: View) => {
    setHeld(panel.current?.offsetHeight ?? 0);
    setView(next);
  };

  return (
    <section className="sh-section" aria-label="Battlegrounds">
      <ViewTabs id="battle" label="Views" options={VIEWS} value={view} onChange={choose} />
      <div
        ref={panel}
        id="battle-panel"
        role="tabpanel"
        aria-labelledby={`battle-${view}`}
        className="sh-section sh-holds"
        style={{ "--sh-held": `${held}px` } as CSSProperties}
      >
        <p className="sh-section-sub">{ABOUT[view]}</p>
        {view === "scoreboard" ? (
          <Scoreboard />
        ) : isError ? (
          <Note alert>These stocks did not load. Please try again shortly.</Note>
        ) : isLoading && rows.length === 0 ? (
          <Waiting />
        ) : rows.length === 0 ? (
          <Note>
            {view === "squeeze"
              ? "No stocks currently match the squeeze criteria."
              : "No divergences right now: no stocks with a rising price and building short positions."}
          </Note>
        ) : (
          <Rows rows={rows} view={view} />
        )}
        {view !== "scoreboard" && data && data.totalCount > rows.length && (
          <p className="sh-section-sub">
            Showing the first {rows.length} of {data.totalCount} matching stocks.
          </p>
        )}
      </div>
    </section>
  );
}

const Note = ({ alert, children }: { alert?: boolean; children: ReactNode }) => (
  <p className="sh-dnote" role={alert ? "alert" : undefined}>
    {children}
  </p>
);
const Waiting = () => (
  <div className="sh-t2-wait" role="status" aria-busy="true">
    <span className="sh-visually-hidden">Loading</span>
  </div>
);

function Rows({ rows, view }: { rows: readonly BattlegroundRow[]; view: "squeeze" | "divergence" }) {
  return (
    <div className="sh-table-wrap">
      <table className="sh-table">
        <caption>
          Change in short interest is over 4 weeks, in price over one month. A dash means there is no
          figure.
        </caption>
        <thead>
          <tr>
            <th scope="col">Stock</th>
            <th scope="col" className="is-num">
              {view === "squeeze" ? "Squeeze score" : "Divergence"}
            </th>
            <th scope="col" className="is-num">
              Short
            </th>
            <th scope="col" className="is-num">
              Change
            </th>
            <th scope="col" className="is-num is-wide">
              Price
            </th>
            <th scope="col" className="is-num is-wide">
              Price, 1 month
            </th>
            <th scope="col" className="is-num is-wide">
              Days to cover
            </th>
            <th scope="col" className="is-wide">
              Industry
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.stockCode}>
              <th scope="row">
                <StockCell code={row.stockCode} name={row.companyName} />
              </th>
              <td className="is-num">
                <Score value={view === "squeeze" ? row.squeezeScore : row.divergenceScore} />
              </td>
              <td className="is-num">{fixed(row.shortPct, 1)}%</td>
              <td className="is-num">
                <Delta value={row.shortPctChange4w} decimals={1} />
              </td>
              <td className="is-num is-wide">
                {row.latestPrice > 0 ? `$${row.latestPrice.toFixed(2)}` : "–"}
              </td>
              <td className="is-num is-wide">
                <Delta value={row.priceChange1m} unit="%" decimals={1} of="price" />
              </td>
              <td className="is-num is-wide">
                {row.daysToCover > 0 ? fixed(row.daysToCover, 1) : "–"}
              </td>
              <td className="is-wide">{industryLabel(row.industry) || "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Out of 100: from 70 it is marked high, from 40 raised. The words carry it as well as the colour. */
function Score({ value }: { value: number }) {
  const level = value >= 70 ? "high" : value >= 40 ? "raised" : "low";
  return (
    <span className={`sh-t2-score is-${level}`} title={`${level === "low" ? "Low" : level === "high" ? "High" : "Raised"}, out of 100`}>
      {value.toFixed(1)}
    </span>
  );
}

function Scoreboard() {
  const { data, isLoading, isError } = useQuery<ScoreboardData>({
    queryKey: ["scoreboard", SCOREBOARD_LIMIT],
    queryFn: async () => toScoreboardData(await getScoreboardClient(SCOREBOARD_LIMIT, 0)),
    staleTime: 5 * 60 * 1000,
  });
  if (isError) return <Note alert>The short-seller scoreboard did not load. Please try again shortly.</Note>;
  if (isLoading || !data) return <Waiting />;
  if (data.rows.length === 0) {
    return (
      <Note>
        No short campaigns recorded yet. Campaigns appear once a stock’s short interest has peaked above
        5%.
      </Note>
    );
  }
  return (
    <>
      <FigureStrip
        label="The scoreboard in figures"
        items={[
          {
            label: "Short campaigns",
            value: String(data.campaignsTotal),
            sub: "Peak short interest of 5% or more in the last 3 years",
          },
          {
            label: "Price lower after 3 months",
            value: data.shortsWinRate3m.toFixed(0),
            unit: "%",
            sub: "Of campaigns, from the close at the peak",
          },
          {
            label: "Price lower after 6 months",
            value: data.shortsWinRate6m.toFixed(0),
            unit: "%",
            sub: "Of campaigns, from the close at the peak",
          },
        ]}
      />
      <div className="sh-table-wrap">
        <table className="sh-table">
          <caption>
            Every priced row, ETFs and bonds included, on closes not adjusted for dividends. For an
            index-relative study of company shares, see{" "}
            <TextLink href="/blog/what-happens-after-asx-short-interest-peaks">
              what happens after short interest peaks
            </TextLink>
            .
          </caption>
          <thead>
            <tr>
              <th scope="col">Stock</th>
              <th scope="col" className="is-num is-wide">
                Peak date
              </th>
              <th scope="col" className="is-num">
                Peak short
              </th>
              <th scope="col" className="is-num">
                3 months on
              </th>
              <th scope="col" className="is-num">
                6 months on
              </th>
              <th scope="col" className="is-wide">
                Outcome
              </th>
              <th scope="col" className="is-wide">
                Industry
              </th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row) => (
              <tr key={row.stockCode}>
                <th scope="row">
                  <StockCell code={row.stockCode} name={row.companyName} />
                </th>
                <td className="is-num is-wide">{shortDate(row.peakDate, true)}</td>
                <td className="is-num">{fixed(row.peakShortPct, 1)}%</td>
                <td className="is-num">
                  <Return value={row.return3m} />
                </td>
                <td className="is-num">
                  <Return value={row.return6m} />
                </td>
                <td className="is-wide">{outcome(row)}</td>
                <td className="is-wide">{industryLabel(row.industry) || "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.totalCount > data.rows.length && (
        <p className="sh-section-sub">
          Showing the first {data.rows.length} of {data.totalCount} campaigns by peak short interest.
        </p>
      )}
    </>
  );
}

const Return = ({ value }: { value: number | null }) =>
  value === null ? <>–</> : <Delta value={value} unit="%" decimals={1} of="price" />;

/**
 * What the price did, never who was right: `shortsWon` is only "the close is below the close at
 * the peak", so one that did not move is false too, and is neither lower nor higher.
 */
function outcome(row: ScoreboardRow): string {
  const lower = row.shortsWon6m ?? row.shortsWon3m;
  if (lower === null) return "–";
  if (lower) return "Price lower";
  return (row.return6m ?? row.return3m) === 0 ? "Price unchanged" : "Price higher";
}
