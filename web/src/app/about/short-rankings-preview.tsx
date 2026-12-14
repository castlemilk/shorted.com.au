import Link from "next/link";
import type { TopPageData } from "../actions/top/getTopPageData";

const positionDate = new Intl.DateTimeFormat("en-AU", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Australia/Sydney",
});

function pointTime(timestamp?: string): number {
  const time = timestamp ? Date.parse(timestamp) : NaN;
  return Number.isFinite(time) && time > 0 ? time : 0;
}

export function selectRankingsPreview(
  timeSeries: TopPageData["timeSeries"],
) {
  let latest = 0;
  for (const series of timeSeries) {
    for (const point of series.points ?? []) {
      latest = Math.max(latest, pointTime(point.timestamp));
    }
  }
  if (!latest || timeSeries.length < 3) return null;

  const asOf = positionDate.format(latest);
  const rows = [];
  const codes = new Set<string>();
  // Reuse /top's eligible, already-ranked equities. Do not silently substitute
  // a different cohort when any of the leading three lacks matching data.
  for (const series of timeSeries.slice(0, 3)) {
    const code = series.productCode;
    const value = series.latestShortPosition;
    if (
      !code || codes.has(code) || !Number.isFinite(value) || value <= 0
    ) return null;

    let latestPoint = 0;
    let latestValue: number | undefined;
    for (const point of series.points ?? []) {
      const time = pointTime(point.timestamp);
      if (time > latestPoint) {
        latestPoint = time;
        latestValue = point.shortPosition;
      }
    }
    if (
      !latestPoint ||
      positionDate.format(latestPoint) !== asOf ||
      !Number.isFinite(latestValue) ||
      latestValue?.toFixed(2) !== value.toFixed(2)
    ) return null;

    codes.add(code);
    rows.push({ code, name: series.name || code, value });
  }
  return { asOf, rows };
}

export function ShortRankingsPreview({
  snapshot,
}: {
  snapshot: ReturnType<typeof selectRankingsPreview>;
}) {
  return (
    <section
      aria-labelledby="about-short-rankings"
      className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6"
    >
      <h2 id="about-short-rankings" className="text-lg font-semibold">
        Most shorted ASX stocks
      </h2>
      {snapshot ? (
        <>
          <p className="mt-1 text-sm text-muted-foreground">
            Positions as of {snapshot.asOf} · ASIC data, T+4 trading-day delay
          </p>
          <ol className="mt-4 divide-y divide-border border-y border-border">
            {snapshot.rows.map(({ code, name, value }) => (
              <li key={code} className="flex items-center justify-between gap-4 py-3">
                <Link
                  href={`/shorts/${encodeURIComponent(code)}`}
                  className="min-w-0 hover:underline"
                >
                  <span className="font-semibold">{code}</span>{" "}
                  <span className="text-sm text-muted-foreground">{name}</span>
                </Link>
                <span className="shrink-0 font-semibold tabular-nums">
                  {value.toFixed(2)}%
                </span>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p className="mt-1 text-sm text-muted-foreground">
          Explore the latest reported short positions and their position date.
        </p>
      )}
      <Link href="/top" className="mt-4 inline-block text-sm font-semibold underline underline-offset-4">
        View full rankings
      </Link>
    </section>
  );
}
