import Link from "next/link";
import { Suspense } from "react";
import { AsicDataFreshness } from "~/@/components/home/asic-data-freshness";
import { formatCompanyName } from "~/@/lib/company-name";
import { shortPercentFigure } from "~/@/lib/stocks/short-percent";
import { filterEligibleTopShorts } from "~/@/lib/top-shorts-filter";
import { getTopShortsSummary } from "./actions/getTopShorts";
import { validRankings, type HomeRankings, type RankingRow } from "./actions/homeRankings";

function Rows({ rows, offset = 0 }: { rows: RankingRow[]; offset?: number }) {
  return (
    <tbody>
      {rows.map(({ productCode, name, latestShortPosition }, index) => (
        <tr key={productCode} className="border-t">
          <td className="py-2 tabular-nums">{offset + index + 1}</td>
          <th scope="row" className="text-left">
            <Link
              href={`/shorts/${productCode}`}
              prefetch={false}
              className="inline-block py-2 underline underline-offset-4 focus-visible:outline-2"
            >
              {productCode}
            </Link>
          </th>
          <td className="break-words py-2 pr-2">
            {formatCompanyName(name, productCode) || productCode}
          </td>
          <td className="text-right tabular-nums">{shortPercentFigure(latestShortPosition)}</td>
        </tr>
      ))}
    </tbody>
  );
}

// The summary has no report dates. Never splice it into a different ranking
// or make the dated first ten wait for an optional, streamed request.
export async function MoreRankings({ first }: { first: RankingRow[] }) {
  const summary = await getTopShortsSummary("3m", 120).catch(() => null);
  const rows = filterEligibleTopShorts(summary?.timeSeries?.filter(Boolean)).slice(0, 100);
  if (
    rows.length <= first.length ||
    !validRankings(rows) ||
    !first.every(
      (row, i) =>
        row.productCode === rows[i]?.productCode &&
        row.latestShortPosition === rows[i]?.latestShortPosition,
    )
  )
    return null;
  return <Rows rows={rows.slice(first.length)} offset={first.length} />;
}

// A retry needs a full request even when the current page is in the router cache.
function RetryLink() {
  // eslint-disable-next-line @next/next/no-html-link-for-pages
  return <a href="/" className="underline">Try again</a>;
}

export function TopShortsFallback({ rankings }: { rankings: HomeRankings | null }) {
  if (!rankings) {
    return (
      <p className="my-2 text-sm">
        Dated rankings are temporarily unavailable.{" "}
        <RetryLink />{" "}
        or{" "}
        <Link href="/top" className="underline">
          visit the top 100
        </Link>
        .
      </p>
    );
  }
  const { rows, lastGood, positionDate } = rankings;
  return (
    <details className="my-1 text-sm">
      <summary className="w-fit cursor-pointer rounded py-2 font-medium underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2">
        View rankings as a table{lastGood ? " (last available report)" : ""}
      </summary>
      <table className="w-full table-fixed text-left">
        <caption className="pb-2 text-left text-muted-foreground">
          {lastGood && (
            <>
              Showing saved figures.{" "}
              <RetryLink />
              .{" "}
            </>
          )}
          <AsicDataFreshness date={new Date(positionDate)} />
        </caption>
        <thead>
          <tr>
            <th scope="col" className="w-11">
              Rank
            </th>
            <th scope="col" className="w-14">
              Code
            </th>
            <th scope="col">Company</th>
            <th scope="col" className="w-20 text-right sm:w-32">
              Short interest
            </th>
          </tr>
        </thead>
        <Rows rows={rows} />
        {!lastGood && rows.length === 10 && (
          <Suspense fallback={null}>
            <MoreRankings first={rows} />
          </Suspense>
        )}
      </table>
      <Link href="/top" className="inline-block py-3 underline">
        View the top 100 most shorted ASX stocks
      </Link>
    </details>
  );
}
