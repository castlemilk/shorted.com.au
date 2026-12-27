"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import {
  ArrowUpRight,
  Bell,
  CalendarDays,
  Download,
  Pin,
  Radio,
} from "lucide-react";

import { siteConfig } from "~/@/config/site";
import { Icons } from "~/@/components/ui/icons";
import { AccountOffer } from "~/@/components/uplift/offers";
import { stockTabHref } from "~/@/lib/stocks/stock-tabs";
import type { ChartAnchor } from "~/@/components/charts/chart-anchor";
import type { ChartShareAnnotation } from "~/@/lib/embed/chart-annotation";
import type {
  ChartPeriod,
  ChartViewId,
} from "~/@/components/charts/chart-views";

const chartFallback = (
  <div className="h-full w-full p-2">
    <div className="h-full w-full animate-pulse rounded bg-muted" />
  </div>
);

// Client-only: the chart's data hooks reach @connectrpc, which cannot SSR.
const StockChartEmbed = dynamic(
  () =>
    import("~/@/components/charts/StockChartEmbed").then(
      (m) => m.StockChartEmbed,
    ),
  { ssr: false, loading: () => chartFallback },
);

export interface ChartShareViewProps {
  code: string;
  view: ChartViewId;
  period: ChartPeriod;
  /** The chart as posted on this day (`?asof=`), or null for the live chart. */
  anchor?: ChartAnchor | null;
  /** Optional sanitized public note, highlighted date, and active indicators. */
  annotation?: ChartShareAnnotation | null;
  company: string | null;
  pinnedDayLabel?: string | null;
  shortsCutoffLabel?: string | null;
  markDayLabel?: string | null;
  liveChartHref?: string | null;
  packetLinks?: {
    csv: string;
    json: string;
    markdown: string;
  };
  /** Open turned sideways on a portrait phone (`?landscape=1`). */
  startLandscape?: boolean;
}

/**
 * The share page's body: a slim bar (brand, and the stock page the chart came
 * from) over the chart, which takes the rest of the screen. The page drops the
 * site header and footer (conditional-header.tsx) so the chart gets the room,
 * and on a portrait phone the chart offers a landscape mode.
 */
export function ChartShareView({
  code,
  view,
  period,
  anchor = null,
  annotation = null,
  company,
  pinnedDayLabel = null,
  shortsCutoffLabel = null,
  markDayLabel = null,
  liveChartHref = null,
  packetLinks,
  startLandscape = false,
}: ChartShareViewProps) {
  // The short-only view came from the Short interest tab; the others from
  // the Overview, whose chart is the combined one.
  const stockHref = stockTabHref(
    code,
    view === "short" ? "short-interest" : "overview",
  );
  const csvPacketHref =
    packetLinks?.csv ??
    `/api/research/packet?code=${encodeURIComponent(code)}&format=csv&download=1`;
  const jsonPacketHref =
    packetLinks?.json ??
    `/api/research/packet?code=${encodeURIComponent(code)}&format=json&download=1`;
  const mdPacketHref =
    packetLinks?.markdown ??
    `/api/research/packet?code=${encodeURIComponent(code)}&format=markdown&download=1`;
  const resolvedPinnedDay = pinnedDayLabel ?? anchor?.day ?? null;
  const resolvedShortsCutoff = shortsCutoffLabel ?? anchor?.shorts ?? null;
  const resolvedMarkDay = markDayLabel ?? annotation?.mark ?? null;

  return (
    <div className="flex h-[100dvh] flex-col">
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <Link
            href="/"
            prefetch={false}
            className="inline-flex min-h-10 shrink-0 items-center gap-2 text-sm font-semibold"
          >
            <Icons.logo className="h-6 w-6" />
            {siteConfig.name}
          </Link>
          {anchor && resolvedPinnedDay ? (
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
              <Pin aria-hidden className="h-3 w-3" />
              Pinned as of {resolvedPinnedDay}
            </span>
          ) : (
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
              <Radio aria-hidden className="h-3 w-3" />
              Live view
            </span>
          )}
        </div>
        <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
          <div className="hidden lg:inline-flex items-center rounded-md border border-border bg-card text-xs">
            <a
              href={csvPacketHref}
              className="inline-flex h-8 items-center gap-1.5 px-2.5 font-medium text-foreground hover:bg-muted transition-colors rounded-l-md"
              title="Download spreadsheet-safe CSV with ASIC/ASX provenance header"
            >
              <Download aria-hidden className="h-3.5 w-3.5 text-muted-foreground" />
              Packet CSV
            </a>
            <a
              href={jsonPacketHref}
              className="inline-flex h-8 items-center border-l border-border px-2 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              title="Download reproducible JSON manifest with SHA-256 packet ID"
            >
              JSON
            </a>
            <a
              href={mdPacketHref}
              className="inline-flex h-8 items-center border-l border-border px-2 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors rounded-r-md"
              title="Download Markdown research brief with citation"
            >
              MD
            </a>
          </div>
          <Link
            href={`/alerts?stock=${encodeURIComponent(code)}&utm_source=chart_share&utm_medium=share`}
            prefetch={false}
            className="hidden sm:inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-xs font-medium text-foreground hover:bg-muted transition-colors"
          >
            <Bell aria-hidden className="h-3.5 w-3.5 text-primary" />
            Alert on {code}
          </Link>
          <AccountOffer>
            <Link
              href={`/signup?callbackUrl=${encodeURIComponent(stockHref)}&utm_source=chart_share&utm_medium=share`}
              prefetch={false}
              className="hidden md:inline-flex h-8 items-center rounded-md bg-primary px-2.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              Sign up free
            </Link>
          </AccountOffer>
          <Link
            href={stockHref}
            prefetch={false}
            className="inline-flex min-h-10 min-w-0 items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            <span className="truncate">
              {company ? `${company} (${code})` : code}
            </span>
            <ArrowUpRight aria-hidden className="h-4 w-4 shrink-0" />
          </Link>
        </div>
      </header>
      {(Boolean(anchor) ||
        Boolean(annotation?.note) ||
        Boolean(annotation?.mark)) && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/30 px-3 py-2 text-xs sm:px-4"
          data-testid="chart-share-context-bar"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {annotation?.note && (
              <p className="text-foreground">
                <span className="mr-1.5 font-semibold uppercase tracking-wide text-[10px] text-muted-foreground">
                  Shared note
                </span>
                {annotation.note}
              </p>
            )}
            {resolvedMarkDay && (
              <span className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 font-mono text-[11px] text-foreground">
                <CalendarDays aria-hidden className="h-3 w-3 text-primary" />
                Marked: {resolvedMarkDay}
              </span>
            )}
            {!annotation?.note &&
              !resolvedMarkDay &&
              resolvedPinnedDay &&
              resolvedShortsCutoff && (
                <span className="text-muted-foreground">
                  Fixed snapshot as posted on {resolvedPinnedDay} (ASIC shorts
                  through {resolvedShortsCutoff}).
                </span>
              )}
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <a
              href={csvPacketHref}
              className="lg:hidden inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              <Download aria-hidden className="h-3 w-3" />
              Research Packet
            </a>
            {liveChartHref && (
              <Link
                href={liveChartHref}
                prefetch={false}
                className="font-medium text-primary hover:underline"
              >
                Switch to live chart
              </Link>
            )}
          </div>
        </div>
      )}
      <main className="min-h-0 flex-1">
        <StockChartEmbed
          stockCode={code}
          defaultView={view}
          defaultPeriod={period}
          anchor={anchor}
          allowLandscape
          startLandscape={startLandscape}
          // A visitor with a session gets the advanced indicators; the sign-in
          // link returns them to this page.
          indicators={{
            unlock: "session",
            ...(annotation?.indicators && annotation.indicators.length > 0
              ? { initial: annotation.indicators }
              : {}),
          }}
        />
      </main>
    </div>
  );
}
