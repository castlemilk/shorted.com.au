"use client";

import { LineChart } from "../page/line-chart";

/** Up to five years of monthly counts, as the current chart (explorer/trend-area.tsx), and what it leaves out. */
export function EntriesOverTime({
  points,
  undatedCount,
}: {
  points: readonly { month: string; count: number }[];
  undatedCount: number;
}) {
  const shown = points.slice(-60);
  return (
    <>
      {shown.length > 0 ? (
        <LineChart
          label="Monthly count of entries currently declared"
          labels={shown.map(({ month }) => month)}
          series={[{ name: "Entries", values: shown.map(({ count }) => count), slot: 2, area: true }]}
          format={(value) => String(Math.round(value))}
        />
      ) : (
        <p className="sh-people-note">No dated entries.</p>
      )}
      {undatedCount > 0 && (
        <p className="sh-people-note">
          {undatedCount === 1
            ? "1 entry without a stated date is not plotted."
            : `${undatedCount} entries without a stated date are not plotted.`}
        </p>
      )}
    </>
  );
}
