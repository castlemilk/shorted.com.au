"use client";

import { useMemo } from "react";
import { formatHousingValue, type HousingSeriesFormat } from "~/@/components/housing/series-data";
import {
  ECONOMY_SERIES_FORMATTERS,
  type EconomySeriesDisplayFormat,
} from "~/@/lib/economy/map-metrics";
import { TimeChart } from "./time-chart";

export interface GivenLine {
  label: string;
  /** Period dates, `YYYY-MM-DD`. */
  points: readonly { period: string; value: number }[];
}

/** Formats are named, not passed as functions, so a server page can ask for one. */
export type GivenFormat =
  | { of: "housing"; as: HousingSeriesFormat }
  | { of: "economy"; as: EconomySeriesDisplayFormat };

/** Lines the page already read on the server. */
export function GivenLines({
  lines: given,
  label,
  format,
  zero,
  height,
}: {
  lines: readonly GivenLine[];
  label: string;
  format: GivenFormat;
  zero?: boolean;
  height?: number;
}) {
  const lines = useMemo(
    () =>
      given.flatMap(({ label: name, points }) => {
        const dated = points.flatMap(({ period, value }) => {
          const t = Date.parse(
            /^\d{4}-\d{2}-\d{2}$/.test(period) ? `${period}T00:00:00.000Z` : period,
          );
          return Number.isFinite(t) && Number.isFinite(value) ? [{ t, value }] : [];
        });
        return dated.length > 1 ? [{ name, points: dated }] : [];
      }),
    [given],
  );
  if (lines.length === 0) {
    return (
      <p className="sh-pl-none" style={{ minHeight: height }} role="status">
        No data available for this selection
      </p>
    );
  }
  return (
    <TimeChart
      label={label}
      lines={lines}
      format={
        format.of === "housing"
          ? (value) => formatHousingValue(value, format.as)
          : ECONOMY_SERIES_FORMATTERS[format.as]
      }
      zero={zero}
      height={height}
    />
  );
}
