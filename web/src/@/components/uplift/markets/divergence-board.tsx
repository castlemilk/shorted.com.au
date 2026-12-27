"use client";

import Link from "next/link";
import { useMemo } from "react";
import {
  FILTER_OPTIONS,
  countOf,
  downloadRows,
  filterRows,
  formatAudCompact,
  type FilterKind,
} from "~/app/pulse/divergence/filters";
import { FunnelGatePrompt, UsageMeterPill } from "~/@/components/funnel/funnel-gate-prompt";
import { useFeatureGate } from "~/@/hooks/use-feature-gate";
import { safeExternalHref } from "~/@/lib/safe-external-href";
import type { DivergenceRow, DivergenceSummary } from "~/@/lib/signals/divergence";
import { useKept } from "../page/use-kept";
import { fixed } from "../format";
import { SearchBox } from "../page/search-box";
import { ViewTabs } from "../page/view-tabs";
import { Button, Delta, TextLink } from "../primitives";
import { AlertLink } from "./alert-link";
import { SecurityCell } from "./security-cell";

/** Short interest set against what large holders and directors filed, one stock a row. */
export function DivergenceBoard({ summary }: { summary: DivergenceSummary }) {
  const [filter, setFilter] = useKept<FilterKind>("signals", "all");
  const [query, setQuery] = useKept("signals query", "");
  const exporting = useFeatureGate("divergence_export");
  const rows = useMemo(
    () => filterRows(summary.rows, filter, query),
    [summary.rows, filter, query],
  );
  const chosen = FILTER_OPTIONS.find(({ id }) => id === filter);

  return (
    <section className="sh-section" aria-label="Signals">
      <ViewTabs
        id="signals"
        label="Signals"
        options={FILTER_OPTIONS.map(({ id, label }) => ({
          value: id,
          label: `${label} (${countOf(summary, id)})`,
        }))}
        value={filter}
        onChange={setFilter}
      />
      <div className="sh-tool-bar">
        <SearchBox
          label="Filter by code, company or holder"
          placeholder="Code, company or holder"
          value={query}
          onChange={setQuery}
        />
        <div className="sh-mk-filter">
          <span className="sh-kept">
            <UsageMeterPill usage={exporting.usage} />
          </span>
          <Button
            icon="download"
            disabled={rows.length === 0}
            onClick={() => {
              if (exporting.attemptUse()) downloadRows(rows, summary.shortAsOf);
            }}
          >
            Export CSV
          </Button>
        </div>
      </div>
      {exporting.blockedGate && (
        <div className="sh-kept">
          <FunnelGatePrompt
            gate={exporting.blockedGate}
            feature="divergence_export"
            used={exporting.usage.used}
            limit={exporting.usage.limit}
            onDismiss={exporting.dismissGate}
          />
        </div>
      )}
      <div
        id="signals-panel"
        role="tabpanel"
        aria-labelledby={`signals-${filter}`}
        className="sh-table-wrap sh-mk-signals"
      >
        {rows.length === 0 ? (
          <p className="sh-table-none">
            No matching signals. Try another kind of signal, or clear the search.
          </p>
        ) : (
          <table className="sh-table">
            <caption>{chosen?.description}</caption>
            <thead>
              <tr>
                <th scope="col">Stock</th>
                <th scope="col">Signal</th>
                <th scope="col" className="is-num">
                  Short
                </th>
                <th scope="col" className="is-num">
                  Change
                </th>
                <th scope="col">Latest substantial filing</th>
                <th scope="col">Directors, 90 days</th>
                <th scope="col">
                  <span className="sh-visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <SignalRow key={row.code} row={row} />
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}

function SignalRow({ row }: { row: DivergenceRow }) {
  const notice = row.latestNotice;
  const source = safeExternalHref(notice.url);
  return (
    <tr>
      <th scope="row">
        <SecurityCell code={row.code} name={row.name} tab="short-interest" />
      </th>
      <td>{row.signalLabel}</td>
      <td className="is-num">
        {fixed(row.shortPct, 2)}%
        {row.daysToCover !== null && (
          <span className="sh-mk-under">{fixed(row.daysToCover, 1)} days to cover</span>
        )}
      </td>
      <td className="is-num">
        {row.shortChangePp === null ? "–" : <Delta value={row.shortChangePp} />}
      </td>
      <td className="sh-mk-filing">
        {notice.holderHref ? (
          <TextLink href={notice.holderHref}>{notice.holder}</TextLink>
        ) : (
          notice.holder
        )}
        <span className="sh-mk-under">
          {[
            notice.event.charAt(0).toUpperCase() + notice.event.slice(1),
            notice.votingPower,
            notice.change,
            notice.released,
          ]
            .filter(Boolean)
            .join(" · ")}
          {source && (
            <>
              {" · "}
              <a className="sh-lnk" href={source} target="_blank" rel="noopener noreferrer">
                ASX notice
              </a>
            </>
          )}
        </span>
        {row.noticeCount > 1 && (
          <span className="sh-mk-under">{row.noticeCount} substantial notices in 90 days</span>
        )}
      </td>
      <td>
        <Directors row={row} />
      </td>
      <td>
        <span className="sh-mk-end">
          <TextLink href={`/strategies/short-backtest?code=${row.code}`}>Backtest</TextLink>
          <AlertLink
            href={`/alerts?stock=${row.code}`}
            label={`Set short-interest alert for ${row.code}`}
          />
        </span>
      </td>
    </tr>
  );
}

const count = (value: number, what: string) => `${value} ${what}${value > 1 ? "s" : ""}`;

function Directors({ row: { code, directorActivity: activity } }: { row: DivergenceRow }) {
  if (!activity) {
    return (
      <Link href={`/insider-trading/${code}`} prefetch={false} className="sh-lnk">
        Director trades
      </Link>
    );
  }
  const { buyCount90d: buys, sellCount90d: sells, netBuyValueAud90d: net } = activity;
  if (buys === 0 && sells === 0) return <>None</>;
  return (
    <>
      {[buys > 0 && count(buys, "buy"), sells > 0 && count(sells, "sell")]
        .filter(Boolean)
        .join(", ")}
      {net !== 0 && <span className="sh-mk-under">Net {formatAudCompact(net)}</span>}
    </>
  );
}
