"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import Image from "next/image";
import Link from "next/link";
import { Search, X, LoaderCircle, TrendingDown, ArrowRight, LogIn } from "lucide-react";
import { cn } from "~/@/lib/utils";
import { normalizedLogoUrl } from "~/@/lib/logo";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { useTypedSearch } from "~/@/hooks/use-typed-search";
import { useClickOutside } from "~/@/hooks/use-click-outside";

interface StockResult {
  productCode: string;
  name: string;
  percentageShorted: number;
  industry?: string;
  logoUrl?: string;
}

interface BackendStock {
  productCode: string;
  name: string;
  percentageShorted?: number;
  industry?: string;
  logoUrl?: string;
}

interface BackendResponse {
  stocks?: BackendStock[];
}

interface LocalStock {
  code: string;
  name: string;
}

interface LocalResponse {
  results?: LocalStock[];
}

/**
 * Fetch search results using plain fetch to avoid Connect-RPC SSR import issues.
 * Asks the backend's Connect-RPC endpoint (JSON transport). When that fails, the
 * local route's short list of large companies still finds those; when it has
 * none either, this rejects, since no answer is not "no such stock".
 */
async function fetchSearchResults(
  query: string,
  limit = 8
): Promise<StockResult[]> {
  if (!query.trim()) return [];

  // Use relative URL so requests go through Next.js rewrites (avoids CORS)
  try {
    const res = await fetch(
      `/shorts.v1alpha1.ShortedStocksService/SearchStocks`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: query.trim(),
          limit,
          includeDetails: false,
        }),
      }
    );

    if (res.ok) {
      const data = (await res.json()) as BackendResponse;
      return (data.stocks ?? []).map((s) => ({
        productCode: s.productCode,
        name: s.name,
        percentageShorted: s.percentageShorted ?? 0,
        industry: industryLabel(s.industry),
        logoUrl: s.logoUrl,
      }));
    }
  } catch {
    // Fall through to local API
  }

  // Fallback: use the local Next.js API route
  try {
    const res = await fetch(
      `/api/search/stocks?q=${encodeURIComponent(query)}`
    );
    if (res.ok) {
      const data = (await res.json()) as LocalResponse;
      if (data.results?.length) {
        return data.results.map((s) => ({
          productCode: s.code,
          name: s.name,
          percentageShorted: 0,
          industry: undefined,
        }));
      }
    }
  } catch {
    // ignore
  }

  throw new Error("The stock search did not answer");
}

export function NavSearchInput() {
  const { data: session, status: authStatus } = useSession();
  const isAuthenticated = !!session;
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [activeIndustry, setActiveIndustry] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const mobileInputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const {
    matches: found,
    isSearching: loading,
    answered,
    failed,
    retry,
  } = useTypedSearch(isAuthenticated ? query : "", fetchSearchResults);
  // The keys move through what is shown, so the industry is left out here.
  const industry = found.some((r) => r.industry === activeIndustry) ? activeIndustry : null;
  const results = industry ? found.filter((r) => r.industry === industry) : found;

  // All hooks must be called before any early returns (React rules of hooks)

  // Cmd+K / Ctrl+K shortcut
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        if (window.innerWidth < 768) {
          setIsMobileOpen(true);
          if (isAuthenticated) {
            setTimeout(() => mobileInputRef.current?.focus(), 50);
          }
        } else {
          if (isAuthenticated) {
            inputRef.current?.focus();
          }
          setIsOpen(true);
        }
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [isAuthenticated]);

  // Click outside to close
  useClickOutside(containerRef, useCallback(() => setIsOpen(false), []));

  // If not authenticated, render an interactive search splash
  if (authStatus !== "loading" && !isAuthenticated) {
    return (
      <div ref={containerRef} className="relative">
        {/* Desktop: clickable search bar that opens a splash dropdown */}
        <button
          type="button"
          onClick={() => setIsOpen((v) => !v)}
          className={cn(
            "hidden md:flex items-center gap-2.5 h-9 rounded-lg px-3 pr-4",
            "bg-muted/30 border border-border/40",
            "hover:bg-muted/50 hover:border-primary/30",
            "transition-colors duration-200 ease-out group cursor-pointer",
            "w-[220px]"
          )}
        >
          <Image
            src="/search.png"
            alt="Search"
            width={27}
            height={18}
            className="shrink-0 opacity-70 group-hover:opacity-100 transition-opacity"
          />
          <span className="text-xs text-muted-foreground group-hover:text-foreground transition-colors truncate">
            Search stocks...
          </span>
          <kbd className="ml-auto px-1.5 py-0.5 text-[10px] font-mono font-medium text-muted-foreground bg-muted/50 rounded border border-border/50">
            ⌘K
          </kbd>
        </button>

        {/* Desktop: splash dropdown */}
        {isOpen && (
          <div
            className={cn(
              "hidden md:block",
              "absolute z-[60] right-0 mt-2 w-[320px]",
              "rounded-xl border border-border/50 bg-popover/95 backdrop-blur-xl",
              "shadow-2xl shadow-black/20",
              "overflow-hidden",
              "animate-in fade-in-0 zoom-in-95 slide-in-from-top-2 duration-200"
            )}
          >
            <div className="flex flex-col items-center px-6 py-8 text-center">
              <Image
                src="/search.png"
                alt="Search stocks"
                width={96}
                height={64}
                className="mb-4 opacity-80"
              />
              <h3 className="text-sm font-semibold mb-1">Search ASX Stocks</h3>
              <p className="text-xs text-muted-foreground mb-5">
                Sign in to search across all ASX-listed companies, track short positions, and more.
              </p>
              <Link
                href="/signin"
                prefetch={false}
                className={cn(
                  "inline-flex items-center justify-center gap-2 w-full",
                  "h-9 rounded-lg px-4 text-sm font-medium",
                  "bg-primary text-primary-foreground",
                  "hover:bg-primary/90 transition-colors"
                )}
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign in to search stocks
              </Link>
            </div>
          </div>
        )}

        {/* Mobile: search icon trigger */}
        <div className="md:hidden">
          <button
            type="button"
            className={cn(
              "flex items-center justify-center h-9 w-9 rounded-lg",
              "text-muted-foreground hover:text-foreground hover:bg-muted/50",
              "transition-colors active:scale-95"
            )}
            onClick={() => setIsMobileOpen(true)}
            aria-label="Search stocks"
          >
            <Image
              src="/search.png"
              alt="Search"
              width={18}
              height={12}
              className="opacity-70"
            />
          </button>
        </div>

        {/* Mobile: fullscreen splash overlay */}
        {isMobileOpen && (
          <div className="md:hidden fixed inset-0 z-[60] animate-in fade-in-0 duration-150">
            {/* Backdrop */}
            <div
              role="button"
              tabIndex={-1}
              className="absolute inset-0 bg-background/80 backdrop-blur-sm"
              onClick={() => setIsMobileOpen(false)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setIsMobileOpen(false);
              }}
              aria-label="Close search overlay"
            />

            {/* Splash content */}
            <div className="relative z-10 p-3 bg-background border-b border-border/50 animate-in slide-in-from-top-2 duration-200">
              <div className="flex items-center justify-between mb-4">
                <span className="text-sm font-medium">Search Stocks</span>
                <button
                  type="button"
                  onClick={() => setIsMobileOpen(false)}
                  className="text-muted-foreground hover:text-foreground transition-colors"
                  aria-label="Close"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex flex-col items-center py-6 text-center">
                <Image
                  src="/search.png"
                  alt="Search stocks"
                  width={96}
                  height={64}
                  className="mb-4 opacity-80"
                />
                <h3 className="text-sm font-semibold mb-1">Search ASX Stocks</h3>
                <p className="text-xs text-muted-foreground mb-5">
                  Sign in to search across all ASX-listed companies and track short positions.
                </p>
                <Link
                  href="/signin"
                  prefetch={false}
                  className={cn(
                    "inline-flex items-center justify-center gap-2 w-full",
                    "h-10 rounded-lg px-4 text-sm font-medium",
                    "bg-primary text-primary-foreground",
                    "hover:bg-primary/90 transition-colors"
                  )}
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Sign in to search stocks
                </Link>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  const handleSelect = (stock: StockResult) => {
    router.push(`/shorts/${stock.productCode}`);
    reset();
  };

  const reset = () => {
    setQuery("");
    setIsOpen(false);
    setIsMobileOpen(false);
    setSelectedIndex(-1);
    setActiveIndustry(null);
    inputRef.current?.blur();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setSelectedIndex((prev) => Math.min(prev + 1, results.length - 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        setSelectedIndex((prev) => Math.max(prev - 1, -1));
        break;
      case "Enter":
        e.preventDefault();
        if (selectedIndex >= 0 && selectedIndex < results.length) {
          handleSelect(results[selectedIndex]!);
        } else if (query.length >= 2 && query.length <= 4) {
          router.push(`/shorts/${query.toUpperCase()}`);
          reset();
        } else if (query.trim()) {
          // A name: its first match, or the full list when there is no answer yet.
          const first = answered ? results[0] : undefined;
          if (first) handleSelect(first);
          else {
            router.push(`/search?q=${encodeURIComponent(query.trim())}`);
            reset();
          }
        }
        break;
      case "Escape":
        reset();
        break;
    }
  };

  const shortPercentColor = (pct: number) => {
    if (pct >= 10) return "text-red-700 bg-red-50 border-red-200 dark:text-red-400 dark:bg-red-950/30 dark:border-red-900/50";
    if (pct >= 5) return "text-orange-700 bg-orange-50 border-orange-200 dark:text-orange-400 dark:bg-orange-950/30 dark:border-orange-900/50";
    return "text-muted-foreground bg-muted/50 border-border/50";
  };

  const showDropdown =
    isOpen && query.length >= 1 && (results.length > 0 || loading || query.length >= 2);
  const showMobileDropdown =
    isMobileOpen && query.length >= 1 && (results.length > 0 || loading || query.length >= 2);

  return (
    <div ref={containerRef} className="relative">
      {/* ─── Desktop: inline search input ─── */}
      <div className="relative group hidden md:block">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none transition-colors duration-200 group-focus-within:text-primary" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value.toUpperCase());
            setSelectedIndex(-1);
            setIsOpen(true);
          }}
          onFocus={() => {
            if (query) setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Search stocks..."
          autoComplete="off"
          spellCheck={false}
          className={cn(
            "h-9 rounded-lg pl-9 pr-16 text-sm",
            "bg-muted/30 border border-border/40",
            "placeholder:text-muted-foreground",
            "focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary/40 focus:bg-background/80",
            "transition-[width,background-color,border-color,box-shadow] duration-200 ease-out",
            "w-[200px] focus:w-[280px]"
          )}
        />
        {/* ⌘K badge */}
        {!query && (
          <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5 pointer-events-none transition-opacity group-focus-within:opacity-0">
            <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-medium text-muted-foreground bg-muted/50 rounded border border-border/50">
              ⌘K
            </kbd>
          </div>
        )}
        {/* Clear / Loading indicator */}
        {query && (
          <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex">
            {loading ? (
              <LoaderCircle className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
            ) : (
              <button
                type="button"
                onClick={reset}
                className="text-muted-foreground hover:text-foreground transition-colors"
                aria-label="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* ─── Desktop: results dropdown ─── */}
      {showDropdown && (
        <div
          className={cn(
            "hidden md:block",
            "absolute z-[60] right-0 mt-2 w-[360px]",
            "rounded-xl border border-border/50 bg-popover/95 backdrop-blur-xl",
            "shadow-2xl shadow-black/20",
            "overflow-hidden",
            "animate-in fade-in-0 zoom-in-95 slide-in-from-top-2 duration-200"
          )}
        >
          <ResultsContent
            results={results}
            found={found}
            failed={failed}
            onRetry={retry}
            loading={loading}
            query={query}
            selectedIndex={selectedIndex}
            onHighlight={setSelectedIndex}
            onSelect={handleSelect}
            onNavigateDirect={() => {
              router.push(`/shorts/${query.toUpperCase()}`);
              reset();
            }}
            shortPercentColor={shortPercentColor}
            activeIndustry={industry}
            onIndustryFilter={(next) => {
              setActiveIndustry(next);
              setSelectedIndex(-1);
            }}
          />
        </div>
      )}

      {/* ─── Mobile: search icon trigger ─── */}
      {/* Wrapper div handles responsive visibility (md:hidden) separately from
          button layout (flex) to avoid display property conflicts */}
      <div className="md:hidden">
        <button
          type="button"
          className={cn(
            "flex items-center justify-center h-9 w-9 rounded-lg",
            "text-muted-foreground hover:text-foreground hover:bg-muted/50",
            "transition-colors active:scale-95"
          )}
          onClick={() => {
            setIsMobileOpen(true);
            setTimeout(() => mobileInputRef.current?.focus(), 50);
          }}
          aria-label="Search stocks"
        >
          <Search className="h-4 w-4" />
        </button>
      </div>

      {/* ─── Mobile: full-screen search overlay ─── */}
      {isMobileOpen && (
        <div className="md:hidden fixed inset-0 z-[60] animate-in fade-in-0 duration-150">
          {/* Backdrop */}
          <div
            role="button"
            tabIndex={-1}
            className="absolute inset-0 bg-background/80 backdrop-blur-sm"
            onClick={reset}
            onKeyDown={(e) => {
              if (e.key === "Escape") reset();
            }}
            aria-label="Close search overlay"
          />

          {/* Search bar */}
          <div className="relative z-10 p-3 bg-background border-b border-border/50 animate-in slide-in-from-top-2 duration-200">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
              <input
                ref={mobileInputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value.toUpperCase());
                  setSelectedIndex(-1);
                }}
                onKeyDown={handleKeyDown}
                placeholder="Search ASX stocks..."
                autoComplete="off"
                spellCheck={false}
                className={cn(
                  "w-full h-11 rounded-xl pl-10 pr-10 text-sm",
                  "bg-muted/30 border border-border/50",
                  "placeholder:text-muted-foreground",
                  "focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary/40"
                )}
              />
              <button
                type="button"
                onClick={reset}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                aria-label="Close search"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Mobile results */}
          {showMobileDropdown && (
            <div className="relative z-10 mx-3 mt-2 rounded-xl border border-border/50 bg-popover/95 backdrop-blur-xl shadow-2xl overflow-hidden animate-in fade-in-0 slide-in-from-top-1 duration-200">
              <ResultsContent
                results={results}
            found={found}
            failed={failed}
            onRetry={retry}
                loading={loading}
                query={query}
                selectedIndex={selectedIndex}
                onHighlight={setSelectedIndex}
                onSelect={handleSelect}
                onNavigateDirect={() => {
                  router.push(`/shorts/${query.toUpperCase()}`);
                  reset();
                }}
                shortPercentColor={shortPercentColor}
                activeIndustry={industry}
                onIndustryFilter={(next) => {
              setActiveIndustry(next);
              setSelectedIndex(-1);
            }}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Shared results content used by both desktop dropdown and mobile overlay */
function ResultsContent({
  results,
  found,
  failed,
  onRetry,
  loading,
  query,
  selectedIndex,
  onHighlight,
  onSelect,
  onNavigateDirect,
  shortPercentColor,
  activeIndustry,
  onIndustryFilter,
}: {
  /** The matches in the industry that is picked. */
  results: readonly StockResult[];
  /** All matches. */
  found: readonly StockResult[];
  failed: boolean;
  onRetry: () => void;
  loading: boolean;
  query: string;
  selectedIndex: number;
  onHighlight: (i: number) => void;
  onSelect: (stock: StockResult) => void;
  onNavigateDirect: () => void;
  shortPercentColor: (pct: number) => string;
  activeIndustry: string | null;
  onIndustryFilter: (industry: string | null) => void;
}) {
  const [imgErrors, setImgErrors] = useState<Set<string>>(new Set());

  // Compute unique industries from results (for filter chips)
  const industries = Array.from(
    new Set(found.map((r) => r.industry).filter(Boolean))
  ).slice(0, 5); // Show max 5 industry chips

  if (loading && results.length === 0) {
    return (
      <div className="flex items-center justify-center py-8 gap-2.5 text-muted-foreground">
        <LoaderCircle className="h-4 w-4 animate-spin" />
        <span className="text-sm">Searching...</span>
      </div>
    );
  }

  if (failed || (results.length === 0 && query.length >= 2)) {
    return (
      <div className="flex flex-col items-center justify-center py-8 gap-2">
        <TrendingDown className="h-5 w-5 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">
          {failed ? "The search did not answer." : <>No stocks found for &ldquo;{query}&rdquo;</>}
        </p>
        {failed && (
          <button
            type="button"
            onClick={onRetry}
            className="text-xs text-primary hover:text-primary/80 hover:underline underline-offset-2 transition-colors"
          >
            Try again
          </button>
        )}
        {query.length >= 2 && query.length <= 4 && (
          <button
            type="button"
            onClick={onNavigateDirect}
            className="text-xs text-primary hover:text-primary/80 hover:underline underline-offset-2 mt-1 transition-colors"
          >
            Try viewing {query.toUpperCase()} directly &rarr;
          </button>
        )}
      </div>
    );
  }

  if (results.length === 0) return null;

  return (
    <>
      {/* Industry filter chips — shown when 2+ industries in results */}
      {industries.length >= 2 && (
        <div className="flex items-center gap-1.5 px-3 py-2 border-b border-border/30 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => onIndustryFilter(null)}
            className={cn(
              "flex-shrink-0 text-[10px] font-medium px-2 py-1 rounded-full border transition-colors",
              activeIndustry === null
                ? "bg-primary/15 text-primary border-primary/30"
                : "bg-muted/30 text-muted-foreground border-border/30 hover:bg-muted/50"
            )}
          >
            All
          </button>
          {industries.map((ind) => (
            <button
              type="button"
              key={ind}
              onClick={() =>
                onIndustryFilter(activeIndustry === ind ? null : ind!)
              }
              className={cn(
                "flex-shrink-0 text-[10px] font-medium px-2 py-1 rounded-full border transition-colors truncate max-w-[120px]",
                activeIndustry === ind
                  ? "bg-primary/15 text-primary border-primary/30"
                  : "bg-muted/30 text-muted-foreground border-border/30 hover:bg-muted/50"
              )}
            >
              {ind}
            </button>
          ))}
        </div>
      )}

      <ul
        className="max-h-[340px] overflow-auto py-1"
        role="listbox"
        aria-label="Stock search results"
      >
        {results.map((stock, index) => (
          <li
            key={stock.productCode}
            role="option"
            aria-selected={selectedIndex === index}
            tabIndex={0}
            onClick={() => onSelect(stock)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelect(stock);
              }
            }}
            onMouseEnter={() => onHighlight(index)}
            className={cn(
              "relative flex items-center gap-3 px-3 py-2.5 cursor-pointer transition-colors duration-150 ease-out",
              selectedIndex === index
                ? "bg-accent/80"
                : "hover:bg-accent/40"
            )}
          >
            {/* Stock logo or code chip */}
            {stock.logoUrl && !imgErrors.has(stock.productCode) ? (
              <div className="flex-shrink-0 w-[52px] h-8 rounded-md bg-background border border-border/30 flex items-center justify-center overflow-hidden">
                <img
                  src={normalizedLogoUrl(stock.productCode)}
                  alt={stock.productCode}
                  className="h-7 w-7 object-contain"
                  onError={() =>
                    setImgErrors((prev) => new Set(prev).add(stock.productCode))
                  }
                />
              </div>
            ) : (
              <div className="flex-shrink-0 w-[52px] h-8 rounded-md bg-primary/10 border border-primary/20 flex items-center justify-center">
                <span className="text-xs font-bold tracking-wide text-primary">
                  {stock.productCode}
                </span>
              </div>
            )}

            {/* Name + industry */}
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate leading-tight">
                {stock.name}
              </p>
              {stock.industry && (
                <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                  {stock.industry}
                </p>
              )}
            </div>

            {/* Short percentage badge */}
            {stock.percentageShorted > 0 && (
              <span
                className={cn(
                  "flex-shrink-0 text-[11px] font-semibold tabular-nums px-2 py-0.5 rounded-full border",
                  shortPercentColor(stock.percentageShorted)
                )}
              >
                {stock.percentageShorted.toFixed(1)}%
              </span>
            )}

            {/* Arrow indicator on selected */}
            <ArrowRight
              className={cn(
                "flex-shrink-0 h-3.5 w-3.5 transition-[opacity,transform] duration-150 ease-out",
                selectedIndex === index
                  ? "opacity-100 text-muted-foreground translate-x-0"
                  : "opacity-0 -translate-x-1"
              )}
            />
          </li>
        ))}
      </ul>

      {/* Footer with keyboard hints */}
      <div className="flex items-center justify-between px-3 py-2 border-t border-border/30 bg-muted/10">
        <span className="text-[10px] text-muted-foreground tabular-nums">
          {results.length} result{results.length !== 1 ? "s" : ""}
          {activeIndustry && ` in ${activeIndustry}`}
        </span>
        <div className="hidden sm:flex items-center gap-2.5 text-[10px] text-muted-foreground">
          <span className="flex items-center gap-1">
            <kbd className="px-1 py-0.5 rounded bg-muted/40 font-mono border border-border/30 text-[9px]">
              ↑↓
            </kbd>
            navigate
          </span>
          <span className="flex items-center gap-1">
            <kbd className="px-1 py-0.5 rounded bg-muted/40 font-mono border border-border/30 text-[9px]">
              ↵
            </kbd>
            select
          </span>
          <span className="flex items-center gap-1">
            <kbd className="px-1 py-0.5 rounded bg-muted/40 font-mono border border-border/30 text-[9px]">
              esc
            </kbd>
            close
          </span>
        </div>
      </div>
    </>
  );
}
