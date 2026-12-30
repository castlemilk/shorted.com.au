"use client";

/**
 * Interactive Gifts & Sponsored Travel Registry explorer (/politicians/gifts).
 *
 * CLIENT-BOUNDARY SAFE: imports only pure data/utility modules and explorer kit
 * primitives (never `compliance.tsx` or `~/gen/…`). The static ISR host page
 * owns `<SourceLine>`, `<AboutThisData>`, and `<CaveatNote>`.
 *
 * EDITORIAL: Items 11 (Gifts) and 12 (Sponsored travel or hospitality) record
 * WHAT was declared and for whom — never monetary value or quantity. Every
 * ranking is strictly an entry-count ordering, never an evaluative score, and
 * uses neutral tones (never green/red verdict palettes).
 */

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";

import { CountDonut } from "@/components/politicians/explorer/count-donut";
import { CountTile } from "@/components/politicians/explorer/count-tile";
import { TypeaheadStatus } from "@/components/politicians/explorer/typeahead-status";
import { PartyMark } from "@/components/politicians/party-mark";
import {
  PoliticsIcon,
  SectionIcon,
} from "@/components/politicians/politics-icon";
import type { PoliticsIconName } from "@/components/politicians/politics-icons.generated";
import {
  POLITICS_FILTER_BUTTON_CLASS,
  POLITICS_FOCUS_RING,
  POLITICS_PAGER_BUTTON_CLASS,
  POLITICS_SEARCH_INPUT_CLASS,
  POLITICS_SELECT_CLASS,
} from "@/lib/politics/control-classes";
import { buildCsvDocument, triggerCsvDownload } from "@/lib/politics/csv";
import { partyLabel, partyOptionLabel } from "@/lib/politics/party-palette";
import { searchPoliticians } from "@/lib/politics/politician-search";
import { SENATE_REGISTER_GAP_CORPUS } from "@/lib/politics/register-coverage";
import { HOLDER_ICON } from "@/lib/politics/register-item-icons";
import { safeExternalHref } from "@/lib/safe-external-href";
import type {
  GiftHolderKey,
  GiftThemeKey,
  PoliticianGiftEntryRow,
  PoliticianGiftsPageData,
  PoliticianGiftsQuery,
} from "@/lib/politics/gifts-types";

export interface GiftsRegistryExplorerProps {
  initialData: PoliticianGiftsPageData;
  loadPage: (
    query: Partial<PoliticianGiftsQuery>,
  ) => Promise<PoliticianGiftsPageData>;
  partyOptions?: string[];
}

export const GIFTS_REGISTRY_CSV_NOTE =
  "Register of Members' and Senators' Interests Items 11 (Gifts) & 12 (Sponsored travel or hospitality) — verbatim declarations only; registers do not record monetary value; Source: Parliament of Australia";

const ITEM_OPTIONS: { value: 0 | 11 | 12; label: string }[] = [
  { value: 0, label: "Gifts & sponsored travel (11–12)" },
  { value: 11, label: "11. Gifts only" },
  { value: 12, label: "12. Sponsored travel & hospitality" },
];

const CHAMBER_OPTIONS: { value: "" | "house" | "senate"; label: string }[] = [
  { value: "", label: "Both chambers" },
  { value: "house", label: "House" },
  { value: "senate", label: "Senate" },
];

const HOLDER_OPTIONS: { value: GiftHolderKey; label: string }[] = [
  { value: "", label: "Anyone" },
  { value: "self", label: "Self" },
  { value: "spouse_partner", label: "Spouse/partner" },
  { value: "dependent_children", label: "Dependent child" },
  { value: "unspecified", label: "Holder not stated" },
];

const HOLDER_SPRITE: Partial<Record<string, PoliticsIconName>> = {
  self: HOLDER_ICON.self,
  spouse_partner: HOLDER_ICON.spouse,
  dependent_children: HOLDER_ICON.dependent,
};

const FIELD_LABEL_CLASS =
  "text-[10px] uppercase tracking-wide text-muted-foreground";

export function buildGiftsRegistryCsv(
  entries: readonly PoliticianGiftEntryRow[],
): string {
  return buildCsvDocument(
    GIFTS_REGISTRY_CSV_NOTE,
    [
      "Member",
      "Party",
      "Chamber",
      "Electorate / State",
      "Item",
      "Category",
      "Declared For",
      "Declaration",
      "Details",
      "ASX Code",
      "Declared From",
      "Status",
      "Source URL",
    ],
    entries.map((row) => [
      row.displayName,
      row.partyAb ? partyLabel(row.partyAb) : "Party not recorded",
      row.chamber || "",
      row.division
        ? `${row.division}${row.memberState ? `, ${row.memberState}` : ""}`
        : row.memberState,
      String(row.itemNo),
      row.itemLabel,
      row.holderLabel,
      row.declaredText,
      row.secondaryText,
      row.stockCode,
      row.declaredFromKnown && row.declaredFrom
        ? row.declaredFrom
        : "Date not stated",
      row.currentlyDeclared ? "Currently declared" : "Former declaration",
      row.sourceUrl,
    ]),
  );
}

function DownloadCsvIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      width="12"
      height="12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d="M8 2.5v7.5m0 0L5.25 7.25M8 10l2.75-2.75M3 12.5h10" />
    </svg>
  );
}

function ExternalLinkIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      width="11"
      height="11"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d="M6.5 3.5H4a1.5 1.5 0 0 0-1.5 1.5v7A1.5 1.5 0 0 0 4 13.5h7a1.5 1.5 0 0 0 1.5-1.5V9.5M9.5 2.5h4v4M13.5 2.5 7 9" />
    </svg>
  );
}

function seatLabel(row: {
  chamber: string;
  division: string;
  memberState: string;
}): string {
  if (row.division && row.memberState) {
    return `${row.division}, ${row.memberState}`;
  }
  if (row.division) return row.division;
  if (row.chamber === "senate" && row.memberState) {
    return `Senator · ${row.memberState}`;
  }
  return row.memberState || "";
}

export function GiftsRegistryExplorer({
  initialData,
  loadPage,
  partyOptions = [],
}: GiftsRegistryExplorerProps) {
  const [data, setData] = useState<PoliticianGiftsPageData>(initialData);
  const [pendingQuery, setPendingQuery] = useState<PoliticianGiftsQuery>(
    initialData.query,
  );
  const [searchInput, setSearchInput] = useState(initialData.query.query);
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");

  // Member combobox state (mirrors /politicians/changes combobox).
  const [memberName, setMemberName] = useState("");
  const [memberQuery, setMemberQuery] = useState("");
  const [memberHits, setMemberHits] = useState<
    { slug: string; displayName: string }[]
  >([]);
  const [memberSearching, setMemberSearching] = useState(false);
  const [memberOpen, setMemberOpen] = useState(false);
  const [memberActiveIndex, setMemberActiveIndex] = useState(-1);

  const sequence = useRef(0);
  const controlsId = useId();
  const memberListId = `${controlsId}-member-results`;
  const memberOptionId = (index: number) => `${memberListId}-option-${index}`;
  const query = data.query;

  const run = useCallback(
    (next: PoliticianGiftsQuery) => {
      const ticket = (sequence.current += 1);
      setPendingQuery(next);
      setStatus("loading");
      loadPage(next)
        .then((result) => {
          if (sequence.current !== ticket) return;
          setData(result);
          setPendingQuery(result.query);
          setStatus("idle");
        })
        .catch(() => {
          if (sequence.current !== ticket) return;
          setStatus("error");
        });
    },
    [loadPage],
  );

  const setFilter = useCallback(
    (patch: Partial<PoliticianGiftsQuery>) =>
      run({ ...pendingQuery, ...patch, offset: 0 }),
    [pendingQuery, run],
  );

  // Read optional `?member=<slug>` or `?q=<term>` client-side on mount so the
  // page stays static ISR without calling Next's server `searchParams`.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const memberSlug = params.get("member")?.trim().toLowerCase() ?? "";
    const qParam = params.get("q")?.trim() ?? "";
    const themeParam = params.get("theme")?.trim().toLowerCase() ?? "";
    const validThemes = new Set(["lounges", "sport", "travel", "arts", "clubs"]);
    if (!memberSlug && !qParam && !validThemes.has(themeParam)) return;
    const patch: Partial<PoliticianGiftsQuery> = {};
    if (memberSlug && /^[a-z0-9-]+$/.test(memberSlug)) {
      patch.slug = memberSlug;
      setMemberName(memberSlug.replace(/-/g, " "));
    }
    if (qParam) {
      patch.query = qParam.slice(0, 100);
      setSearchInput(patch.query);
    }
    if (validThemes.has(themeParam)) {
      patch.theme = themeParam as GiftThemeKey;
    }
    run({ ...initialData.query, ...patch, offset: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounced free-text search over declarations.
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === pendingQuery.query) return;
    const timer = setTimeout(() => {
      setFilter({ query: trimmed });
    }, 260);
    return () => clearTimeout(timer);
  }, [searchInput, pendingQuery.query, setFilter]);

  // Member autocomplete via Algolia politician search.
  useEffect(() => {
    const needle = memberQuery.trim();
    if (needle.length < 2) {
      setMemberHits([]);
      setMemberSearching(false);
      setMemberActiveIndex(-1);
      return;
    }
    let cancelled = false;
    setMemberSearching(true);
    const timer = setTimeout(() => {
      searchPoliticians(needle, { hitsPerPage: 6, facets: [] })
        .then((res) => {
          if (cancelled) return;
          setMemberSearching(false);
          setMemberHits(
            (res.hits ?? []).map((h) => ({
              slug: h.slug,
              displayName: h.display_name,
            })),
          );
          setMemberActiveIndex(-1);
        })
        .catch(() => {
          if (cancelled) return;
          setMemberSearching(false);
          setMemberHits([]);
        });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [memberQuery]);

  const chooseMember = useCallback(
    (hit: { slug: string; displayName: string }) => {
      setMemberName(hit.displayName);
      setMemberQuery("");
      setMemberHits([]);
      setMemberOpen(false);
      setMemberActiveIndex(-1);
      setFilter({ slug: hit.slug });
    },
    [setFilter],
  );

  const memberListOpen = memberOpen && memberQuery.trim().length >= 2;

  const onMemberKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLInputElement>) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        if (!memberListOpen) {
          setMemberOpen(true);
          return;
        }
        if (memberHits.length === 0) return;
        const step = event.key === "ArrowDown" ? 1 : -1;
        setMemberActiveIndex((cur) => {
          const next = cur + step;
          if (next < 0) return memberHits.length - 1;
          if (next >= memberHits.length) return 0;
          return next;
        });
        return;
      }
      if (event.key === "Enter") {
        const hit = memberListOpen ? memberHits[memberActiveIndex] : undefined;
        if (!hit) return;
        event.preventDefault();
        chooseMember(hit);
        return;
      }
      if (event.key === "Escape" && memberListOpen) {
        event.preventDefault();
        setMemberOpen(false);
        setMemberActiveIndex(-1);
      }
    },
    [chooseMember, memberActiveIndex, memberHits, memberListOpen],
  );

  const filtersActive =
    query.itemNo !== 0 ||
    !!query.chamber ||
    !!query.partyAb ||
    !!query.holder ||
    !!query.theme ||
    !!query.slug ||
    !!query.query ||
    !query.currentOnly;

  const controlsFiltered =
    pendingQuery.itemNo !== 0 ||
    !!pendingQuery.chamber ||
    !!pendingQuery.partyAb ||
    !!pendingQuery.holder ||
    !!pendingQuery.theme ||
    !!pendingQuery.slug ||
    !!searchInput.trim() ||
    !pendingQuery.currentOnly;

  const holderDonutSegments = useMemo(
    () =>
      data.byHolder.map((item) => ({
        label: item.holderLabel,
        count: item.count,
        icon: HOLDER_SPRITE[item.holder],
      })),
    [data.byHolder],
  );

  const maxPartyEntries = Math.max(
    1,
    ...data.byParty.map((p) => p.entryCount),
  );
  const maxMemberEntries = Math.max(
    1,
    ...data.topMembers.map((m) => m.totalCount),
  );

  const summary = data.summary;
  const giftsSharePct =
    summary.totalEntries > 0
      ? Math.round((summary.giftsCount / summary.totalEntries) * 100)
      : 0;
  const travelSharePct =
    summary.totalEntries > 0 ? 100 - giftsSharePct : 0;

  const hasPrevious = query.offset > 0;
  const hasNext = query.offset + data.entries.length < data.total;
  const outage =
    status === "error" ||
    data.ok === false ||
    (data.entries.length === 0 && !filtersActive && summary.totalEntries === 0);

  return (
    <div className="space-y-8">
      {/* Joined KPI instrument strip */}
      <section className="space-y-1.5" aria-label="Gifts and travel summary counts">
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-3 lg:grid-cols-5">
          <CountTile
            count={summary.totalEntries}
            label={
              query.currentOnly
                ? "entries currently declared"
                : "all-time declared entries"
            }
            icon="gifts"
            flush
          />
          <CountTile
            count={summary.giftsCount}
            label="Item 11 · gifts"
            icon="gifts"
            meta={`${giftsSharePct}% of entries`}
            flush
          />
          <CountTile
            count={summary.travelCount}
            label="Item 12 · sponsored travel"
            icon="sponsored-travel"
            meta={`${travelSharePct}% of entries`}
            flush
          />
          <CountTile
            count={summary.distinctMembers}
            label="members declaring"
            icon="parliament"
            flush
          />
          <CountTile
            count={summary.datedCount}
            label="entries with stated date"
            icon="timeline"
            meta={
              summary.undatedCount > 0
                ? `${summary.undatedCount.toLocaleString("en-AU")} without start date`
                : undefined
            }
            flush
          />
        </div>
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          Counts of verbatim Item 11 (Gifts) and Item 12 (Sponsored travel or
          hospitality) register entries — never a monetary figure.{" "}
          {SENATE_REGISTER_GAP_CORPUS}
        </p>
      </section>

      {/* Descriptive topic pills */}
      {data.topThemes.length > 0 ? (
        <section className="space-y-2" aria-label="Browse by declared topic">
          <p className={FIELD_LABEL_CLASS}>Quick topic filters</p>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              aria-pressed={pendingQuery.theme === ""}
              onClick={() => setFilter({ theme: "" })}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-[background-color,color,border-color,transform] active:scale-[0.96] ${POLITICS_FOCUS_RING} ${
                pendingQuery.theme === ""
                  ? "border-foreground/30 bg-muted font-medium text-foreground"
                  : "border-border bg-card text-muted-foreground hover:bg-muted/50 hover:text-foreground"
              }`}
            >
              <span>All declarations</span>
              <span className="tabular-nums text-[11px] opacity-80">
                {summary.totalEntries.toLocaleString("en-AU")}
              </span>
            </button>
            {data.topThemes.map((theme) => {
              const active = pendingQuery.theme === theme.key;
              return (
                <button
                  key={theme.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    setFilter({ theme: active ? "" : theme.key })
                  }
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-[background-color,color,border-color,transform] active:scale-[0.96] ${POLITICS_FOCUS_RING} ${
                    active
                      ? "border-foreground/30 bg-muted font-medium text-foreground"
                      : "border-border bg-card text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                  }`}
                >
                  <span>{theme.label}</span>
                  <span className="tabular-nums text-[11px] opacity-80">
                    {theme.entryCount.toLocaleString("en-AU")}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Filter bar */}
      <div className="rounded-xl border bg-card p-3.5 shadow-sm">
        <div className="grid grid-cols-2 items-end gap-2.5 [&>*]:min-w-0 sm:flex sm:flex-wrap">
          <label className="col-span-2 flex flex-col gap-1 sm:min-w-[14rem] sm:flex-1">
            <span className={FIELD_LABEL_CLASS}>Search declarations</span>
            <div className="relative">
              <PoliticsIcon
                name="search"
                size={13}
                className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 opacity-70"
              />
              <input
                id={`${controlsId}-search`}
                type="search"
                autoComplete="off"
                placeholder="Qantas, Chairman's Lounge, AFL, delegation…"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                className={`${POLITICS_SEARCH_INPUT_CLASS} w-full`}
              />
            </div>
          </label>

          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL_CLASS}>Register item</span>
            <select
              id={`${controlsId}-item`}
              className={POLITICS_SELECT_CLASS}
              value={String(pendingQuery.itemNo)}
              onChange={(e) =>
                setFilter({ itemNo: Number(e.target.value) as 0 | 11 | 12 })
              }
            >
              {ITEM_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL_CLASS}>Scope</span>
            <select
              id={`${controlsId}-scope`}
              className={POLITICS_SELECT_CLASS}
              value={pendingQuery.currentOnly ? "current" : "all"}
              onChange={(e) =>
                setFilter({ currentOnly: e.target.value === "current" })
              }
            >
              <option value="current">Currently declared</option>
              <option value="all">All-time (incl. former)</option>
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL_CLASS}>Chamber</span>
            <select
              id={`${controlsId}-chamber`}
              className={POLITICS_SELECT_CLASS}
              value={pendingQuery.chamber}
              onChange={(e) =>
                setFilter({
                  chamber: e.target.value as "" | "house" | "senate",
                })
              }
            >
              {CHAMBER_OPTIONS.map((opt) => (
                <option key={opt.value || "both"} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL_CLASS}>Party</span>
            <select
              id={`${controlsId}-party`}
              className={POLITICS_SELECT_CLASS}
              value={pendingQuery.partyAb}
              onChange={(e) => setFilter({ partyAb: e.target.value })}
            >
              <option value="">All parties</option>
              {partyOptions.map((ab) => (
                <option key={ab} value={ab}>
                  {partyOptionLabel(ab)}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL_CLASS}>Declared for</span>
            <select
              id={`${controlsId}-holder`}
              className={POLITICS_SELECT_CLASS}
              value={pendingQuery.holder}
              onChange={(e) =>
                setFilter({ holder: e.target.value as GiftHolderKey })
              }
            >
              {HOLDER_OPTIONS.map((opt) => (
                <option key={opt.value || "any"} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          {/* Member picker */}
          <div className="col-span-2 flex flex-col gap-1 sm:col-span-1">
            <label
              className={FIELD_LABEL_CLASS}
              htmlFor={`${controlsId}-member`}
            >
              Member
            </label>
            {pendingQuery.slug ? (
              <span className="flex h-11 items-center gap-2 rounded-md border border-input bg-background px-2.5 text-xs sm:h-8">
                <span className="max-w-[10rem] truncate font-medium">
                  {memberName || pendingQuery.slug}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setMemberName("");
                    setMemberQuery("");
                    setFilter({ slug: "" });
                  }}
                  className="text-muted-foreground underline underline-offset-2 hover:text-foreground"
                >
                  Clear
                </button>
              </span>
            ) : (
              <div
                className="relative"
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setMemberOpen(false);
                    setMemberActiveIndex(-1);
                  }
                }}
              >
                <PoliticsIcon
                  name="search"
                  size={13}
                  className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 opacity-70"
                />
                <input
                  id={`${controlsId}-member`}
                  type="search"
                  role="combobox"
                  aria-expanded={memberListOpen}
                  aria-controls={memberListId}
                  aria-autocomplete="list"
                  aria-activedescendant={
                    memberListOpen && memberActiveIndex >= 0
                      ? memberOptionId(memberActiveIndex)
                      : undefined
                  }
                  autoComplete="off"
                  className={`${POLITICS_SEARCH_INPUT_CLASS} sm:w-48`}
                  placeholder="Filter by member…"
                  value={memberQuery}
                  onChange={(e) => {
                    setMemberQuery(e.target.value);
                    setMemberOpen(true);
                  }}
                  onFocus={() => setMemberOpen(true)}
                  onKeyDown={onMemberKeyDown}
                />
                {memberListOpen ? (
                  <ul
                    id={memberListId}
                    role="listbox"
                    aria-label="Member results"
                    className="absolute z-20 mt-1 w-56 rounded-md border bg-background p-1 shadow-md"
                  >
                    <TypeaheadStatus searching={memberSearching} />
                    {!memberSearching && memberHits.length === 0 ? (
                      <li
                        role="presentation"
                        className="px-2 py-1.5 text-[11px] text-muted-foreground"
                      >
                        No members match.
                      </li>
                    ) : null}
                    {memberHits.map((hit, idx) => (
                      <li
                        key={hit.slug}
                        id={memberOptionId(idx)}
                        role="option"
                        aria-selected={idx === memberActiveIndex}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          chooseMember(hit);
                        }}
                        onMouseEnter={() => setMemberActiveIndex(idx)}
                        className={`cursor-pointer rounded px-2 py-1 text-left text-xs ${
                          idx === memberActiveIndex ? "bg-muted" : ""
                        }`}
                      >
                        {hit.displayName}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            )}
          </div>

          {controlsFiltered ? (
            <button
              type="button"
              onClick={() => {
                setSearchInput("");
                setMemberName("");
                setMemberQuery("");
                setFilter({
                  itemNo: 0,
                  chamber: "",
                  partyAb: "",
                  holder: "",
                  theme: "",
                  slug: "",
                  query: "",
                  currentOnly: true,
                });
              }}
              className={POLITICS_FILTER_BUTTON_CLASS}
            >
              Clear filters
            </button>
          ) : null}
        </div>
      </div>

      {outage ? (
        <p
          className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground"
          role="status"
        >
          The gifts and sponsored travel registry is unavailable right now.
          Nothing here is missing from the register — this is our end.
        </p>
      ) : null}

      {/* Main two-column surface: Entries feed + Analytics rail */}
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <section
          aria-labelledby={`${controlsId}-entries-heading`}
          className="min-w-0 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2
                id={`${controlsId}-entries-heading`}
                className="text-sm font-semibold text-foreground"
              >
                <SectionIcon name="gifts" size="sm" />
                Declared gifts and sponsored travel
              </h2>
              <p
                className="mt-0.5 text-[11px] tabular-nums text-muted-foreground"
                role="status"
              >
                {status === "loading"
                  ? "Updating entries…"
                  : `Showing ${data.entries.length.toLocaleString("en-AU")} of ${data.total.toLocaleString("en-AU")} matching ${data.total === 1 ? "entry" : "entries"}`}
              </p>
            </div>

            <button
              type="button"
              disabled={data.entries.length === 0}
              onClick={() =>
                triggerCsvDownload(
                  "shorted-politician-gifts-travel.csv",
                  buildGiftsRegistryCsv(data.entries),
                )
              }
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg border border-input bg-background px-3 text-xs font-medium text-foreground transition-[background-color,transform] hover:bg-muted active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-50 sm:h-8 ${POLITICS_FOCUS_RING}`}
            >
              <DownloadCsvIcon />
              <span>Export CSV</span>
            </button>
          </div>

          {!outage && data.entries.length === 0 ? (
            <div className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
              No declared gift or sponsored travel entries match the current
              filters.
            </div>
          ) : (
            <ol
              aria-busy={status === "loading"}
              className={`divide-y rounded-xl border bg-card shadow-sm transition-opacity ${
                status === "loading" ? "opacity-60" : ""
              }`}
            >
              {data.entries.map((entry, idx) => {
                const seat = seatLabel(entry);
                const itemIcon: PoliticsIconName =
                  entry.itemNo === 12 ? "sponsored-travel" : "gifts";
                const holderIcon = HOLDER_SPRITE[entry.holder];
                const safeSourceHref = safeExternalHref(entry.sourceUrl);
                return (
                  <li
                    key={`${entry.slug}-${entry.itemNo}-${entry.declaredFrom}-${idx}`}
                    className="space-y-2 p-4 transition-colors hover:bg-muted/30"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <Link
                          href={`/politicians/${entry.slug}`}
                          prefetch={false}
                          className="text-sm font-medium text-foreground hover:underline"
                        >
                          {entry.displayName}
                        </Link>
                        {entry.partyAb ? (
                          <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                            <PartyMark abbreviation={entry.partyAb} size="sm" />
                            <span aria-hidden>{partyLabel(entry.partyAb)}</span>
                          </span>
                        ) : null}
                        {seat ? (
                          <span className="text-[11px] text-muted-foreground">
                            · {seat}
                          </span>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 rounded-md border border-border/80 bg-muted/50 px-2 py-0.5 text-[11px] font-medium text-foreground">
                          <PoliticsIcon name={itemIcon} size={12} />
                          <span>
                            {entry.itemNo}. {entry.itemLabel}
                          </span>
                        </span>
                        {!entry.currentlyDeclared ? (
                          <span className="rounded-md border border-dashed px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                            Former
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <p className="text-sm leading-relaxed text-foreground">
                        {entry.declaredText}
                      </p>
                      {entry.secondaryText ? (
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          {entry.secondaryText}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] text-muted-foreground">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="inline-flex items-center gap-1">
                          {holderIcon ? (
                            <PoliticsIcon name={holderIcon} size={12} />
                          ) : null}
                          <span>{entry.holderLabel}</span>
                        </span>
                        <span className="tabular-nums">
                          {entry.declaredFromKnown && entry.declaredFromLabel
                            ? `Declared ${entry.declaredFromLabel}`
                            : "Date not stated"}
                          {entry.declaredToLabel
                            ? ` – ${entry.declaredToLabel}`
                            : ""}
                        </span>
                        {entry.stockCode ? (
                          <Link
                            href={`/shorts/${entry.stockCode}`}
                            prefetch={false}
                            className="inline-flex items-center gap-1 rounded border border-border/80 bg-background px-1.5 py-0.5 font-mono text-[10px] font-medium text-foreground hover:bg-muted"
                          >
                            <span>{entry.stockCode}</span>
                            {entry.companyName ? (
                              <span className="font-sans font-normal text-muted-foreground">
                                · {entry.companyName}
                              </span>
                            ) : null}
                          </Link>
                        ) : null}
                      </div>

                      {safeSourceHref ? (
                        <a
                          href={safeSourceHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-muted-foreground underline decoration-dotted underline-offset-2 hover:text-foreground"
                        >
                          <span>APH register PDF</span>
                          <ExternalLinkIcon />
                        </a>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}

          {/* Pagination */}
          {data.total > query.limit ? (
            <div className="flex items-center justify-between gap-3 pt-1">
              <p className="text-xs tabular-nums text-muted-foreground">
                Showing {query.offset + 1}–
                {Math.min(query.offset + data.entries.length, data.total)} of{" "}
                {data.total.toLocaleString("en-AU")}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!hasPrevious || status === "loading"}
                  onClick={() =>
                    run({
                      ...query,
                      offset: Math.max(0, query.offset - query.limit),
                    })
                  }
                  className={POLITICS_PAGER_BUTTON_CLASS}
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={!hasNext || status === "loading"}
                  onClick={() =>
                    run({ ...query, offset: query.offset + query.limit })
                  }
                  className={POLITICS_PAGER_BUTTON_CLASS}
                >
                  Next
                </button>
              </div>
            </div>
          ) : null}
        </section>

        {/* Analytics rail */}
        <aside className="space-y-5 rounded-xl border bg-card p-4 shadow-sm">
          {/* Split bar: Item 11 vs Item 12 */}
          {summary.totalEntries > 0 ? (
            <div className="space-y-2">
              <h3 className="text-sm font-medium text-foreground">
                <SectionIcon name="sponsored-travel" size="sm" />
                Gifts vs. sponsored travel
              </h3>
              <div
                className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted"
                aria-hidden
              >
                <div
                  className="bg-primary/80"
                  style={{ width: `${giftsSharePct}%` }}
                />
                <div
                  className="bg-amber-500/75"
                  style={{ width: `${travelSharePct}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] tabular-nums text-muted-foreground">
                <span>
                  Item 11 Gifts:{" "}
                  <strong className="text-foreground">
                    {summary.giftsCount.toLocaleString("en-AU")}
                  </strong>{" "}
                  ({giftsSharePct}%)
                </span>
                <span>
                  Item 12 Travel:{" "}
                  <strong className="text-foreground">
                    {summary.travelCount.toLocaleString("en-AU")}
                  </strong>{" "}
                  ({travelSharePct}%)
                </span>
              </div>
            </div>
          ) : null}

          {/* Holder donut */}
          {holderDonutSegments.length > 0 ? (
            <div className="border-t pt-4">
              <CountDonut
                segments={holderDonutSegments}
                centerLabel="entries"
                title="Declared for"
              />
            </div>
          ) : null}

          {/* Top declaring members (count ordering only) */}
          {data.topMembers.length > 0 ? (
            <div className="space-y-2.5 border-t pt-4">
              <h3 className="text-sm font-medium text-foreground">
                <SectionIcon name="parliament" size="sm" />
                Most declared gift &amp; travel entries
              </h3>
              <ul className="space-y-2">
                {data.topMembers.map((member) => {
                  const selected = pendingQuery.slug === member.slug;
                  return (
                    <li key={member.slug} className="space-y-1">
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <div className="flex min-w-0 items-center gap-1.5">
                          {member.partyAb ? (
                            <PartyMark abbreviation={member.partyAb} size="sm" />
                          ) : null}
                          <button
                            type="button"
                            onClick={() => {
                              if (selected) {
                                setMemberName("");
                                setFilter({ slug: "" });
                              } else {
                                setMemberName(member.displayName);
                                setFilter({ slug: member.slug });
                              }
                            }}
                            className={`truncate text-left hover:underline ${
                              selected
                                ? "font-semibold text-foreground underline"
                                : "font-medium text-foreground"
                            }`}
                          >
                            {member.displayName}
                          </button>
                        </div>
                        <span className="shrink-0 tabular-nums text-[11px] text-muted-foreground">
                          {member.totalCount}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-primary/70"
                            style={{
                              width: `${Math.round((member.totalCount / maxMemberEntries) * 100)}%`,
                            }}
                          />
                        </div>
                        <span className="shrink-0 tabular-nums text-[10px] text-muted-foreground">
                          {member.giftsCount}G · {member.travelCount}T
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <p className="text-[10px] leading-relaxed text-muted-foreground">
                Count of Item 11 (G) and Item 12 (T) entries declared — click a
                name to filter the feed. Count reflects register extraction
                coverage as well as lodgement frequency.
              </p>
            </div>
          ) : null}

          {/* Entries by party */}
          {data.byParty.length > 0 ? (
            <div className="space-y-2.5 border-t pt-4">
              <h3 className="text-sm font-medium text-foreground">
                <SectionIcon name="electorate" size="sm" />
                Entries by party
              </h3>
              <ul className="space-y-2">
                {data.byParty.slice(0, 8).map((party) => {
                  const label = party.partyAb
                    ? partyLabel(party.partyAb)
                    : "Party not recorded";
                  const active =
                    !!party.partyAb && pendingQuery.partyAb === party.partyAb;
                  return (
                    <li key={party.partyAb || "unrecorded"} className="space-y-1">
                      <div className="flex items-baseline justify-between gap-2 text-[11px]">
                        {party.partyAb ? (
                          <button
                            type="button"
                            onClick={() =>
                              setFilter({
                                partyAb: active ? "" : party.partyAb,
                              })
                            }
                            className={`inline-flex min-w-0 items-center gap-1.5 text-left hover:underline ${
                              active ? "font-semibold text-foreground" : ""
                            }`}
                          >
                            <PartyMark abbreviation={party.partyAb} size="sm" />
                            <span className="truncate">{label}</span>
                          </button>
                        ) : (
                          <span className="truncate text-muted-foreground">
                            {label}
                          </span>
                        )}
                        <span className="shrink-0 tabular-nums text-muted-foreground">
                          {party.entryCount.toLocaleString("en-AU")} ({party.memberCount}{" "}
                          {party.memberCount === 1 ? "member" : "members"})
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-primary/65"
                          style={{
                            width: `${Math.round((party.entryCount / maxPartyEntries) * 100)}%`,
                          }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
