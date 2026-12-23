/**
 * The uplift home's sections, each drawn from one part of the home model
 * (`getHomeModel`). Server components: the only client code is the kit's own
 * islands (the ranked list and the treemap card). A part the model could not
 * read says so in words; no figure is ever made up to fill its place.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, FileText, Gauge, House, Target, type LucideIcon } from "lucide-react";

import { PriceShortPanel } from "~/@/components/charts/price-short-panel";
import { MarketMoveCard } from "~/@/components/market-moves/market-move-card";
import { ShortList } from "~/@/components/shorts/short-list";
import { ShortTable } from "~/@/components/shorts/short-table";
import { ShortTreemapCard } from "~/@/components/shorts/short-treemap-card";
import { Button } from "~/@/components/ui/button";
import { CalloutBand } from "~/@/components/ui/callout-band";
import { ChartCard } from "~/@/components/ui/chart-card";
import { Disclosure } from "~/@/components/ui/disclosure";
import { FigureStrip, type FigureItem } from "~/@/components/ui/figure-strip";
import { IconTile } from "~/@/components/ui/icon-tile";
import { Kicker } from "~/@/components/ui/kicker";
import { RowList, type RowListItem } from "~/@/components/ui/row-list";
import { SearchField } from "~/@/components/ui/search-field";
import { StockLogo } from "~/@/components/ui/stock-logo";
import {
  formatCount,
  formatDay,
  formatDayYear,
  formatSigned,
  roundTo,
} from "~/@/lib/format-figures";
import { leadMoverSentence, leadSinceSentence, reportCountsSentence } from "~/@/lib/home/copy";
import type { HomeModel, HomeModelStatus } from "~/@/lib/home/model";
import type { MarketMoveView } from "~/@/lib/market-moves/view";
import { stockTabHref } from "~/@/lib/stocks/stock-tabs";
import { cn } from "~/@/lib/utils";

/* The design's type, written out here so the page does not lean on a shared helper. */
const h2Class = "m-0 font-display text-h2 text-balance";
const h3Class = "m-0 font-display text-h3 text-balance";
const mutedP = "m-0 text-muted-foreground text-pretty";
const textLink =
  "rounded-sm text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const cardClass = "min-w-0 rounded-xl border bg-card text-card-foreground shadow-highlight";

/** A section head: the heading, an optional line under it, an optional action on the right. */
function SectionHead({
  title,
  id,
  intro,
  action,
}: {
  title: string;
  id?: string;
  intro?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 id={id} className={h2Class}>
          {title}
        </h2>
        {intro ? <p className={cn(mutedP, "mt-1")}>{intro}</p> : null}
      </div>
      {action}
    </div>
  );
}

/** A quiet link with an arrow, for "All reports" and the like. */
function ArrowLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Button asChild variant="ghost" size="sm">
      <Link href={href} prefetch={false}>
        <ArrowRight aria-hidden="true" />
        {children}
      </Link>
    </Button>
  );
}

/** Words in place of a part the model could not read. */
function Unavailable({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p className={cn(cardClass, "m-0 px-5 py-6 text-sm text-muted-foreground", className)}>{children}</p>
  );
}

/* ------------------------------------------------------------------ hero */

/** "16.95" for 16.9512: the figure as the strip shows it, two places. */
function twoPlaces(value: number): string {
  return roundTo(value, 2).toFixed(2);
}

function keyFigures(model: HomeModel): FigureItem[] {
  const { mostShorted, tenPlusCount, positionsReported, largestRise1m } = model.figures;
  return [
    {
      label: "Most shorted",
      value: mostShorted ? twoPlaces(mostShorted.si) : null,
      unit: mostShorted ? "%" : undefined,
      lead: mostShorted ? <StockLogo code={mostShorted.code} src={mostShorted.logoSrc} size={22} /> : undefined,
      sub: mostShorted ? mostShorted.name : "Not available for this report",
      href: mostShorted ? stockTabHref(mostShorted.code, "overview") : undefined,
    },
    {
      // The count is taken on the figure as displayed, so its label says "or more".
      label: tenPlusCount ? `Stocks ${tenPlusCount.label}` : "Stocks 10% or more short",
      value: tenPlusCount ? formatCount(tenPlusCount.count) : null,
      sub: tenPlusCount
        ? `Of the ${formatCount(tenPlusCount.of)} most shorted${
            tenPlusCount.excluded > 0
              ? `; ${formatCount(tenPlusCount.excluded)} with an older figure left out`
              : ""
          }`
        : "Not available for this report",
      href: "/top",
    },
    {
      label: "Positions reported",
      value: positionsReported ? formatCount(positionsReported.count) : null,
      sub: positionsReported ? "ETFs included" : "Not available for this report",
      href: positionsReported ? `/market/${positionsReported.date}` : undefined,
    },
    {
      label: "Largest 1 month rise",
      value:
        largestRise1m?.row.change !== null && largestRise1m?.row.change !== undefined
          ? formatSigned(largestRise1m.row.change)
          : null,
      unit: largestRise1m ? " pp" : undefined,
      lead: largestRise1m ? (
        <StockLogo code={largestRise1m.row.code} src={largestRise1m.row.logoSrc} size={22} />
      ) : undefined,
      sub: largestRise1m
        ? `${largestRise1m.row.name}, ${formatDay(largestRise1m.from)} to ${formatDay(largestRise1m.to)}`
        : "No one-month comparison for this report",
      href: largestRise1m ? stockTabHref(largestRise1m.row.code, "overview") : undefined,
    },
  ];
}

/** The as-at line under the search field. No publication date: nothing computes one. */
function AsAtStamp({ asAt, status }: { asAt: string | null; status: HomeModelStatus }) {
  return (
    <p className="m-0 font-mono text-xs leading-[18px] text-muted-foreground">
      {asAt ? (
        <>
          ASIC short position data as at <time dateTime={asAt}>{formatDayYear(asAt)}</time> (T+4
          reporting delay)
          {status.fromLastGood ? ", the last report we could read" : ""}.{" "}
        </>
      ) : (
        <>The newest ASIC report could not be read just now. </>
      )}
      <Link href="/methodology" prefetch={false} className={textLink}>
        How the data works
      </Link>
    </p>
  );
}

export function HomeHero({ model, status }: { model: HomeModel; status: HomeModelStatus }) {
  const ranking = model.ranking;
  return (
    <section aria-label="Most shorted ASX stocks" className="flex flex-wrap items-start gap-8">
      <div className="flex min-w-0 flex-[5_1_420px] flex-col gap-5 pt-2">
        {/* The kicker sits inside the h1: "Shorting the ASX" is the phrase the
            heading has ranked on (SEO_ROADMAP.md), drawn as the design's kicker. */}
        <h1 className="m-0 max-w-[520px] font-display text-[2.75rem] font-semibold leading-[3rem] tracking-[-0.03em] text-balance">
          <Kicker as="span" className="mb-5 block">
            Shorting the ASX
          </Kicker>
          <span className="sr-only">: </span>
          Australia&rsquo;s most shorted stocks, from official ASIC data
        </h1>
        <p className="m-0 max-w-[500px] text-[17px] leading-[26px] text-muted-foreground text-pretty">
          Track short selling on the ASX with official ASIC data, updated every trading day on a four
          day (T+4) delay. Follow the most shorted ASX stocks, short interest trends and industry
          heatmaps.
        </p>
        <SearchField size="lg" placeholder="Search a ticker or company, for example WTC" />
        <AsAtStamp asAt={model.asAt} status={status} />
        <FigureStrip
          items={keyFigures(model)}
          label={model.asAt ? `Key figures, ${formatDayYear(model.asAt)} report` : "Key figures"}
        />
      </div>
      <div className="min-w-0 flex-[7_1_600px]">
        {ranking && ranking.rows.length > 0 ? (
          <ShortList
            title="Most shorted ASX stocks"
            rows={ranking.rows}
            dates={ranking.dates}
            periodLabel={ranking.period.label}
            total={ranking.total}
            initial={20}
            height={720}
            allHref="/top"
            allLabel="View the top 100 most shorted ASX stocks"
            asAt={ranking.to}
          />
        ) : (
          <Unavailable className="flex h-[720px] items-center justify-center text-center">
            The ranking could not be read just now. This page tries again within a minute.
          </Unavailable>
        )}
      </div>
    </section>
  );
}

/* --------------------------------------------------------------- treemap */

/**
 * The treemap periods without each row's trend series: the tiles never draw
 * it, and the card is a client island, so the series would be sent to the
 * browser twice over (once per period) for nothing.
 */
function withoutSeries(periods: NonNullable<HomeModel["treemap"]>): NonNullable<HomeModel["treemap"]> {
  return periods.map((period) => ({
    ...period,
    groups: period.groups.map((group) => ({
      ...group,
      rows: group.rows.map((row) => (row.series === null ? row : { ...row, series: null })),
    })),
  }));
}

export function HomeTreemap({ model }: { model: HomeModel }) {
  const periods = model.treemap;
  if (!periods || periods.length === 0) {
    return (
      <section aria-labelledby="home-treemap-heading" className="flex flex-col gap-4">
        <SectionHead id="home-treemap-heading" title="Where the shorts sit" />
        <Unavailable>The industry breakdown is not available for this report.</Unavailable>
      </section>
    );
  }
  const threeMonth = periods.find((p) => p.period.key === "3m") ?? periods[periods.length - 1]!;
  const industries = threeMonth.groups.filter(
    (group): group is typeof group & { href: string } => group.href !== null,
  );
  return (
    <div className="flex flex-col gap-3">
      <ShortTreemapCard
        title="Where the shorts sit"
        subtitle={`The ${formatCount(threeMonth.drawn)} most shorted stocks grouped by industry, ${formatDayYear(threeMonth.to)} report`}
        periods={withoutSeries(periods)}
        defaultPeriod="3m"
        height={520}
        headingLevel={2}
      />
      {industries.length > 0 ? (
        <nav aria-label="Industries in the ranking" className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
          <Link href="/industry" prefetch={false} className={cn(textLink, "font-medium")}>
            Browse by industry
          </Link>
          {industries.map((group) => (
            <Link
              key={group.href}
              href={group.href}
              prefetch={false}
              className="rounded-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {group.name}
            </Link>
          ))}
        </nav>
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------------- movers */

export function HomeMovers({ model }: { model: HomeModel }) {
  const movers = model.movers1m;
  const action = <ArrowLink href="/screener">Open the screener</ArrowLink>;
  if (!movers) {
    return (
      <section aria-labelledby="home-movers-heading" className="flex flex-col gap-4">
        <SectionHead id="home-movers-heading" title="Biggest moves this month" action={action} />
        <Unavailable>
          The one-month comparison is not available for this report: its reading is not on the same
          ASIC report date as the ranking.
        </Unavailable>
      </section>
    );
  }
  const table = (title: string, rows: typeof movers.rises, direction: "descending" | "ascending", none: string) => (
    <section className={cn(cardClass, "flex min-w-0 flex-[1_1_360px] flex-col gap-2 px-5 pb-2 pt-5")}>
      <h3 className={h3Class}>{title}</h3>
      {rows.length > 0 ? (
        <ShortTable
          rows={rows}
          columns={["stock", "si", "change", "trend"]}
          density="compact"
          changeLabel="1 month"
          sortBy="change"
          sortDirection={direction}
          caption={`${title}, ${formatDay(movers.from)} to ${formatDayYear(movers.to)}. Source: ASIC short position reports.`}
        />
      ) : (
        <p className="m-0 pb-4 text-sm text-muted-foreground">{none}</p>
      )}
    </section>
  );
  return (
    <section aria-labelledby="home-movers-heading" className="flex flex-col gap-4">
      <SectionHead
        id="home-movers-heading"
        title="Biggest moves this month"
        intro={
          <>
            Largest changes in short interest from {formatDay(movers.from)} to{" "}
            {formatDayYear(movers.to)}, among the 100 most shorted. Rising short interest is red,
            falling is green.
          </>
        }
        action={action}
      />
      <div className="flex flex-wrap items-start gap-6">
        {table("Short interest rose", movers.rises, "descending", "No stock in the ranking rose over the month.")}
        {table("Short interest fell", movers.falls, "ascending", "No stock in the ranking fell over the month.")}
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- report */

export function HomeReport({ model }: { model: HomeModel }) {
  const report = model.report;
  if (!report) return null;
  const lead = report.lead;
  const counts = reportCountsSentence(report);
  const since = lead ? leadSinceSentence(lead) : null;
  const shortDates = lead ? lead.dates.filter((_, i) => lead.short[i] !== null) : [];
  const latestShort = shortDates[shortDates.length - 1];
  return (
    <div className="flex flex-wrap items-start gap-6">
      <section
        aria-labelledby="home-report-heading"
        className="flex min-w-0 flex-[1_1_360px] flex-col gap-3.5"
      >
        <Kicker>{report.label}</Kicker>
        <h2 id="home-report-heading" className={cn(h2Class, "max-w-[480px]")}>
          <Link
            href={report.href}
            prefetch={false}
            className="rounded-sm text-inherit transition-colors duration-fast ease-out hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            {report.title}
          </Link>
        </h2>
        {counts !== null || lead !== null ? (
          <p className={mutedP}>
            {counts}
            {counts && lead ? " " : null}
            {lead ? leadMoverSentence(lead) : null}
          </p>
        ) : report.summary ? (
          <p className={mutedP}>{report.summary}</p>
        ) : null}
        {since ? <p className={mutedP}>{since}</p> : null}
        <div className="flex flex-wrap items-center gap-3">
          <Button asChild variant="secondary">
            <Link href={report.href} prefetch={false}>
              <FileText aria-hidden="true" />
              Read the report
            </Link>
          </Button>
          <Button asChild variant="ghost">
            <Link href="/reports/weekly" prefetch={false}>
              All weekly reports
            </Link>
          </Button>
        </div>
      </section>
      {lead ? (
        <div className="flex min-w-0 flex-[1.4_1_520px] flex-col gap-4">
          <ChartCard
            title={lead.name}
            subtitle={
              <>
                Price, volume and short interest.{" "}
                <Link href={stockTabHref(lead.code, "overview")} prefetch={false} className={textLink}>
                  Open {lead.code} for the full chart
                </Link>
                .
              </>
            }
            footnote={
              <>
                Source: ASIC short position reports, published T+4, and daily closing prices.
                {latestShort ? (
                  <>
                    {" "}
                    Latest report <time dateTime={latestShort}>{formatDayYear(latestShort)}</time>.
                  </>
                ) : null}
              </>
            }
          >
            <PriceShortPanel
              code={lead.code}
              name={lead.name}
              dates={lead.dates}
              price={lead.price}
              short={lead.short}
              volume={lead.volume}
              priceHeight={170}
              shortHeight={150}
            />
          </ChartCard>
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------- news and reports */

function newsRows(model: HomeModel): RowListItem[] {
  return (model.news ?? []).map((item) => {
    const meta = [
      item.code && item.inRanking ? (
        <Link
          key="code"
          href={stockTabHref(item.code, "news")}
          prefetch={false}
          className="rounded-sm font-mono underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {item.code}
        </Link>
      ) : item.code ? (
        <span key="code" className="font-mono">
          {item.code}
        </span>
      ) : null,
      item.date ? (
        <time key="date" dateTime={item.date}>
          {formatDay(item.date)}
        </time>
      ) : null,
      item.source ? <span key="source">{item.source}</span> : null,
    ].filter(Boolean);
    return {
      id: item.id,
      title: item.title,
      href: item.href,
      external: true,
      lead: item.code ? <StockLogo code={item.code} src={item.logoSrc} size={28} /> : undefined,
      meta:
        meta.length > 0
          ? meta.flatMap((part, i) => (i === 0 ? [part] : [<span key={`dot-${i}`}> · </span>, part]))
          : undefined,
    };
  });
}

const METHOD_ROW: RowListItem = {
  id: "method",
  title: "How shorted reads the ASIC report",
  href: "/methodology",
  meta: "Method · T+4 delay, partial days",
  lead: <IconTile icon={FileText} size="sm" tone="neutral" />,
};

export function HomeNewsAndReports({ model }: { model: HomeModel }) {
  const news = newsRows(model);
  const reports: RowListItem[] = [
    ...(model.reports ?? []).map((row) => ({
      id: row.id,
      title: row.title,
      href: row.href,
      meta: row.meta,
      lead: <IconTile icon={FileText} size="sm" tone="neutral" />,
    })),
    METHOD_ROW,
  ];
  return (
    <div className="flex flex-wrap items-start gap-6">
      <section aria-labelledby="home-news-heading" className="flex min-w-0 flex-[1.4_1_520px] flex-col gap-4">
        <SectionHead
          id="home-news-heading"
          title="In the news"
          action={<ArrowLink href="/news">Latest ASX short selling news</ArrowLink>}
        />
        {model.news === null ? (
          <Unavailable>Market news could not be read just now.</Unavailable>
        ) : news.length === 0 ? (
          <Unavailable>No market news today.</Unavailable>
        ) : (
          <RowList rows={news} label="In the news" />
        )}
      </section>
      <section aria-labelledby="home-reports-heading" className="flex min-w-0 flex-[1_1_360px] flex-col gap-4">
        <SectionHead
          id="home-reports-heading"
          title="Reports"
          action={<ArrowLink href="/reports">All reports</ArrowLink>}
        />
        {model.reports === null ? (
          <Unavailable>The reports list could not be read just now.</Unavailable>
        ) : null}
        <RowList rows={reports} label="Reports" />
      </section>
    </div>
  );
}

/* ---------------------------------------------------------- market moves */

/** The market-moves workflow's newest posts. The read is tagged market-moves:home. */
export function HomeMarketMoves({ moves }: { moves: readonly MarketMoveView[] }) {
  if (moves.length === 0) return null;
  return (
    <section aria-labelledby="home-market-moves-heading" className="flex flex-col gap-4">
      <SectionHead
        id="home-market-moves-heading"
        title="Market moves"
        action={<ArrowLink href="/market-moves">All market moves</ArrowLink>}
      />
      <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 lg:grid-cols-4">
        {moves.map((move) => (
          <li key={move.moveKey} className="min-w-0">
            <MarketMoveCard move={move} variant="compact" className="h-full" />
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ------------------------------------------------------------ what else */

interface Door {
  icon: LucideIcon;
  kicker: string;
  title: string;
  href: string;
  body: string;
  more?: { label: string; href: string };
}

const DOORS: readonly Door[] = [
  {
    icon: Target,
    kicker: "Strategies",
    title: "Crowded short breakout",
    href: "/strategies/crowded-short-breakout",
    body: "Heavily shorted ASX stocks breaking out on volume, where short sellers may have to buy back.",
    more: { label: "All strategy picks", href: "/strategies" },
  },
  {
    icon: Gauge,
    kicker: "Economy",
    title: "Rates, jobs and credit",
    href: "/economy",
    body: "The Australian economy in the series that move the ASX, from the RBA and the ABS.",
  },
  {
    icon: House,
    kicker: "Housing",
    title: "Prices by suburb",
    href: "/housing",
    body: "Median prices, price cuts and rents across every state, with the suburbs that moved most.",
  },
];

export function HomeWhatElse() {
  return (
    <section aria-labelledby="home-what-else-heading" className="flex flex-col gap-4">
      <SectionHead id="home-what-else-heading" title="What else shorted does" />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(320px,100%),1fr))] gap-4">
        {DOORS.map((door) => (
          <div key={door.href} className={cn(cardClass, "flex flex-col gap-2 p-5")}>
            <div className="mb-1.5">
              <IconTile icon={door.icon} />
            </div>
            <Kicker>{door.kicker}</Kicker>
            <h3 className={h3Class}>
              <Link
                href={door.href}
                prefetch={false}
                className="rounded-sm text-inherit transition-colors duration-fast ease-out hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
              >
                {door.title}
              </Link>
            </h3>
            <p className={cn(mutedP, "text-sm")}>{door.body}</p>
            {door.more ? (
              <p className="m-0 text-sm">
                <Link href={door.more.href} prefetch={false} className={textLink}>
                  {door.more.label}
                </Link>
              </p>
            ) : null}
          </div>
        ))}
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- alerts */

export function HomeAlertsCallout() {
  return (
    <CalloutBand kicker="shorted Premium" title="Get an alert when a short position moves">
      <p>
        Premium adds short interest alerts by email on any stock or industry, AI chat, and exports
        across the screener and the research tools.{" "}
        <Link href="/pricing" prefetch={false} className={textLink}>
          Compare plans
        </Link>
      </p>
    </CalloutBand>
  );
}

/* ------------------------------------------------------- rankings table */

/** All 100 ranked rows as a server-rendered table, closed by default: every stock link is in the HTML. */
export function HomeRankingsTable({ model }: { model: HomeModel }) {
  const ranking = model.ranking;
  if (!ranking || ranking.rows.length === 0) return null;
  return (
    <div>
      <Disclosure
        title={<h3 className="m-0 text-base font-semibold">Rankings as a table</h3>}
        meta={`${formatCount(ranking.rows.length)} stocks, ${formatDayYear(ranking.to)}`}
      >
        <ShortTable
          rows={ranking.rows}
          columns={["rank", "stock", "industry", "si", "change"]}
          density="compact"
          changeLabel="3-month change"
          caption={`The ${formatCount(ranking.rows.length)} most shorted ASX stocks by short interest, ASIC report of ${formatDayYear(ranking.to)}`}
          className="mt-1"
        />
      </Disclosure>
    </div>
  );
}

/* --------------------------------------------------------- go deeper */

const DEEPER: readonly { label: string; href: string }[] = [
  { label: "ASX short selling statistics", href: "/statistics" },
  { label: "Daily short interest scans", href: "/scans" },
  { label: "Strategy-driven stock picker", href: "/strategies" },
  { label: "Full list of ASX short positions", href: "/shorts" },
  { label: "Learn how short selling works on the ASX", href: "/learn" },
  { label: "Short selling glossary", href: "/glossary" },
  { label: "Weekly ASX short selling reports", href: "/reports/weekly" },
];

/** Plain links the page keeps in its server HTML (they were the home's internal links before the uplift). */
export function HomeGoDeeper() {
  return (
    <nav aria-label="Go deeper" className="flex flex-wrap items-baseline gap-x-4 gap-y-1.5 text-sm text-muted-foreground">
      <span className="font-medium text-foreground">Go deeper</span>
      {DEEPER.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          prefetch={false}
          className="rounded-sm underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {link.label}
        </Link>
      ))}
    </nav>
  );
}
