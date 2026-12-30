"use client";

import { useId } from "react";
import { useSparklineData } from "~/@/hooks/use-sparkline-data";
import { INDUSTRIES, MARKET_CAP_RANGES } from "~/@/components/search/filter-options";
import { industryLabel } from "~/@/lib/industry-placeholder";
import type { StockSearchResult } from "~/@/lib/stock-data-service";
import { formatMarketCap } from "~/app/stocks/format";
import { useStockSearch } from "~/app/stocks/use-stock-search";
import { fixed } from "../format";
import { FilterChips } from "../page/tool";
import { StockCell } from "../page/stock-cell";
import { Button, Delta, Icon } from "../primitives";

type Popular = readonly { code: string; name: string; sector?: string }[];

function PopularStocks({ popular }: { popular: Popular }) {
  return (
    <div className="sh-stockfind-popular">
      <h2>Popular stocks</h2>
      <ul>
        {popular.map(({ code, name, sector }) => (
          <li key={code}>
            <StockCell code={code} name={sector ? `${name}, ${sector}` : name} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What is there before the search is: as tall as it, so the companies below do not jump down. */
export function StockSearchWait({ popular }: { popular: Popular }) {
  return (
    <section className="sh-section" aria-label="Stock search" aria-busy>
      <div className="sh-stockfind-wait" />
      <PopularStocks popular={popular} />
    </section>
  );
}

/** Finds a stock by code, name or industry, narrowed by industry and size. The rules are /stocks' own. */
export function StockSearch({ popular }: { popular: Popular }) {
  const id = useId();
  const {
    filters,
    updateFilter,
    clearFilters,
    searchQuery,
    searchResults,
    isSearching,
    failed,
    retry,
    handleSearchChange,
    handleClearSearch,
  } = useStockSearch();
  const size = MARKET_CAP_RANGES.find(({ value }) => value === filters.marketCap);
  const chips = [
    ...(filters.industry
      ? [{ key: "industry", label: "Industry", value: filters.industry, onRemove: () => updateFilter("industry", null) }]
      : []),
    ...(filters.marketCap
      ? [
          {
            key: "size",
            label: "Size",
            value: size?.label ?? filters.marketCap,
            onRemove: () => updateFilter("marketCap", null),
          },
        ]
      : []),
    ...filters.tags.map((tag) => ({
      key: `tag-${tag}`,
      label: "Tag",
      value: tag,
      onRemove: () => updateFilter("tags", filters.tags.filter((other) => other !== tag)),
    })),
  ];
  const asked = searchQuery.trim().length >= 2;
  const moved = (test: (change: number) => boolean) =>
    searchResults.filter(({ priceChange }) => priceChange && test(priceChange)).length;

  return (
    <section className="sh-section" aria-label="Stock search">
      <div className="sh-stockfind">
        <label className="sh-search sh-search--lg">
          <Icon name="search" size={22} />
          <input
            type="search"
            aria-label="Search ASX stocks"
            placeholder="Code, company or industry"
            autoComplete="off"
            spellCheck={false}
            value={searchQuery}
            onChange={(event) => handleSearchChange(event.currentTarget.value)}
          />
          {searchQuery && (
            <Button variant="ghost" size="sm" icon="close" aria-label="Clear search" onClick={handleClearSearch} />
          )}
        </label>
        <div className="sh-field">
          <label className="sh-visually-hidden" htmlFor={`${id}-industry`}>
            Industry
          </label>
          <select
            id={`${id}-industry`}
            className="sh-input"
            value={filters.industry ?? "all"}
            onChange={({ currentTarget: { value } }) =>
              updateFilter("industry", value === "all" ? null : value)
            }
          >
            <option value="all">All industries</option>
            {INDUSTRIES.map((industry) => (
              <option key={industry}>{industry}</option>
            ))}
          </select>
        </div>
        <div className="sh-field">
          <label className="sh-visually-hidden" htmlFor={`${id}-size`}>
            Company size
          </label>
          <select
            id={`${id}-size`}
            className="sh-input"
            value={filters.marketCap ?? "all"}
            onChange={({ currentTarget: { value } }) =>
              updateFilter("marketCap", value === "all" ? null : value)
            }
          >
            <option value="all">Any size</option>
            {MARKET_CAP_RANGES.map(({ value, label, sublabel }) => (
              <option key={value} value={value}>
                {label} ({sublabel})
              </option>
            ))}
          </select>
        </div>
      </div>

      {chips.length > 0 && (
        <div className="sh-tool-bar">
          <FilterChips items={chips} countLabel="stocks" />
          <Button size="sm" variant="ghost" onClick={clearFilters}>
            Clear all
          </Button>
        </div>
      )}

      {!searchQuery && !isSearching && searchResults.length === 0 && (
        <PopularStocks popular={popular} />
      )}

      <p className="sh-visually-hidden" role="status">
        {isSearching ? "Searching" : failed ? "The search did not answer" : asked ? `${searchResults.length} stocks found` : ""}
      </p>

      {!isSearching && searchResults.length > 0 && (
        <p className="sh-section-sub">
          <b className="sh-num">{searchResults.length}</b>{" "}
          {searchResults.length === 1 ? "result" : "results"} for “{searchQuery}”:{" "}
          <span className="sh-num">{moved((change) => change > 0)}</span> up in price,{" "}
          <span className="sh-num">{moved((change) => change < 0)}</span> down.
        </p>
      )}

      {(isSearching || searchResults.length > 0) && (
        <div className={`sh-table-wrap${isSearching ? " is-stale" : ""}`} aria-busy={isSearching}>
          <table className="sh-table">
            <caption>The price line covers 3 months. A dash means there is no figure.</caption>
            <thead>
              <tr>
                <th scope="col">Stock</th>
                <th scope="col" className="is-wide">
                  Industry
                </th>
                <th scope="col" className="is-num">
                  Short
                </th>
                <th scope="col" className="is-num is-wide">
                  Market cap
                </th>
                <th scope="col" className="is-num">
                  Price
                </th>
                <th scope="col" className="is-num is-wide">
                  Price, 3 months
                </th>
              </tr>
            </thead>
            <tbody>
              {searchResults.map((stock) => (
                <Result key={stock.product_code} stock={stock} />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {failed && (
        <div className="sh-empty" role="alert">
          <h2>The search did not answer</h2>
          <p>Your search is still in the box.</p>
          <Button size="sm" onClick={retry}>
            Try again
          </Button>
        </div>
      )}

      {asked && !isSearching && !failed && searchResults.length === 0 && (
        <div className="sh-empty">
          <h2>No stocks found</h2>
          <p>Try a different stock code or company name, or adjust your filters.</p>
        </div>
      )}
    </section>
  );
}

function Result({ stock }: { stock: StockSearchResult }) {
  const { data } = useSparklineData(stock.product_code);
  const tags = stock.tags ?? [];
  return (
    <tr>
      <th scope="row">
        <StockCell code={stock.product_code} name={stock.companyName ?? stock.name} />
      </th>
      <td className="is-wide">
        {industryLabel(stock.industry) || "–"}
        {tags.length > 0 && (
          <span className="sh-stockfind-tags">
            {tags.slice(0, 4).join(", ")}
            {tags.length > 4 && `, and ${tags.length - 4} more`}
          </span>
        )}
      </td>
      <td className="is-num">{fixed(stock.percentage_shorted, 2)}%</td>
      <td className="is-num is-wide">{formatMarketCap(stock.marketCap ?? 0) || "–"}</td>
      <td className="is-num">
        {stock.currentPrice === undefined ? "–" : `$${stock.currentPrice.toFixed(2)}`}
        {stock.priceChange !== undefined && (
          <>
            {" "}
            <Delta value={stock.priceChange} unit="%" of="price" />
          </>
        )}
      </td>
      <td className="is-num is-wide">
        <PriceLine code={stock.product_code} values={data?.map(({ value }) => value) ?? []} />
      </td>
    </tr>
  );
}

/** A price's own line: green when it ends above where it began, which `Sparkline` keeps for shorts. */
function PriceLine({ code, values }: { code: string; values: readonly number[] }) {
  const last = values.length - 1;
  if (last < 1) return <span className="sh-muted">–</span>;
  const low = Math.min(...values);
  const span = Math.max(...values) - low || 1;
  const path = values
    .map((value, index) => {
      const x = (2 + (index * 92) / last).toFixed(1);
      const y = (25 - ((value - low) / span) * 22).toFixed(1);
      return `${index ? "L" : "M"}${x} ${y}`;
    })
    .join("");
  const up = values[last]! >= values[0]!;
  return (
    <svg
      className={`sh-spark sh-spark--${up ? "gain" : "loss"}`}
      width={96}
      height={28}
      viewBox="0 0 96 28"
      role="img"
      aria-label={`${code} share price over 3 months, from $${values[0]!.toFixed(2)} to $${values[last]!.toFixed(2)}`}
    >
      <path className="sh-spark-line" d={path} />
    </svg>
  );
}
