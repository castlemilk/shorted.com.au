import Link from "next/link";
import { getTopShortsData } from "~/app/actions/getTopShorts";
import { formatCompanyName } from "~/@/lib/company-name";
import {
  homepageShortMovers,
  weeklyComparisonNote,
  type HomepageShortMover,
  type UncomparedHomepageStock,
} from "~/@/lib/homepage-short-movers";
import { latestAsicDataDate } from "~/@/components/home/asic-data-freshness";

/**
 * Auto-generated "where shorts are building / covering" prose (SEO roadmap
 * item 4). Deterministic sentences assembled from the same cached
 * getTopShortsData("1w", 50) call TrendingThisWeek makes — React cache()
 * dedups it, so this section costs no extra RPC. The point is
 * daily-changing, indexable, entity-rich text: crawlers see fresh prose with
 * stock names and internal links every visit, which is the trick the
 * strongest competitor page uses.
 *
 * Server component, no client JS. Renders nothing if the data is unusable.
 */

const DATE_FORMAT = new Intl.DateTimeFormat("en-AU", {
  day: "numeric",
  month: "long",
  timeZone: "Australia/Sydney",
});

function StockPhrase({ stock, verbose }: { stock: HomepageShortMover; verbose: boolean }) {
  const direction = stock.change > 0 ? "up" : "down";
  const magnitude = Math.abs(stock.change).toFixed(2);
  return (
    <>
      <Link
        href={`/shorts/${stock.code}`}
        className="font-medium text-foreground underline underline-offset-4 hover:text-primary"
      >
        {stock.name}
      </Link>{" "}
      ({stock.code}
      {verbose
        ? `, ${direction} ${magnitude} percentage points to ${stock.percent.toFixed(2)}% of shares on issue`
        : `, ${direction} ${magnitude}pp to ${stock.percent.toFixed(2)}%`}
      )
    </>
  );
}

function joinPhrases(stocks: HomepageShortMover[], verbose: boolean) {
  return stocks.map((stock, i) => (
    <span key={stock.code}>
      {i > 0 && (i === stocks.length - 1 ? " and " : ", ")}
      <StockPhrase stock={stock} verbose={verbose && i === 0} />
    </span>
  ));
}

export async function ShortFlowNarrative() {
  let building: HomepageShortMover[] = [];
  let covering: HomepageShortMover[] = [];
  let uncompared: UncomparedHomepageStock[] = [];
  let asOf: Date | null = null;

  try {
    const data = await getTopShortsData("1w", 50, 0);
    asOf = latestAsicDataDate(data?.timeSeries);
    const comparisons = homepageShortMovers(data?.timeSeries);
    uncompared = comparisons.uncompared;
    const movers = comparisons.comparable
      .filter((stock) => Math.abs(stock.change) > 0.05)
      .map((stock) => ({
        ...stock,
        name: formatCompanyName(stock.name, stock.code) || stock.code,
      }))
      .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));

    building = movers.filter((m) => m.change > 0).slice(0, 3);
    covering = movers.filter((m) => m.change < 0).slice(0, 3);
  } catch {
    return null;
  }

  // Keep the existing two-sided mover narrative, or show only the comparison note.
  const hasMovers = building.length > 0 && covering.length > 0;
  if (!hasMovers && uncompared.length === 0) return null;

  const dateline = asOf ? ` to ${DATE_FORMAT.format(asOf)}` : "";

  return (
    <section className="container mx-auto px-4 py-6">
      <h2 className="text-lg font-semibold tracking-tight">
        Where Short Sellers Are Building and Covering
      </h2>
      <div className="mt-2 max-w-3xl space-y-3 text-sm text-muted-foreground">
        {uncompared.map((stock) => (
          <p key={stock.code}>
            <Link
              href={`/shorts/${stock.code}`}
              className="font-medium text-foreground underline underline-offset-4 hover:text-primary"
            >
              {formatCompanyName(stock.name, stock.code) || stock.code}
            </Link>{" "}
            ({stock.code}) last reported {stock.percent.toFixed(2)}% short interest.{" "}
            {weeklyComparisonNote(stock)}
          </p>
        ))}
        {hasMovers && (
          <>
            <p>
              Over the past week of ASIC short position data{dateline}, reported
              short interest rose most in {joinPhrases(building, true)}.
            </p>
            <p>
              Reported short interest fell most in {joinPhrases(covering, true)}.
            </p>
          </>
        )}
        <p>
          Track every position change in the{" "}
          <Link
            href="/screener"
            className="underline underline-offset-4 hover:text-foreground"
          >
            stock screener
          </Link>{" "}
          or browse the{" "}
          <Link
            href="/top"
            className="underline underline-offset-4 hover:text-foreground"
          >
            top 100 most shorted ASX stocks
          </Link>
          .
        </p>
      </div>
    </section>
  );
}
