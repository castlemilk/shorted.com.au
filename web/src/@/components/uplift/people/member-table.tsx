"use client";

import { useId, type ReactNode } from "react";
import Link from "next/link";
import { SparkTrend } from "~/@/components/politicians/explorer/spark-trend";
import { PoliticianAvatar } from "~/@/components/politicians/politician-avatar";
import type {
  PoliticianRegisterTableProps,
  PoliticianTableSort,
} from "~/@/components/politicians/politician-register-table";
import { partyOptionLabel } from "~/@/lib/politics/party-palette";
import type { PoliticianHit } from "~/@/lib/politics/politician-search";
import { SENATE_REGISTER_GAP_CORPUS } from "~/@/lib/politics/register-coverage";
import {
  CHAMBER_OPTIONS,
  ITEM_OPTIONS,
  SORTABLE,
  rangeLabel,
  seatOf,
  useRegisterTable,
} from "~/@/lib/politics/use-register-table";
import { cx } from "../format";
import { SortHeader } from "../page/sort-header";
import { Button, Icon, TextLink } from "../primitives";
import { PartyTag } from "./party-tag";

/**
 * Every parliamentarian and what they declare: one box that searches, four filters, and the roll
 * in a window that fills as it is scrolled. Every figure is a count of entries, never an amount,
 * and none is coloured. Its state is the current table's (lib/politics/use-register-table.ts).
 */
export function MemberTable({
  initialPage,
  loadPage,
  stateOptions = [],
  partyOptions = [],
}: PoliticianRegisterTableProps) {
  const id = useId();
  const {
    query,
    page,
    rows,
    status,
    setFilter,
    toggleSort,
    filtersActive,
    hasNext,
    loadMore,
    search,
    setSearch,
    hits,
    searchStatus,
    searching,
    searchInputRef,
    scrollRef,
    sentinelRef,
    outage,
  } = useRegisterTable({ initialPage, loadPage });
  // Counts with a natural zero: the largest first is the only order there is.
  const heading = (name: PoliticianTableSort, num = true) => (
    <SortHeader
      name={name}
      label={SORTABLE[name] ?? name}
      sort={{ key: query.sort, down: true }}
      onSort={() => toggleSort(name)}
      num={num}
    />
  );

  return (
    <div className="sh-people-roll">
      <div className="sh-search sh-search--lg">
        <Icon name="search" size={18} />
        <input
          ref={searchInputRef}
          id={`${id}-search`}
          type="search"
          aria-label="Search parliamentarians by name, electorate, company or suburb"
          placeholder="Name, seat or company"
          value={search}
          autoComplete="off"
          onChange={(event) => setSearch(event.currentTarget.value)}
        />
        {!search && <kbd aria-hidden>/</kbd>}
      </div>

      <div className="sh-people-filters">
        <Pick label="Chamber" value={query.chamber} onChange={(chamber) => setFilter({ chamber })}>
          {CHAMBER_OPTIONS.map((option) => (
            <option key={option.value || "all"} value={option.value}>
              {option.label}
            </option>
          ))}
        </Pick>
        <Pick label="State" value={query.stateCode} onChange={(stateCode) => setFilter({ stateCode })}>
          <option value="">All states</option>
          {stateOptions.map((code) => (
            <option key={code} value={code}>
              {code}
            </option>
          ))}
        </Pick>
        <Pick label="Party" value={query.partyAb} onChange={(partyAb) => setFilter({ partyAb })}>
          <option value="">All parties</option>
          {partyOptions.map((party) => (
            <option key={party} value={party}>
              {partyOptionLabel(party)}
            </option>
          ))}
        </Pick>
        <Pick
          label="Register category"
          value={String(query.itemNo)}
          onChange={(itemNo) => setFilter({ itemNo: Number(itemNo) })}
        >
          {ITEM_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Pick>
        {filtersActive && (
          <Button
            variant="ghost"
            onClick={() => setFilter({ chamber: "", stateCode: "", partyAb: "", itemNo: 0 })}
          >
            Clear filters
          </Button>
        )}
      </div>

      {/* Beside the rows it explains, whenever a senator can be among them. */}
      {query.chamber !== "house" && <p className="sh-people-note">{SENATE_REGISTER_GAP_CORPUS}</p>}

      {outage && (
        <p className="sh-people-note" role="alert">
          {filtersActive
            ? "These filters could not be applied just now. The full roll of members is further down this page, and nothing here is missing from the register."
            : "This table is unavailable right now. The full roll of members is further down this page, and nothing here is missing from the register."}
        </p>
      )}

      <div
        ref={scrollRef}
        className={cx("sh-table-wrap sh-people-window", status === "loading" && "is-stale")}
        aria-busy={status === "loading" || searchStatus === "loading"}
      >
        {searching ? (
          <Hits hits={hits} failed={searchStatus === "error"} query={search.trim()} filtersActive={filtersActive} />
        ) : (
          <table className="sh-table">
            <caption className="sh-visually-hidden">
              Federal parliamentarians and what they currently declare in the Registers of Members&rsquo; and
              Senators&rsquo; Interests. Every column is a count of declared entries; the registers record no quantity
              or value.
            </caption>
            <thead>
              <tr>
                {heading("name", false)}
                <th scope="col" className="is-wide">
                  Party
                </th>
                {heading("declared_items")}
                {heading("companies")}
                {heading("properties")}
                <th scope="col" className="is-num">
                  <Link
                    href="/politicians/gifts"
                    prefetch={false}
                    title="Browse all Item 11 gifts and Item 12 sponsored travel declarations"
                  >
                    Gifts &amp; travel
                  </Link>
                </th>
                {heading("recent_changes")}
                <th scope="col" className="is-num">
                  12-month trend
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.slug}>
                  <th scope="row">
                    <span className="sh-people-member">
                      <PoliticianAvatar
                        displayName={row.displayName}
                        partyAb={row.partyAb}
                        size="sm"
                        photo={{
                          photoUrl: row.photoUrl,
                          photoLicence: row.photoLicence,
                          photoAuthor: row.photoAuthor,
                          photoSourceUrl: row.photoSourceUrl,
                        }}
                      />
                      <span>
                        <Link href={`/politicians/${row.slug}`} prefetch={false}>
                          {row.displayName}
                        </Link>
                        <span className="sh-people-under">{seatOf(row)}</span>
                        <span className="sh-people-phone">
                          <PartyTag party={row.partyAb} />
                        </span>
                      </span>
                    </span>
                    {/* On a phone, in place of the columns it has no room for. */}
                    <span className="sh-people-counts">
                      <span>{row.companies} companies</span>
                      <span>{row.realEstateEntries} real-estate</span>
                      <span>{row.giftsTravel} gifts/travel</span>
                      <span>{row.changes90d} changes 90d</span>
                    </span>
                  </th>
                  <td className="is-wide">
                    <PartyTag party={row.partyAb} />
                  </td>
                  <td className="is-num">{row.declaredItems}</td>
                  <td className="is-num">{row.companies}</td>
                  <td className="is-num">{row.realEstateEntries}</td>
                  <td className="is-num">
                    {row.giftsTravel > 0 ? (
                      <TextLink
                        href={`/politicians/gifts?member=${encodeURIComponent(row.slug)}`}
                        title={`View ${row.displayName}'s gifts and sponsored travel declarations`}
                      >
                        {row.giftsTravel}
                      </TextLink>
                    ) : (
                      row.giftsTravel
                    )}
                  </td>
                  <td className="is-num">{row.changes90d}</td>
                  <td className="is-num sh-people-trend">
                    <SparkTrend
                      points={row.trend}
                      undatedOnly={row.trend.length === 0 && row.undatedCount > 0}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!searching && rows.length === 0 && !outage && (
          <p className="sh-table-none">
            No members match these filters. Widen them, or search by name above — an empty result is a filter, not a
            statement about anyone&rsquo;s register.
          </p>
        )}
        {!searching && <div ref={sentinelRef} aria-hidden style={{ height: 1 }} />}
        {!searching && hasNext && !outage && (
          <p className="sh-people-loadmore">
            <Button size="sm" disabled={status === "loading"} onClick={loadMore}>
              {status === "loading" ? "Loading…" : "Show more"}
            </Button>
          </p>
        )}
      </div>

      <p className="sh-people-note" role="status">
        {searching
          ? hits
            ? `${hits.length === 1 ? "1 match" : `${hits.length} matches`}${hits.length === 30 ? " shown" : ""}.`
            : ""
          : outage && rows.length === 0
            ? ""
            : `Showing ${rangeLabel(0, rows.length, page.total)}.`}
      </p>
      <details className="sh-people-more">
        <summary>How to read these counts</summary>
        <p className="sh-people-note">
          Counts are of entries currently declared. Real-estate entries are register entries under item 3 — some entries
          list more than one address, so the column is a floor on what was declared, not a tally of properties. The
          trend plots only entries whose start date the register states; entries with no stated date are not plotted.
        </p>
      </details>
    </div>
  );
}

function Pick({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="sh-field">
      <label className="sh-field-label" htmlFor={id}>
        {label}
      </label>
      <select id={id} className="sh-input" value={value} onChange={(event) => onChange(event.currentTarget.value)}>
        {children}
      </select>
    </div>
  );
}

/** Who a search found, and the declared thing that matched when it was not the name. */
function Hits({
  hits,
  failed,
  query,
  filtersActive,
}: {
  hits: PoliticianHit[] | null;
  failed: boolean;
  query: string;
  filtersActive: boolean;
}) {
  if (failed) {
    return (
      <p className="sh-table-none">
        Search is unavailable right now. The roll below the search box still works, and nothing is missing from the
        register.
      </p>
    );
  }
  if (!hits) return <p className="sh-table-none">Searching…</p>;
  if (hits.length === 0) {
    return (
      <p className="sh-table-none">
        No parliamentarian matches &ldquo;{query}&rdquo;
        {filtersActive ? " with these filters" : ""}. An empty result is a search result, not a statement about
        anyone&rsquo;s register.
      </p>
    );
  }
  const needle = query.toLowerCase();
  return (
    <ul className="sh-people-hits">
      {hits.map((hit) => {
        const matched = [...(hit.company_names ?? []), ...(hit.suburbs ?? []), ...(hit.stock_codes ?? [])].find(
          (value) => value.toLowerCase().includes(needle),
        );
        const seat = seatOf({
          chamber: hit.chamber ?? "",
          division: hit.division ?? "",
          stateCode: hit.state_code ?? "",
        });
        return (
          <li key={hit.objectID}>
            <Link href={`/politicians/${hit.slug}`} prefetch={false}>
              <PoliticianAvatar
                displayName={hit.display_name}
                partyAb={hit.party_ab}
                size="sm"
                photo={{
                  photoUrl: hit.photo_url ?? "",
                  photoLicence: hit.photo_licence ?? "",
                  photoAuthor: hit.photo_author ?? "",
                  photoSourceUrl: hit.photo_source_url ?? "",
                }}
              />
              <span className="sh-people-hit">
                <b>{hit.display_name}</b>
                <span>
                  {seat && <span>{seat}</span>}
                  <PartyTag party={hit.party_ab} />
                  {matched && <span>declares: {matched}</span>}
                </span>
              </span>
              <span className="sh-people-hitcount">
                {hit.has_interests === false ? (
                  "register not read yet"
                ) : (
                  <>
                    <span>
                      {hit.declared_listed_count} {hit.declared_listed_count === 1 ? "company" : "companies"}
                    </span>
                    <span>
                      {hit.declared_property_count} real-estate {hit.declared_property_count === 1 ? "entry" : "entries"}
                    </span>
                  </>
                )}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
