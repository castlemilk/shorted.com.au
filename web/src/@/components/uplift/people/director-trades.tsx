"use client";

import { useId, useMemo, type ReactNode } from "react";
import Link from "next/link";
import type { DirectorTradesExplorerProps } from "~/@/components/ownership/director-trades-explorer";
import {
  DEFAULT_DIRECTOR_EVENT_FILTERS,
  buildDirectorEventsCsv,
  filterDirectorEvents,
  marketChannelLabel,
  summarizeDirectorEvents,
  type DirectorActionType,
  type DirectorEventFilters,
  type EventDateWindow,
  type MarketChannel,
} from "~/@/lib/ownership/director-holder-events";
import { useKept } from "../page/use-kept";
import { FigureStrip } from "../figure-strip";
import { Button, ButtonLink } from "../primitives";
import { SourceIcon } from "./bits";

const ACTIONS: readonly [DirectorActionType | "all", string][] = [
  ["all", "All actions"],
  ["buy", "Buy"],
  ["sell", "Sell"],
  ["exercise_options", "Exercise options"],
  ["other", "Other / Rights"],
];
const CHANNELS: readonly [MarketChannel | "all", string][] = [
  ["all", "All channels"],
  ["on_market", "On-market"],
  ["off_market", "Off-market"],
  ["options_or_grant", "Options / Grant"],
  ["not_stated", "Channel not stated"],
];
const WINDOWS: readonly [EventDateWindow, string][] = [
  ["all", "All dates"],
  ["30d", "Last 30d"],
  ["90d", "Last 90d"],
  ["1y", "Last 1y"],
];

const aud = (value: number, decimals: number) =>
  new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD", maximumFractionDigits: decimals }).format(value);

/** The notice's own words for the change, or what kind it is. */
const actionLabel = (action: DirectorActionType, raw: string) =>
  action === "buy" ? "Buy" : action === "sell" ? "Sell" : action === "exercise_options" ? "Exercise" : raw || "Other";

/**
 * A company's director notices: the totals of what is shown, five filters, and the notices.
 * Neither a buy nor a sell is coloured. The figures and the CSV are the current explorer's
 * (lib/ownership/director-holder-events.ts).
 */
export function DirectorTrades({ stockCode, events, showAlertCta = true }: DirectorTradesExplorerProps) {
  const code = stockCode.trim().toUpperCase();
  const [filters, setFilters] = useKept<DirectorEventFilters>("director filters", DEFAULT_DIRECTOR_EVENT_FILTERS);
  const change = (next: Partial<DirectorEventFilters>) => setFilters((now) => ({ ...now, ...next }));
  const hrefs = useMemo(() => new Map(events.map(({ id, actorHref }) => [id, actorHref])), [events]);
  const instruments = useMemo(
    () => [...new Set(events.map(({ securityClass }) => securityClass ?? "Unspecified"))].sort(),
    [events],
  );
  const shown = useMemo(() => filterDirectorEvents(events, filters), [events, filters]);
  const summary = useMemo(() => summarizeDirectorEvents(shown), [shown]);
  const filtered =
    filters.actorQuery.trim().length > 0 ||
    filters.actionType !== "all" ||
    filters.marketChannel !== "all" ||
    filters.instrumentClass !== "all" ||
    filters.dateWindow !== "all";
  const reset = () => setFilters(DEFAULT_DIRECTOR_EVENT_FILTERS);

  const download = () => {
    const url = URL.createObjectURL(
      new Blob([buildDirectorEventsCsv(code, shown)], { type: "text/csv;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `shorted-${code}-director-trades.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="sh-people-roll">
      <FigureStrip
        label="Disclosed director transactions summary"
        items={[
          {
            label: "Disclosures shown",
            value: summary.totalEvents,
            sub: filtered ? `of ${events.length}` : undefined,
          },
          {
            label: "Disclosed buys (AUD)",
            value: summary.disclosedBuyAud === null ? "Unavailable" : aud(summary.disclosedBuyAud, 0),
          },
          {
            label: "Disclosed sells (AUD)",
            value: summary.disclosedSellAud === null ? "Unavailable" : aud(summary.disclosedSellAud, 0),
          },
          {
            label: "On-market",
            value: summary.onMarketCount,
            sub: [
              `${summary.offMarketOrGrantCount} off-market/rights`,
              ...(summary.channelNotStatedCount > 0 ? [`${summary.channelNotStatedCount} unstated`] : []),
            ].join(", "),
          },
        ]}
      />
      {summary.missingConsiderationCount > 0 && (
        <p className="sh-people-note">
          {summary.missingConsiderationCount} of {summary.totalEvents} shown{" "}
          {summary.missingConsiderationCount === 1 ? "disclosure omits" : "disclosures omit"} AUD consideration (common
          for option exercises, grants, or off-market transfers); totals above include only disclosed AUD amounts.
        </p>
      )}

      <section className="sh-people-filters" aria-label="Filter director disclosures">
        <Field label="Director">
          {(id) => (
            <input
              id={id}
              className="sh-input"
              type="search"
              value={filters.actorQuery}
              placeholder="Name"
              onChange={(event) => change({ actorQuery: event.currentTarget.value })}
            />
          )}
        </Field>
        <Pick
          label="Action"
          options={ACTIONS}
          value={filters.actionType}
          onChange={(actionType) => change({ actionType })}
        />
        <Pick
          label="Channel"
          options={CHANNELS}
          value={filters.marketChannel}
          onChange={(marketChannel) => change({ marketChannel })}
        />
        {instruments.length > 1 && (
          <Pick
            label="Instrument"
            options={[["all", "All instruments"], ...instruments.map((name) => [name, name] as const)]}
            value={filters.instrumentClass}
            onChange={(instrumentClass) => change({ instrumentClass })}
          />
        )}
        <Pick
          label="Window"
          options={WINDOWS}
          value={filters.dateWindow}
          onChange={(dateWindow) => change({ dateWindow })}
        />
        {filtered && (
          <Button variant="ghost" onClick={reset}>
            Reset
          </Button>
        )}
        <span className="sh-people-does">
          <Button icon="export" disabled={shown.length === 0} onClick={download}>
            Export CSV
          </Button>
          {showAlertCta && (
            <ButtonLink
              href={`/alerts?stock=${encodeURIComponent(code)}&condition=director-trade&utm_source=insider_explorer`}
              icon="alert"
            >
              Alert on {code} director trades
            </ButtonLink>
          )}
        </span>
      </section>

      {shown.length === 0 ? (
        <div className="sh-table-wrap">
          <p className="sh-table-none" role="status">
            No disclosed director transactions match the current filters.{" "}
            {filtered && (
              <Button size="sm" onClick={reset}>
                Clear filters
              </Button>
            )}
          </p>
        </div>
      ) : (
        <div className="sh-table-wrap">
          <table className="sh-table">
            <caption className="sh-visually-hidden">Director trades disclosed for {code}</caption>
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Director</th>
                <th scope="col" className="is-wide">
                  Disclosure and channel
                </th>
                <th scope="col" className="is-num">
                  Quantity
                </th>
                <th scope="col" className="is-num is-wide">
                  Price
                </th>
                <th scope="col" className="is-num is-wide">
                  Value
                </th>
                <th scope="col">Filing</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((event) => {
                const href = hrefs.get(event.id);
                const what = event.changeDescription ?? actionLabel(event.actionType, event.rawTradeType);
                const channel = marketChannelLabel(event.marketChannel);
                const price = event.pricePerUnitAud === null ? null : aud(event.pricePerUnitAud, 4);
                const value = event.considerationAud === null ? null : aud(event.considerationAud, 0);
                return (
                  <tr key={event.id}>
                    <td className="is-date">{event.eventDate}</td>
                    <th scope="row" className="is-name">
                      {href ? (
                        <Link className="sh-lnk" href={href} prefetch={false}>
                          {event.actorName}
                        </Link>
                      ) : (
                        event.actorName
                      )}
                      <span className="sh-people-phone">
                        {[what, channel, price && `${price} each`, value].filter(Boolean).join(", ")}
                      </span>
                    </th>
                    <td className="is-wide">
                      {what}
                      <span className="sh-people-under">{channel}</span>
                    </td>
                    <td className="is-num">
                      {event.units === null ? "–" : new Intl.NumberFormat("en-AU").format(Math.round(event.units))}
                      {event.securityClass && <span className="sh-people-under">{event.securityClass}</span>}
                    </td>
                    <td className="is-num is-wide">{price ?? "–"}</td>
                    <td className="is-num is-wide">{value ?? "–"}</td>
                    <td>
                      {event.announcementUrl ? (
                        <SourceIcon
                          url={event.announcementUrl}
                          label={`View filing, ${event.actorName}, ${event.eventDate}`}
                        />
                      ) : (
                        "–"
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

function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="sh-field">
      <label className="sh-field-label" htmlFor={id}>
        {label}
      </label>
      {children(id)}
    </div>
  );
}

function Pick<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <Field label={label}>
      {(id) => (
        <select
          id={id}
          className="sh-input"
          value={value}
          onChange={(event) => onChange(event.currentTarget.value as T)}
        >
          {options.map(([key, text]) => (
            <option key={key} value={key}>
              {text}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}
