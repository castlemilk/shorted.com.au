"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import {
  ScreenerSortField,
  SortDirection,
  type ScreenerStock,
} from "~/gen/shorts/v1alpha1/screener_pb";
import { FunnelGatePrompt, UsageMeterPill } from "~/@/components/funnel/funnel-gate-prompt";
import { useFeatureGate } from "~/@/hooks/use-feature-gate";
import { downloadCSV } from "~/@/lib/csv-export";
import { getKnownIndustries } from "~/@/lib/sector-images";
import {
  MAIN_RANGES,
  MORE_RANGES,
  activeFilters,
  sameFilters,
  withoutFilter,
  type RangeSpec,
} from "~/@/lib/uplift/screener-fields";
import { SCREENER_PRESETS, type ScreenerPreset } from "~/app/screener/presets";
import {
  SCREENER_CSV_HEADERS,
  downloadJSON,
  downloadYAML,
  filtersToProto,
  presetToFilterState,
  screenerRowsToPlain,
} from "~/app/screener/screener-data";
import { EMPTY_FILTERS, type FilterState } from "~/app/screener/screener-filters";
import { useKept } from "../page/use-kept";
import { cx } from "../format";
import type { IconName } from "../icons";
import { FilterChips, Panel, PresetRow, Tool } from "../page/tool";
import type { Sort } from "../page/sort-header";
import { Button, Disclosure, SectorIcon } from "../primitives";
import { RangePair } from "./range-pair";
import { SORT_FIELDS, ScreenerTable, type SortKey } from "./screener-table";

const PAGE_SIZE = 50;

/** The presets in the uplift's words. The rules are `SCREENER_PRESETS`' own. */
const PRESET_COPY: Record<string, { title: string; body: string; icon: IconName }> = {
  "short-squeeze": {
    title: "Squeeze candidates",
    body: "Over 8% short, shorts easing, directors buying",
    icon: "squeeze",
  },
  "dividend-pressure": {
    title: "Dividend payers under pressure",
    body: "Yield above 4%, shorts building",
    icon: "percent",
  },
  "small-cap-bears": {
    title: "Small caps",
    body: "Under $500M, over 5% short and rising",
    icon: "company",
  },
  "director-buying-shorted": {
    title: "Directors buying",
    body: "Over $50K net, in stocks over 5% short",
    icon: "user",
  },
  "hard-to-cover": {
    title: "Hard to cover",
    body: "Over 5 days to cover, over 3% short",
    icon: "clock",
  },
};
const PRESETS = SCREENER_PRESETS.map(({ id, name, description }) => ({
  key: id,
  ...(PRESET_COPY[id] ?? { title: name, body: description }),
}));
const sortKey = (field: ScreenerSortField) =>
  (Object.keys(SORT_FIELDS) as SortKey[]).find((key) => SORT_FIELDS[key] === field) ?? "short";

interface Search {
  filters: FilterState;
  sort: Sort<SortKey>;
  page: number;
}
interface Result extends Search {
  stocks: ScreenerStock[];
  total: number;
}

/**
 * The screener: presets, the filters in the panel, and the stocks that match beside them.
 * A search is run with the button or a preset, which is what the free allowance counts; the
 * headings and the pages work on the search that is on screen.
 */
export function Screener({ children }: { children: ReactNode }) {
  const params = useSearchParams();
  const [filters, setFilters] = useKept<FilterState>("screener filters", EMPTY_FILTERS);
  const [preset, setPreset] = useKept<string | null>("screener preset", null);
  const [sort, setSort] = useKept<Sort<SortKey>>("screener sort", { key: "short", down: true });
  const [result, setResult] = useKept<Result | null>("screener result", null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState<Search | null>(null);
  /** On a phone only: a wide screen always shows the panel. */
  const [open, setOpen] = useState(false);
  const request = useRef(0);
  /** Back from a stock, the search is still on screen: the preset in the address does not run again. */
  const opened = useRef(result !== null);
  const searchGate = useFeatureGate("screener_search");
  const exportGate = useFeatureGate("screener_export");

  const search = useCallback(async (next: Search) => {
    const id = ++request.current;
    setSort(next.sort);
    setLoading(true);
    setFailed(null);
    try {
      const { screenStocks } = await import("~/app/actions/screenStocks");
      const response = await screenStocks(
        filtersToProto(next.filters),
        SORT_FIELDS[next.sort.key],
        next.sort.down ? SortDirection.DESC : SortDirection.ASC,
        PAGE_SIZE,
        next.page * PAGE_SIZE,
      );
      if (id !== request.current) return;
      if (!response) throw new Error("no answer");
      setResult({ ...next, stocks: response.stocks, total: response.totalCount });
      setOpen(false);
    } catch {
      if (id === request.current) setFailed(next);
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [setResult, setSort]);

  const start = useCallback(
    (chosen: ScreenerPreset) => {
      const next = presetToFilterState(chosen);
      setFilters(next);
      setPreset(chosen.id);
      void search({
        filters: next,
        sort: {
          key: sortKey(chosen.sortField),
          down: chosen.sortDirection === SortDirection.DESC,
        },
        page: 0,
      });
    },
    [search, setFilters, setPreset],
  );

  // A preset in the address runs once, and is not counted.
  useEffect(() => {
    if (opened.current) return;
    const chosen = SCREENER_PRESETS.find(({ id }) => id === params.get("preset"));
    if (!chosen) return;
    opened.current = true;
    start(chosen);
  }, [params, start]);

  const change = (next: FilterState) => {
    setFilters(next);
    setPreset(null);
  };
  const clear = () => change(EMPTY_FILTERS);
  const submit = () => {
    if (searchGate.attemptUse()) void search({ filters, sort, page: 0 });
    // On a phone the notice is under the open panel.
    else setOpen(false);
  };
  const choose = (id: string | null) => {
    const chosen = SCREENER_PRESETS.find((item) => item.id === id);
    if (!chosen) clear();
    else if (searchGate.attemptUse()) start(chosen);
  };

  const on = activeFilters(filters);
  const moreOn = MORE_RANGES.filter(
    ({ key }) => filters[`${key}Min`] !== undefined || filters[`${key}Max`] !== undefined,
  ).length;
  const changed = result !== null && !loading && !sameFilters(filters, result.filters);
  const pages = result ? Math.ceil(result.total / PAGE_SIZE) : 0;
  const pager = result && pages > 1 && (
    <Pager page={result.page} pages={pages} busy={loading} onPage={(page) => void search({ ...result, page })} />
  );
  const range = (spec: RangeSpec) => (
    <RangePair
      key={spec.key}
      spec={spec}
      low={filters[`${spec.key}Min`]}
      high={filters[`${spec.key}Max`]}
      onLow={(value) => change({ ...filters, [`${spec.key}Min`]: value })}
      onHigh={(value) => change({ ...filters, [`${spec.key}Max`]: value })}
    />
  );

  return (
    <>
      <PresetRow label="Start from a preset" items={PRESETS} active={preset} onChange={choose} />
      <Tool
        side={
          <form
            className={cx("sh-scr-side", open && "is-open")}
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <Button
              className="sh-scr-toggle sh-btn--full"
              icon="filter"
              iconRight="chevron-down"
              aria-expanded={open}
              aria-controls="screener-filters"
              onClick={() => setOpen(!open)}
            >
              {on.length > 0 ? `Filters, ${on.length} on` : "Filters"}
            </Button>
            <div id="screener-filters" className="sh-scr-filters">
              <Panel
                title="Filters"
                hint={on.length > 0 ? `${on.length} on` : "None on"}
                note="A handle at the end of its slider means no limit. The boxes take any number."
              >
                {MAIN_RANGES.map(range)}
                <label className="sh-switch">
                  <span className="sh-field-label">Directors bought recently</span>
                  <input
                    type="checkbox"
                    role="switch"
                    checked={filters.hasDirectorBuys}
                    onChange={(event) =>
                      change({ ...filters, hasDirectorBuys: event.currentTarget.checked })
                    }
                  />
                </label>
                <div>
                  <Disclosure
                    title="Industry"
                    meta={filters.industries.length > 0 ? `${filters.industries.length} on` : "All"}
                  >
                    <Industries
                      chosen={filters.industries}
                      onChange={(industries) => change({ ...filters, industries })}
                    />
                  </Disclosure>
                  <Disclosure
                    title="More filters"
                    meta={moreOn > 0 ? `${moreOn} on` : String(MORE_RANGES.length)}
                  >
                    <div className="sh-scr-more">{MORE_RANGES.map(range)}</div>
                  </Disclosure>
                </div>
                <div className="sh-scr-run">
                  <Button type="submit" variant="primary" icon="search" className="sh-btn--full" disabled={loading}>
                    {loading ? "Searching" : "Search"}
                  </Button>
                  <Button variant="ghost" className="sh-btn--full" onClick={clear} disabled={on.length === 0}>
                    Clear all
                  </Button>
                </div>
              </Panel>
            </div>
          </form>
        }
      >
        {searchGate.blockedGate && (
          <div className="sh-kept">
            <FunnelGatePrompt
              feature="screener_search"
              gate={searchGate.blockedGate}
              used={searchGate.usage.used}
              limit={searchGate.usage.limit}
              onDismiss={searchGate.dismissGate}
            />
          </div>
        )}
        {exportGate.blockedGate && (
          <div className="sh-kept">
            <FunnelGatePrompt
              feature="screener_export"
              gate={exportGate.blockedGate}
              used={exportGate.usage.used}
              limit={exportGate.usage.limit}
              onDismiss={exportGate.dismissGate}
            />
          </div>
        )}
        {(on.length > 0 || result) && (
          <FilterChips
            items={on.map(({ key, label, value }) => ({
              key,
              label,
              value,
              onRemove: () => change(withoutFilter(filters, key)),
            }))}
            count={result?.total}
            countLabel={result?.total === 1 ? "stock found" : "stocks found"}
          />
        )}
        {changed && (
          <p className="sh-scr-changed" role="status">
            The filters have changed since this list was made.
            <Button size="sm" onClick={submit}>
              Update the list
            </Button>
          </p>
        )}
        {failed && (
          <p className="sh-scr-changed" role="alert">
            The search did not finish.
            <Button size="sm" icon="refresh" onClick={() => void search(failed)}>
              Try again
            </Button>
          </p>
        )}
        {result ? (
          <>
            {(result.stocks.length > 0 || pager) && (
              <div className="sh-tool-bar">
                {result.stocks.length > 0 && (
                  <Exports stocks={result.stocks} attempt={exportGate.attemptUse}>
                    <span className="sh-kept">
                      <UsageMeterPill usage={exportGate.usage} />
                    </span>
                  </Exports>
                )}
                {pager}
              </div>
            )}
            <ScreenerTable
              stocks={result.stocks}
              sort={sort}
              busy={loading}
              onSort={(next) => void search({ ...result, sort: next, page: 0 })}
            />
            {pager && <div className="sh-scr-foot">{pager}</div>}
          </>
        ) : (
          <div className={cx("sh-scr-start", loading && "is-stale")} aria-busy={loading}>
            <p className="sh-muted" role="status">
              {loading
                ? "Searching."
                : "Choose a preset, or set your own filters and press Search. Results combine short positions, prices, fundamentals, director trades and news sentiment."}
            </p>
            {children}
          </div>
        )}
      </Tool>
    </>
  );
}

function Pager({
  page,
  pages,
  busy,
  onPage,
}: {
  page: number;
  pages: number;
  busy: boolean;
  onPage: (page: number) => void;
}) {
  return (
    <div className="sh-pager" role="group" aria-label="Pages of results">
      <Button size="sm" disabled={page === 0 || busy} onClick={() => onPage(page - 1)}>
        Previous
      </Button>
      <span className="sh-num">
        Page {page + 1} of {pages}
      </span>
      <Button size="sm" disabled={page >= pages - 1 || busy} onClick={() => onPage(page + 1)}>
        Next
      </Button>
    </div>
  );
}

/** The rows on screen as a file. Each file counts against the free allowance; printing does not. */
function Exports({
  stocks,
  attempt,
  children,
}: {
  stocks: ScreenerStock[];
  attempt: () => boolean;
  children: ReactNode;
}) {
  const save = (write: (name: string) => void) => {
    if (attempt()) write(`screener-${new Date().toISOString().slice(0, 10)}`);
  };
  return (
    <div className="sh-scr-export" role="group" aria-label="Export the rows on this page">
      <Button
        size="sm"
        icon="download"
        onClick={() =>
          save((name) => downloadCSV(screenerRowsToPlain(stocks), `${name}.csv`, SCREENER_CSV_HEADERS))
        }
      >
        CSV
      </Button>
      <Button size="sm" onClick={() => save((name) => downloadJSON(stocks, `${name}.json`))}>
        JSON
      </Button>
      <Button size="sm" onClick={() => save((name) => downloadYAML(stocks, `${name}.yaml`))}>
        YAML
      </Button>
      <Button size="sm" onClick={() => window.print()}>
        Print or PDF
      </Button>
      {children}
    </div>
  );
}

function Industries({
  chosen,
  onChange,
}: {
  chosen: string[];
  onChange: (industries: string[]) => void;
}) {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  return (
    <>
      <ul className="sh-scr-industries">
        {getKnownIndustries().map((industry) => (
          <li key={industry}>
            <label>
              <input
                type="checkbox"
                checked={chosen.some((item) => same(item, industry))}
                onChange={(event) =>
                  onChange(
                    event.currentTarget.checked
                      ? [...chosen, industry]
                      : chosen.filter((item) => !same(item, industry)),
                  )
                }
              />
              <SectorIcon industry={industry} size={20} />
              {industry}
            </label>
          </li>
        ))}
      </ul>
      {chosen.length > 0 && (
        <Button size="sm" variant="ghost" onClick={() => onChange([])}>
          Clear industries
        </Button>
      )}
    </>
  );
}
