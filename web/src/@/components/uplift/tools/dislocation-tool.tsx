"use client";

import { useMemo } from "react";
import {
  buildDislocationRows,
  QUADRANT_META,
  summarizeSectorDislocations,
  type DislocationInputStock,
  type DislocationQuadrant,
  type DislocationRow,
} from "~/@/lib/valuation/dislocation";
import { useKept } from "../page/use-kept";
import { cx, fixed, shortDate } from "../format";
import type { IconName } from "../icons";
import { FilterChips, PresetRow } from "../page/tool";
import { SortHeader, type Sort } from "../page/sort-header";
import { StockCell } from "../page/stock-cell";
import { Button, ButtonLink, ChartCard, Delta, Icon, Section } from "../primitives";
import { DislocationScatter } from "./dislocation-scatter";

export interface DislocationData {
  stocks: readonly DislocationInputStock[];
  asOf: string | null;
}

type Corner = Exclude<DislocationQuadrant, "neutral">;

/** The rules are `classifyDislocationQuadrant`'s, in words. */
const CORNERS: Record<Corner, { title: string; rule: string; says: string; icon: IconName }> = {
  "squeeze-ignition": {
    title: "Squeeze ignition",
    rule: "5% short or more, price up 5% or more",
    says: "Heavily shorted, and rising against the people who are short.",
    icon: "bolt",
  },
  "crowded-capitulation": {
    title: "Crowded sell-off",
    rule: "5% short or more, price down 5% or more",
    says: "Heavily shorted, and falling the way short sellers want.",
    icon: "trend-down",
  },
  "stealth-build": {
    title: "Stealth short build",
    rule: "Shorts up 0.5 points or more, price holding",
    says: "Short sellers are adding before any breakdown in the price.",
    icon: "short-interest",
  },
  "cover-rally": {
    title: "Active short covering",
    rule: "Shorts down 0.5 points or more, price up",
    says: "Buying back is part of the rise.",
    icon: "trend-up",
  },
};
const ORDER = Object.keys(CORNERS) as Corner[];
const nameOf = (row: DislocationRow) =>
  row.quadrant === "neutral" ? QUADRANT_META.neutral.label : CORNERS[row.quadrant].title;

const MOST = 35;
const SECTORS = 10;

type SortKey = "gap" | "short" | "change" | "price" | "cover";
const VALUE: Record<SortKey, (row: DislocationRow) => number> = {
  gap: (row) => row.dislocationScore,
  short: (row) => row.shortPct,
  change: (row) => row.shortPctChange4w,
  price: (row) => row.priceChange1m,
  cover: (row) => row.daysToCover,
};

export function DislocationTool({ stocks, asOf }: DislocationData) {
  const [corner, setCorner] = useKept<Corner | null>("dislocation group", null);
  const [sector, setSector] = useKept<string | null>("dislocation sector", null);
  const [sort, setSort] = useKept<Sort<SortKey>>("dislocation sort", { key: "gap", down: true });

  const all = useMemo(() => buildDislocationRows(stocks), [stocks]);
  const sectors = useMemo(() => summarizeSectorDislocations(all).slice(0, SECTORS), [all]);
  const matches = useMemo(
    () =>
      all.filter(
        (row) =>
          (corner === null || row.quadrant === corner) &&
          (sector === null || row.industryDisplay === sector),
      ),
    [all, corner, sector],
  );
  const shown = useMemo(() => new Set(matches.map((row) => row.stockCode)), [matches]);
  const rows = useMemo(() => {
    const value = VALUE[sort.key];
    // The largest first is the model's own order, which breaks ties by short interest.
    const sorted =
      sort.key === "gap"
        ? matches
        : [...matches].sort((a, b) => (sort.down ? value(b) - value(a) : value(a) - value(b)));
    return sorted.slice(0, MOST);
  }, [matches, sort]);

  if (all.length === 0) {
    return (
      <p className="sh-card">
        The figures did not load. They are refreshed every day, so please try again shortly.
      </p>
    );
  }
  const source = `ASIC short positions${asOf ? ` as of ${shortDate(asOf, true)}` : ""}, published four trading days later, and daily closing prices.`;

  return (
    <>
      <PresetRow
        label="Show one group"
        items={ORDER.map((key) => {
          const count = all.filter((row) => row.quadrant === key).length;
          return {
            key,
            title: `${CORNERS[key].title}, ${count}`,
            body: CORNERS[key].rule,
            icon: CORNERS[key].icon,
          };
        })}
        active={corner}
        onChange={setCorner}
      />

      <div className="sh-tools-sectors">
        <h2 className="sh-field-label" id="dislocation-sectors">
          By industry, with its average short interest
        </h2>
        <div className="sh-tools-chips" role="group" aria-labelledby="dislocation-sectors">
          <button
            type="button"
            className={cx("sh-tools-chip", sector === null && "is-active")}
            aria-pressed={sector === null}
            onClick={() => setSector(null)}
          >
            All <span className="sh-num">{all.length}</span>
          </button>
          {sectors.map((one) => (
            <button
              key={one.industry}
              type="button"
              className={cx("sh-tools-chip", sector === one.industry && "is-active")}
              aria-pressed={sector === one.industry}
              onClick={() => setSector(sector === one.industry ? null : one.industry)}
            >
              {one.industry} <span className="sh-num">{fixed(one.avgShortPct, 1)}%</span>
              {one.squeezeIgnitionCount > 0 && (
                <span className="sh-num sh-tools-chip-mark">
                  <Icon name="bolt" size={12} />
                  {one.squeezeIgnitionCount}
                  <span className="sh-visually-hidden"> in squeeze ignition</span>
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      <ChartCard
        id="dislocation-chart"
        title="Change in shorts against price"
        sub="Each dot is a stock. The top right is where shorts and the price both rose."
        foot={`Source: ${source}`}
      >
        <DislocationScatter
          // A new choice starts its reading again.
          key={`${corner ?? "all"}-${sector ?? "all"}`}
          rows={all}
          shown={shown}
          marked={corner !== null || sector !== null}
        />
      </ChartCard>

      <Section
        id="dislocation-list"
        title={corner ? CORNERS[corner].title : "Every stock on the chart"}
        sub={
          corner
            ? CORNERS[corner].says
            : "The largest gaps between shorts, price and days to cover are first."
        }
      >
        <FilterChips
          items={[
            ...(corner
              ? [
                  {
                    key: "corner",
                    label: "Group",
                    value: CORNERS[corner].title,
                    onRemove: () => setCorner(null),
                  },
                ]
              : []),
            ...(sector
              ? [{ key: "sector", label: "Industry", value: sector, onRemove: () => setSector(null) }]
              : []),
          ]}
          count={matches.length}
          countLabel={
            matches.length > MOST
              ? `stocks, the first ${MOST} shown`
              : matches.length === 1
                ? "stock"
                : "stocks"
          }
        />
        <div className="sh-table-wrap">
          <table className="sh-table">
            <caption>{source}</caption>
            <thead>
              <tr>
                <th scope="col">Stock</th>
                <th scope="col" className="is-wide">
                  Industry
                </th>
                <th scope="col" className="is-wide">
                  Group
                </th>
                <SortHeader name="short" label="Short" num sort={sort} onSort={setSort} />
                <SortHeader name="change" label="4-week change" num sort={sort} onSort={setSort} />
                <SortHeader name="price" label="Price, 1 month" num sort={sort} onSort={setSort} />
                <SortHeader name="cover" label="Days to cover" num sort={sort} onSort={setSort} />
                <th scope="col">Look further</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.stockCode}>
                  <th scope="row">
                    <StockCell code={row.stockCode} name={row.companyName} />
                  </th>
                  <td className="is-wide">{row.industryDisplay}</td>
                  <td className="is-wide">{nameOf(row)}</td>
                  <td className="is-num">{fixed(row.shortPct, 2)}%</td>
                  <td className="is-num">
                    <Delta value={row.shortPctChange4w} />
                  </td>
                  <td className="is-num">
                    <Delta value={row.priceChange1m} unit="%" decimals={1} of="price" />
                  </td>
                  <td className="is-num">{row.daysToCover > 0 ? fixed(row.daysToCover, 1) : "–"}</td>
                  <td>
                    <span className="sh-tools-links">
                      <ButtonLink
                        size="sm"
                        variant="ghost"
                        icon="calculator"
                        href={`/shorts/${row.stockCode}/financials`}
                        title="Reverse DCF and figures"
                        aria-label={`Reverse DCF and financial figures for ${row.stockCode}`}
                      />
                      <ButtonLink
                        size="sm"
                        variant="ghost"
                        icon="squeeze"
                        href={`/calculators?tab=squeeze&code=${encodeURIComponent(row.stockCode)}`}
                        title="Short squeeze calculator"
                        aria-label={`Short squeeze calculator for ${row.stockCode}`}
                      />
                      <ButtonLink
                        size="sm"
                        variant="ghost"
                        icon="alert"
                        href={`/alerts?stock=${encodeURIComponent(row.stockCode)}&threshold=${row.shortPct.toFixed(1)}`}
                        title="Set an alert"
                        aria-label={`Set a short interest alert for ${row.stockCode}`}
                      />
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && (
            <div className="sh-table-none">
              <p>No stock is in both this group and this industry.</p>
              <Button
                size="sm"
                onClick={() => {
                  setCorner(null);
                  setSector(null);
                }}
              >
                Show them all
              </Button>
            </div>
          )}
        </div>
      </Section>
    </>
  );
}
