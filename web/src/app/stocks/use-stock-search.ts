"use client";

import { useState, useCallback, useRef, useEffect } from "react";
import {
  searchStocksEnriched,
  type StockSearchResult,
} from "~/@/lib/stock-data-service";
import { useSearchFilters, type StockSearchFilters } from "~/@/lib/use-search-filters";

/** The stock search behind /stocks: what is typed, the filters in the address, and the matches. */
export function useStockSearch() {
  const { filters, updateFilter, clearFilters } = useSearchFilters();
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<StockSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  // Debounced search
  const searchDebounceTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Search stocks using enriched API
  const searchStocksAPI = useCallback(async (query: string, filtersOverride?: StockSearchFilters) => {
    if (!query.trim() || query.trim().length < 2) {
      setSearchResults([]);
      return;
    }

    setIsSearching(true);

    try {
      const activeFilters = filtersOverride ?? filters;
      const results = await searchStocksEnriched(query.trim(), activeFilters, 10);
      setSearchResults(results);
    } catch (error) {
      console.error("Failed to search stocks:", error);
      setSearchResults([]);
    } finally {
      setIsSearching(false);
    }
  }, [filters]);

  // Re-run search when filters change
  useEffect(() => {
    if (searchQuery.trim().length >= 2) {
      void searchStocksAPI(searchQuery);
    }
  }, [filters, searchStocksAPI]);

  // Handle search input change with debouncing
  const handleSearchChange = (value: string) => {
    setSearchQuery(value);

    // Clear existing timeout
    if (searchDebounceTimeoutRef.current) {
      clearTimeout(searchDebounceTimeoutRef.current);
    }

    // Set new timeout for debounced search
    if (value.trim().length >= 2) {
      searchDebounceTimeoutRef.current = setTimeout(() => {
        void searchStocksAPI(value);
      }, 300);
    } else {
      setSearchResults([]);
    }
  };

  // Clear search
  const handleClearSearch = () => {
    setSearchQuery("");
    setSearchResults([]);
  };

  return {
    filters,
    updateFilter,
    clearFilters,
    searchQuery,
    searchResults,
    isSearching,
    handleSearchChange,
    handleClearSearch,
  };
}
