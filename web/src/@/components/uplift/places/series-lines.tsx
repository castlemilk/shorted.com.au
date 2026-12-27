"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  comparableSeries,
  formatHousingValue,
  type HousingSeriesFormat,
  type HousingSeriesTransform,
} from "~/@/components/housing/series-data";
import {
  ECONOMY_SERIES_FORMATTERS,
  observationsFor,
  type EconomySeriesDisplayFormat,
} from "~/@/lib/economy/map-metrics";
import { getEconomicSeriesClient } from "~/app/actions/client/getEconomyClient";
import { getHousePriceSeriesClient } from "~/app/actions/client/getHousingClient";
import { TimeChart } from "./time-chart";

const HOUR = 60 * 60 * 1000;

const Waiting = ({ height, label }: { height: number; label: string }) => (
  <div
    className="sh-pl-wait"
    style={{ height }}
    role="status"
    aria-busy
    aria-label={`Loading ${label}`}
  />
);

/** The reads answer nothing at all when they fail, and an empty series when there is none. */
const Nothing = ({ height, failed }: { height: number; failed: boolean }) => (
  <p className="sh-pl-none" style={{ minHeight: height }} role="status">
    {failed ? "This chart did not load. Reload the page to try again." : "No data available"}
  </p>
);

export interface SeriesDefinition {
  measure: string;
  label: string;
}

/** One to three house price or household series for a region, read in the browser. */
export function HousingLines({
  regionCode,
  dwellingType = "",
  series,
  label,
  format,
  transform = "level",
  align = "union",
  zero,
  height = 280,
}: {
  regionCode: string;
  dwellingType?: string;
  series: readonly SeriesDefinition[];
  label: string;
  format: HousingSeriesFormat;
  transform?: HousingSeriesTransform;
  align?: "union" | "intersection";
  zero?: boolean;
  height?: number;
}) {
  const { data, isLoading } = useQuery({
    queryKey: ["housing-lines", regionCode, dwellingType, series.map(({ measure }) => measure)],
    queryFn: () =>
      Promise.all(
        series.map(({ measure }) => getHousePriceSeriesClient(regionCode, measure, dwellingType)),
      ),
    staleTime: HOUR,
  });
  const lines = useMemo(
    () =>
      comparableSeries(data ?? [], series, transform, align).map((line) => ({
        name: line.label,
        points: line.points.map(({ date, value }) => ({ t: date.getTime(), value })),
      })),
    [data, series, transform, align],
  );
  if (isLoading) return <Waiting height={height} label={label} />;
  if (lines.length === 0) return <Nothing height={height} failed={!data || data.includes(undefined)} />;
  return (
    <TimeChart
      label={label}
      lines={lines}
      format={(value) => formatHousingValue(value, format)}
      zero={zero}
      height={height}
    />
  );
}

/** One or two economic series in the same unit, read in the browser. */
export function EconomyLines({
  series,
  label,
  format,
  zero,
  height = 280,
}: {
  series: readonly { key: string; label: string }[];
  label: string;
  format: EconomySeriesDisplayFormat;
  zero?: boolean;
  height?: number;
}) {
  const keys = series.map(({ key }) => key);
  const { data, isLoading } = useQuery({
    queryKey: ["economy-lines", ...keys],
    queryFn: () => getEconomicSeriesClient(keys),
    staleTime: HOUR,
  });
  const lines = useMemo(
    () =>
      series.flatMap(({ key, label: name }) => {
        const points = observationsFor(data, key).map(({ date, value }) => ({
          t: date.getTime(),
          value,
        }));
        return points.length > 1 ? [{ name, points }] : [];
      }),
    [data, series],
  );
  if (isLoading) return <Waiting height={height} label={label} />;
  if (lines.length === 0) return <Nothing height={height} failed={!data} />;
  return (
    <TimeChart
      label={label}
      lines={lines}
      format={ECONOMY_SERIES_FORMATTERS[format]}
      zero={zero}
      height={height}
    />
  );
}
