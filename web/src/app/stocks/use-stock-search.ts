"use client";

import { useState } from "react";
import { useTypedSearch } from "~/@/hooks/use-typed-search";
import { searchStocksEnriched } from "~/@/lib/stock-data-service";
import { useSearchFilters } from "~/@/lib/use-search-filters";

/** The stock search behind /stocks: what is typed, the filters in the address, and the matches. */
export function useStockSearch() {
  const { filters, updateFilter, clearFilters } = useSearchFilters();
  const [searchQuery, setSearchQuery] = useState("");
  const { matches, isSearching, failed, retry } = useTypedSearch(
    searchQuery,
    (text) => searchStocksEnriched(text, filters, 10),
    { minLength: 2, narrow: JSON.stringify(filters) },
  );

  return {
    filters,
    updateFilter,
    clearFilters,
    searchQuery,
    searchResults: matches,
    isSearching,
    /** The search did not answer. That is not "no stocks found". */
    failed,
    retry,
    handleSearchChange: setSearchQuery,
    handleClearSearch: () => setSearchQuery(""),
  };
}
