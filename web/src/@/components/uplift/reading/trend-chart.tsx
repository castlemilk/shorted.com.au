"use client";

import { LineChart } from "../page/line-chart";

/** One stock's short interest, a point for each week, the last one now. */
export function TrendChart({ code, weeks }: { code: string; weeks: readonly number[] }) {
  const last = weeks.length - 1;
  return (
    <LineChart
      label={`${code} short interest over ${weeks.length} weeks`}
      labels={weeks.map((_, index) =>
        index === last ? "Now" : `${last - index} ${last - index === 1 ? "week" : "weeks"} ago`,
      )}
      series={[{ name: "Short interest", values: weeks }]}
      format={(value, decimals) => `${value.toFixed(decimals)}%`}
      zero={false}
    />
  );
}
