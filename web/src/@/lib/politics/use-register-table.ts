"use client";

/**
 * The register table's state: its filters, sort, pages and search. Both looks of the hub's table
 * use it (components/politicians/politician-register-table.tsx and components/uplift/people), so
 * neither can page, filter or word an outage in its own way.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useKept } from "~/@/components/uplift/page/use-kept";

import { partyCodes } from "@/lib/politics/party-palette";
import { REGISTER_ITEMS } from "@/lib/politics/register-items";
import {
  searchPoliticians,
  type PoliticianHit,
} from "@/lib/politics/politician-search";
import type {
  PoliticianRegisterTableProps,
  PoliticianTablePage,
  PoliticianTableQuery,
  PoliticianTableRow,
  PoliticianTableSort,
} from "@/components/politicians/politician-register-table";

export const CHAMBER_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "Both chambers" },
  { value: "house", label: "House" },
  { value: "senate", label: "Senate" },
];

export const ITEM_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: "Any register category" },
  ...Object.entries(REGISTER_ITEMS).map(([itemNo, item]) => ({
    value: Number(itemNo),
    label: `${itemNo}. ${item.label}`,
  })),
];

/**
 * The sortable columns, and the label each one carries.
 *
 * "Gifts & travel" is deliberately absent: the backend has no sort for it, and a
 * header that looks sortable and silently is not is worse than a plain one.
 */
export const SORTABLE: Partial<Record<PoliticianTableSort, string>> = {
  name: "Member",
  declared_items: "Declared entries",
  companies: "Companies",
  properties: "Real-estate entries",
  recent_changes: "Changes (90d)",
};

export function seatOf(row: Pick<PoliticianTableRow, "chamber" | "division" | "stateCode">): string {
  if (row.chamber === "senate") {
    return row.stateCode ? `Senator for ${row.stateCode}` : "Senator";
  }
  if (row.division) {
    return row.stateCode ? `${row.division} · ${row.stateCode}` : row.division;
  }
  return row.stateCode;
}

export function rangeLabel(offset: number, shown: number, total: number): string {
  if (shown === 0) return "0 members";
  const first = offset + 1;
  const last = offset + shown;
  return `${first}–${last} of ${total.toLocaleString()}`;
}

export function useRegisterTable({
  initialPage,
  loadPage,
}: Pick<PoliticianRegisterTableProps, "initialPage" | "loadPage">) {
  const [page, setPage] = useKept<PoliticianTablePage>("members page", initialPage);
  // The ACCUMULATED roll: page after page appends here, so scrolling reads as
  // one continuous list rather than 25-row screens with a pager between them.
  const [rows, setRows] = useKept<PoliticianTableRow[]>("members rows", initialPage.rows);
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  // Every request carries a sequence number and only the newest one may write
  // state: two fast filter changes otherwise race, and the SLOWER one wins,
  // leaving the table showing rows that match neither control.
  const sequence = useRef(0);

  const query = page.query;

  const run = useCallback(
    (next: PoliticianTableQuery) => {
      const ticket = (sequence.current += 1);
      setStatus("loading");
      loadPage(next)
        .then((result) => {
          if (sequence.current !== ticket) return;
          setPage(result);
          // Offset 0 is a fresh view (a filter or sort change); anything else
          // is the next stretch of the same view and appends.
          setRows((previous) =>
            result.query.offset === 0
              ? result.rows
              : [...previous, ...result.rows],
          );
          setStatus("idle");
        })
        .catch(() => {
          if (sequence.current !== ticket) return;
          setStatus("error");
        });
    },
    [loadPage, setPage, setRows],
  );

  // Any filter change resets to the first page: keeping the offset would land a
  // reader deep in a list most of which no longer exists.
  const setFilter = useCallback(
    (patch: Partial<PoliticianTableQuery>) =>
      run({ ...query, ...patch, offset: 0 }),
    [query, run],
  );

  const toggleSort = useCallback(
    (sort: PoliticianTableSort) => run({ ...query, sort, offset: 0 }),
    [query, run],
  );

  const filtersActive =
    !!query.chamber || !!query.stateCode || !!query.partyAb || query.itemNo > 0;
  const hasNext = rows.length < page.total;
  /*
   * APPENDS FETCH 100 ROWS, NOT THE INITIAL 25. The 25 is a server-HTML
   * payload decision (portraits and sparklines prerendered into the ISR page);
   * an action append carries no such cost, and at 25 the roll advanced one
   * screenful per round-trip — a reader scrolling the window sat through a
   * visible stall every ~7 rows and read "Showing 1–50" as the table's end.
   * 100 is half the handler's own clamp (max 200), so the server accepts it
   * as-is. Avatars are `loading="lazy"` (politician-avatar.tsx), so a bigger
   * append does not fetch a bigger portrait burst — only what scrolls into
   * view.
   */
  const APPEND_PAGE_SIZE = 100;
  const loadMore = useCallback(() => {
    run({ ...query, limit: APPEND_PAGE_SIZE, offset: rows.length });
  }, [query, rows.length, run]);

  /*
   * THE SEARCH AND THE ROLL ARE ONE SURFACE.
   *
   * Typing a name, a company or a suburb swaps the window's body from the
   * server-paged roll to Algolia hits; clearing it swaps back, with the roll
   * exactly where it was. The chamber/state/party filters apply to BOTH — they
   * become Algolia facet filters while searching, so the two views never
   * disagree about what "filtered to Senate" means. (The register-category
   * filter has no search facet and applies to the roll only; its select says
   * so while a search is active.)
   */
  const [search, setSearch] = useState("");
  const [hits, setHits] = useState<PoliticianHit[] | null>(null);
  const [searchStatus, setSearchStatus] = useState<
    "idle" | "loading" | "error"
  >("idle");
  const searching = search.trim().length >= 2;
  const searchInputRef = useRef<HTMLInputElement>(null);

  // `/` focuses the command bar, the way every search-first tool does. Only
  // when the reader is not already typing somewhere: a `/` inside a text field
  // is a character, not a command.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey)
        return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      searchInputRef.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!searching) {
      setHits(null);
      setSearchStatus("idle");
      return;
    }
    let cancelled = false;
    setSearchStatus("loading");
    const facetFilters: string[][] = [];
    if (query.chamber) facetFilters.push([`chamber:${query.chamber}`]);
    if (query.stateCode) facetFilters.push([`state_code:${query.stateCode}`]);
    if (query.partyAb) facetFilters.push(partyCodes(query.partyAb).map((code) => `party_ab:${code}`));
    const timer = setTimeout(() => {
      searchPoliticians(search.trim(), {
        hitsPerPage: 30,
        facetFilters,
        facets: [],
      })
        .then((result) => {
          if (cancelled) return;
          setHits(result.hits);
          setSearchStatus("idle");
        })
        .catch(() => {
          if (cancelled) return;
          setSearchStatus("error");
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [search, searching, query.chamber, query.stateCode, query.partyAb]);

  /*
   * INFINITE SCROLL, WITH A BUTTON UNDERNEATH IT.
   *
   * The sentinel auto-loads the next stretch as it scrolls into the window's
   * view. The "Show more" button stays rendered below it because the observer
   * is an enhancement, not the mechanism: keyboard readers, jsdom, and any
   * browser where IntersectionObserver misfires still have a working control,
   * and the button doubles as the visible "there is more" signal.
   */
  const scrollRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const loadMoreRef = useRef(loadMore);
  loadMoreRef.current = loadMore;
  // The observer stops feeding past this many rows and the button takes over.
  // The ceiling exists because an UNCAPPED sentinel once chained 28
  // back-to-back action calls (and a Wikimedia 429 storm from 700 eager
  // portraits). Both halves of that incident have since shrunk: appends are
  // 100 rows (the full 491-member roll is at most 5 chained calls, not 28)
  // and avatars are `loading="lazy"`, so off-screen rows fetch no portraits.
  // 600 therefore covers the whole roll — a reader who scrolls the window
  // flows through every member without hitting a button — while still
  // backstopping a future corpus that outgrows it.
  const AUTO_LOAD_CEILING = 600;
  const canAutoLoad =
    hasNext &&
    status === "idle" &&
    !searching &&
    page.ok !== false &&
    rows.length < AUTO_LOAD_CEILING;
  useEffect(() => {
    if (!canAutoLoad || typeof IntersectionObserver === "undefined") return;
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting))
          loadMoreRef.current();
      },
      // ~one window-height of lead: enough that the next append is in flight
      // before the reader reaches the loaded rows' end (240px started the
      // fetch ~4 rows out, inside the stall), but NOT enough to reach the
      // sentinel on a freshly-landed page — 1000px pre-fired on load and the
      // range line greeted readers with "Showing 1–125" before they had
      // touched anything. With 25 initial rows (~1,425px of content) the
      // sentinel sits ~800px below the fold, so 600px only fires once the
      // reader actually scrolls.
      { root: scrollRef.current, rootMargin: "600px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [canAutoLoad]);

  /*
   * THE TWO EMPTY TABLES, WHICH MEAN OPPOSITE THINGS.
   *
   * An OUTAGE is either a thrown action or a page the server marked `ok: false`
   * — the request did not answer, whatever the row count says. It used to be
   * only the thrown case, so a failed fetch that resolved to `{rows: [], total:
   * 0}` fell through to the empty-state copy below and, with a filter set, read
   * as "No members match these filters": an absence claim about every member
   * that filter covers, published on our own downtime.
   *
   * An UNFILTERED empty table is an outage too, by arithmetic: parliament is
   * never empty, so zero rows with no filter set can only be us.
   *
   * Everything left over — zero rows, filters set, a response that answered —
   * is the one case where "no members match" is an honest sentence.
   */
  const outage =
    status === "error" ||
    page.ok === false ||
    (rows.length === 0 && !filtersActive);

  return {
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
  };
}
