"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";

import { safeExternalHref } from "~/@/lib/safe-external-href";
import {
  DEFAULT_DIRECTOR_EVENT_FILTERS,
  buildDirectorEventsCsv,
  filterDirectorEvents,
  marketChannelLabel,
  summarizeDirectorEvents,
  type DirectorActionType,
  type DirectorEventFilters,
  type DirectorTransactionEvent,
  type EventDateWindow,
  type MarketChannel,
} from "~/@/lib/ownership/director-holder-events";

export interface DirectorExplorerRow extends DirectorTransactionEvent {
  /** Pre-resolved server-side link to the director's profile, or null. */
  actorHref: string | null;
}

export interface DirectorTradesExplorerProps {
  stockCode: string;
  events: readonly DirectorExplorerRow[];
  showAlertCta?: boolean;
}

const formatNumber = (n: number): string =>
  new Intl.NumberFormat("en-AU").format(Math.round(n));

const formatMoney = (n: number): string =>
  new Intl.NumberFormat("en-AU", {
    style: "currency",
    currency: "AUD",
    maximumFractionDigits: 0,
  }).format(n);

const formatPrice = (n: number): string =>
  new Intl.NumberFormat("en-AU", {
    style: "currency",
    currency: "AUD",
    maximumFractionDigits: 4,
  }).format(n);

function actionBadge(action: DirectorActionType, rawType: string) {
  switch (action) {
    case "buy":
      return {
        label: "Buy",
        className:
          "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-700 uplift:border-gain/30 uplift:bg-gain/10 uplift:text-gain",
      };
    case "sell":
      return {
        label: "Sell",
        className:
          "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-900/30 dark:text-rose-300 dark:border-rose-700 uplift:border-loss/30 uplift:bg-loss/10 uplift:text-loss",
      };
    case "exercise_options":
      return {
        label: "Exercise",
        className:
          "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-700 uplift:border-chart-6/30 uplift:bg-chart-6/10 uplift:text-chart-6",
      };
    default:
      return {
        label: rawType || "Other",
        className: "bg-muted text-muted-foreground border-border",
      };
  }
}

function channelBadgeClass(channel: MarketChannel): string {
  switch (channel) {
    case "on_market":
      return "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300 uplift:border-chart-2/30 uplift:bg-chart-2/10 uplift:text-chart-2";
    case "off_market":
      return "border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300 uplift:border-chart-3/30 uplift:bg-chart-3/10 uplift:text-chart-3";
    case "options_or_grant":
      return "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 uplift:border-chart-6/30 uplift:bg-chart-6/10 uplift:text-chart-6";
    case "not_stated":
      return "border-border bg-muted/40 text-muted-foreground";
  }
}

export function DirectorTradesExplorer({
  stockCode,
  events,
  showAlertCta = true,
}: DirectorTradesExplorerProps) {
  const code = stockCode.trim().toUpperCase();
  const [filters, setFilters] = useState<DirectorEventFilters>(
    DEFAULT_DIRECTOR_EVENT_FILTERS,
  );

  const actorHrefById = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const e of events) map.set(e.id, e.actorHref);
    return map;
  }, [events]);

  const allSummary = useMemo(() => summarizeDirectorEvents(events), [events]);
  const filtered = useMemo(
    () => filterDirectorEvents(events, filters),
    [events, filters],
  );
  const summary = useMemo(() => summarizeDirectorEvents(filtered), [filtered]);

  const hasActiveFilters =
    filters.actorQuery.trim().length > 0 ||
    filters.actionType !== "all" ||
    filters.marketChannel !== "all" ||
    filters.instrumentClass !== "all" ||
    filters.dateWindow !== "all";

  const handleExportCsv = () => {
    const csv = buildDirectorEventsCsv(code, filtered);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `shorted-${code}-director-trades.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const instrumentOptions = useMemo(() => {
    const set = new Set<string>();
    for (const e of events) {
      set.add(e.securityClass ?? "Unspecified");
    }
    return Array.from(set).sort();
  }, [events]);

  return (
    <div className="space-y-4">
      <section
        aria-label="Disclosed director transactions summary"
        className="mt-4 rounded-lg border bg-card p-4 md:p-5"
      >
        <dl className="grid grid-cols-2 gap-4 text-sm md:grid-cols-4">
          <div>
            <dt className="text-muted-foreground">Disclosures shown</dt>
            <dd className="font-semibold text-base tabular-nums">
              {summary.totalEvents}
              {hasActiveFilters && (
                <span className="ml-1 text-xs font-normal text-muted-foreground">
                  of {allSummary.totalEvents}
                </span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Disclosed buys (AUD)</dt>
            <dd className="font-semibold text-base tabular-nums text-emerald-700 dark:text-emerald-400 uplift:text-gain">
              {summary.disclosedBuyAud !== null
                ? formatMoney(summary.disclosedBuyAud)
                : "Unavailable"}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Disclosed sells (AUD)</dt>
            <dd className="font-semibold text-base tabular-nums text-rose-600 dark:text-rose-400 uplift:text-loss">
              {summary.disclosedSellAud !== null
                ? formatMoney(summary.disclosedSellAud)
                : "Unavailable"}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Channel breakdown</dt>
            <dd className="mt-0.5 text-xs font-medium text-foreground tabular-nums">
              {summary.onMarketCount} on-market · {summary.offMarketOrGrantCount}{" "}
              off-market/rights
              {summary.channelNotStatedCount > 0
                ? ` · ${summary.channelNotStatedCount} unstated`
                : ""}
            </dd>
          </div>
        </dl>
        {summary.missingConsiderationCount > 0 && (
          <p className="mt-3 text-xs text-muted-foreground">
            {summary.missingConsiderationCount} of {summary.totalEvents} shown{" "}
            {summary.missingConsiderationCount === 1
              ? "disclosure omits"
              : "disclosures omit"}{" "}
            AUD consideration (common for option exercises, grants, or
            off-market transfers); totals above include only disclosed AUD
            amounts.
          </p>
        )}
      </section>

      <section
        aria-label="Filter director disclosures"
        className="flex flex-wrap items-end justify-between gap-3 rounded-lg border bg-muted/20 p-3 text-xs"
      >
        <div className="flex flex-wrap items-end gap-2.5">
          <div className="space-y-1">
            <label
              htmlFor="director-filter-actor"
              className="block font-medium text-muted-foreground"
            >
              Director
            </label>
            <input
              id="director-filter-actor"
              type="search"
              value={filters.actorQuery}
              onChange={(e) =>
                setFilters((f) => ({ ...f, actorQuery: e.target.value }))
              }
              placeholder="Filter by director name"
              className="h-8 w-44 rounded-md border bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground/70"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="director-filter-action"
              className="block font-medium text-muted-foreground"
            >
              Action
            </label>
            <select
              id="director-filter-action"
              value={filters.actionType}
              onChange={(e) =>
                setFilters((f) => ({
                  ...f,
                  actionType: e.target.value as DirectorActionType | "all",
                }))
              }
              className="h-8 rounded-md border bg-background px-2 text-xs text-foreground"
            >
              <option value="all">All actions</option>
              <option value="buy">Buy</option>
              <option value="sell">Sell</option>
              <option value="exercise_options">Exercise options</option>
              <option value="other">Other / Rights</option>
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="director-filter-channel"
              className="block font-medium text-muted-foreground"
            >
              Channel
            </label>
            <select
              id="director-filter-channel"
              value={filters.marketChannel}
              onChange={(e) =>
                setFilters((f) => ({
                  ...f,
                  marketChannel: e.target.value as MarketChannel | "all",
                }))
              }
              className="h-8 rounded-md border bg-background px-2 text-xs text-foreground"
            >
              <option value="all">All channels</option>
              <option value="on_market">On-market</option>
              <option value="off_market">Off-market</option>
              <option value="options_or_grant">Options / Grant</option>
              <option value="not_stated">Channel not stated</option>
            </select>
          </div>

          {instrumentOptions.length > 1 && (
            <div className="space-y-1">
              <label
                htmlFor="director-filter-instrument"
                className="block font-medium text-muted-foreground"
              >
                Instrument
              </label>
              <select
                id="director-filter-instrument"
                value={filters.instrumentClass}
                onChange={(e) =>
                  setFilters((f) => ({
                    ...f,
                    instrumentClass: e.target.value,
                  }))
                }
                className="h-8 rounded-md border bg-background px-2 text-xs text-foreground"
              >
                <option value="all">All instruments</option>
                {instrumentOptions.map((cls) => (
                  <option key={cls} value={cls}>
                    {cls}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-1">
            <label
              htmlFor="director-filter-window"
              className="block font-medium text-muted-foreground"
            >
              Window
            </label>
            <select
              id="director-filter-window"
              value={filters.dateWindow}
              onChange={(e) =>
                setFilters((f) => ({
                  ...f,
                  dateWindow: e.target.value as EventDateWindow,
                }))
              }
              className="h-8 rounded-md border bg-background px-2 text-xs text-foreground"
            >
              <option value="all">All dates</option>
              <option value="30d">Last 30d</option>
              <option value="90d">Last 90d</option>
              <option value="1y">Last 1y</option>
            </select>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => setFilters(DEFAULT_DIRECTOR_EVENT_FILTERS)}
              className="inline-flex h-8 items-center rounded-md border bg-background px-2.5 font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            >
              Reset
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="inline-flex h-8 items-center rounded-md border bg-background px-2.5 font-medium text-foreground hover:bg-muted disabled:opacity-50 transition-colors"
          >
            Export CSV
          </button>
          {showAlertCta && (
            <Link
              href={`/alerts?stock=${encodeURIComponent(code)}&condition=director-trade&utm_source=insider_explorer`}
              prefetch={false}
              className="inline-flex h-8 items-center rounded-md bg-primary px-2.5 font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              Alert on {code} director trades
            </Link>
          )}
        </div>
      </section>

      {filtered.length === 0 ? (
        <div className="rounded-lg border bg-muted/30 p-6 text-center text-sm text-muted-foreground">
          <p>No disclosed director transactions match the current filters.</p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => setFilters(DEFAULT_DIRECTOR_EVENT_FILTERS)}
              className="mt-2 inline-flex items-center text-xs font-medium text-primary hover:underline"
            >
              Clear filters
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="block w-full text-sm md:table">
            <thead className="sr-only bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground md:not-sr-only md:table-header-group">
              <tr>
                <th className="px-4 py-3 text-left">Date</th>
                <th className="px-4 py-3 text-left">Director</th>
                <th className="px-4 py-3 text-left">Disclosure &amp; Channel</th>
                <th className="px-4 py-3 text-right">Quantity</th>
                <th className="px-4 py-3 text-right">Price</th>
                <th className="px-4 py-3 text-right">Value</th>
                <th className="px-4 py-3 text-right">Filing</th>
              </tr>
            </thead>
            <tbody className="block divide-y md:table-row-group">
              {filtered.map((event) => {
                const badge = actionBadge(event.actionType, event.rawTradeType);
                const label = event.changeDescription ?? badge.label;
                const filingHref = safeExternalHref(
                  event.announcementUrl ?? undefined,
                );
                const actorHref = actorHrefById.get(event.id) ?? null;
                return (
                  <tr
                    key={event.id}
                    className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 p-3 hover:bg-muted/40 md:table-row md:p-0"
                  >
                    <td className="col-start-2 row-start-1 self-center whitespace-nowrap text-right font-mono text-xs text-muted-foreground md:px-4 md:py-3 md:text-left">
                      {event.eventDate}
                    </td>
                    <td className="col-start-1 row-start-1 self-center text-sm font-medium md:px-4 md:py-3">
                      {actorHref ? (
                        <Link
                          href={actorHref}
                          prefetch={false}
                          className="text-primary underline-offset-4 hover:underline"
                        >
                          {event.actorName}
                        </Link>
                      ) : (
                        event.actorName
                      )}
                    </td>
                    <td className="col-span-2 row-start-2 md:px-4 md:py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${badge.className}`}
                        >
                          {label}
                        </span>
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${channelBadgeClass(event.marketChannel)}`}
                        >
                          {marketChannelLabel(event.marketChannel)}
                        </span>
                      </div>
                    </td>
                    <td className="col-start-1 row-start-3 font-mono text-xs tabular-nums md:px-4 md:py-3 md:text-right">
                      {event.units !== null ? formatNumber(event.units) : "-"}
                      {event.securityClass && (
                        <span className="block text-muted-foreground">
                          {event.securityClass}
                        </span>
                      )}
                    </td>
                    <td
                      className={`col-start-2 row-start-3 whitespace-nowrap text-right font-mono text-xs tabular-nums md:table-cell md:px-4 md:py-3${event.pricePerUnitAud === null ? " hidden" : ""}`}
                    >
                      {event.pricePerUnitAud !== null
                        ? formatPrice(event.pricePerUnitAud)
                        : "-"}
                    </td>
                    <td
                      className={`col-start-2 row-start-4 whitespace-nowrap text-right font-mono text-xs font-semibold tabular-nums md:table-cell md:px-4 md:py-3${event.considerationAud === null ? " hidden" : ""}`}
                    >
                      {event.considerationAud !== null
                        ? formatMoney(event.considerationAud)
                        : "-"}
                    </td>
                    <td className="col-start-1 row-start-4 md:px-4 md:py-3 md:text-right">
                      {filingHref ? (
                        <a
                          href={filingHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                        >
                          View filing
                        </a>
                      ) : (
                        <span className="text-xs text-muted-foreground">-</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
