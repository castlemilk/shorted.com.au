"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import Link from "next/link";
import { Search, X, LoaderCircle, TrendingDown, ArrowRight, LogIn } from "lucide-react";
import { cn } from "~/@/lib/utils";
import { normalizedLogoUrl } from "~/@/lib/logo";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { useClickOutside } from "~/@/hooks/use-click-outside";

interface StockResult {
  productCode: string;
  name: string;
  /** null when the source did not supply it: shown as nothing, never 0. */
  percentageShorted: number | null;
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
 * Tries the backend Connect-RPC endpoint first (JSON transport), falls back to local API route.
 */
async function fetchSearchResults(query: string, limit = 8): Promise<StockResult[]> {
  if (!query.trim()) return [];

  // Use relative URL so requests go through Next.js rewrites (avoids CORS)
  try {
    const res = await fetch(`/shorts.v1alpha1.ShortedStocksService/SearchStocks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: query.trim(), limit, includeDetails: false }),
    });

    if (res.ok) {
      const data = (await res.json()) as BackendResponse;
      if (data.stocks?.length) {
        return data.stocks.map((s) => ({
          productCode: s.productCode,
          name: s.name,
          percentageShorted: typeof s.percentageShorted === "number" ? s.percentageShorted : null,
          industry: industryLabel(s.industry),
          logoUrl: s.logoUrl,
        }));
      }
    }
  } catch {
    // Fall through to local API
  }

  // Fallback: use the local Next.js API route
  try {
    const res = await fetch(`/api/search/stocks?q=${encodeURIComponent(query)}`);
    if (res.ok) {
      const data = (await res.json()) as LocalResponse;
      return (data.results ?? []).map((s) => ({
        productCode: s.code,
        name: s.name,
        percentageShorted: null,
        industry: undefined,
      }));
    }
  } catch {
    // ignore
  }

  return [];
}

/**
 * Whether `el` is laid out. The search sits in a wrapper that is display:none
 * below the width that shows it, and a hidden field must not take Cmd/Ctrl+K
 * from the browser.
 */
function isShown(el: Element | null): boolean {
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (getComputedStyle(node).display === "none") return false;
  }
  return el !== null;
}

/** The field's shell: the design's search field, a pill in the header. */
const fieldShell =
  "flex h-10 w-[220px] items-center gap-2 rounded-full border border-border bg-sunken pl-3 pr-2 text-muted-foreground transition-[border-color,box-shadow,width] duration-fast ease-out hover:border-border-strong";

const panelShell =
  "absolute right-0 top-full z-[60] mt-2 overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-pop animate-in fade-in-0 slide-in-from-top-2 duration-200 motion-reduce:animate-none";

const kbdClass =
  "shrink-0 rounded-sm border border-border px-1.5 py-0.5 font-mono text-[11px] font-medium leading-none text-muted-foreground";

/**
 * The header's stock search. Signed in it searches as you type; signed out it
 * opens a short panel that asks the visitor to sign in. Cmd/Ctrl+K focuses it
 * while it is on screen, and only then.
 */
export function NavSearchInput() {
  const { data: session, status: authStatus } = useSession();
  const isAuthenticated = !!session;
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<StockResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [activeIndustry, setActiveIndustry] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const splashRef = useRef<HTMLButtonElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  // All hooks must be called before any early returns (React rules of hooks)

  const search = useCallback((q: string) => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (!q.trim()) {
      setResults([]);
      setLoading(false);
      setActiveIndustry(null);
      return;
    }
    setLoading(true);
    debounceRef.current = setTimeout(() => {
      void fetchSearchResults(q).then((r) => {
        setResults(r);
        setSelectedIndex(-1);
        setLoading(false);
      });
    }, 250);
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return;
    search(query);
  }, [query, search, isAuthenticated]);

  // Cmd+K / Ctrl+K, only while the field is on screen.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "k") return;
      if (!isShown(containerRef.current)) return;
      e.preventDefault();
      if (isAuthenticated) {
        inputRef.current?.focus();
      } else {
        splashRef.current?.focus();
      }
      setIsOpen(true);
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [isAuthenticated]);

  useClickOutside(containerRef, useCallback(() => setIsOpen(false), []));

  // Signed out: the field is a button that opens a sign-in prompt.
  if (authStatus !== "loading" && !isAuthenticated) {
    return (
      <div ref={containerRef} className="relative">
        <button
          ref={splashRef}
          type="button"
          aria-expanded={isOpen}
          onClick={() => setIsOpen((v) => !v)}
          className={cn(
            fieldShell,
            "text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          )}
        >
          <Search className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
          <span className="flex-1 truncate text-sm">Search ASX stocks</span>
          <kbd aria-hidden="true" className={kbdClass}>⌘K</kbd>
        </button>

        {isOpen && (
          <div className={cn(panelShell, "w-[320px]")}>
            <div className="flex flex-col items-center px-6 py-7 text-center">
              <span className="mb-4 grid size-12 place-items-center rounded-lg bg-primary-soft text-primary">
                <Search className="h-6 w-6" aria-hidden="true" />
              </span>
              <h3 className="mb-1 font-display text-h3">Search ASX stocks</h3>
              <p className="mb-5 text-sm text-muted-foreground">
                Sign in to search across all ASX-listed companies, track short positions, and more.
              </p>
              <Link
                href="/signin"
                prefetch={false}
                rel="nofollow"
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors duration-fast ease-out hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                <LogIn className="h-4 w-4" aria-hidden="true" />
                Sign in to search stocks
              </Link>
            </div>
          </div>
        )}
      </div>
    );
  }

  const reset = () => {
    setQuery("");
    setResults([]);
    setIsOpen(false);
    setSelectedIndex(-1);
    setActiveIndustry(null);
    inputRef.current?.blur();
  };

  const handleSelect = (stock: StockResult) => {
    router.push(`/shorts/${stock.productCode}`);
    reset();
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
        }
        break;
      case "Escape":
        reset();
        break;
    }
  };

  const showDropdown = isOpen && query.length >= 1 && (results.length > 0 || loading || query.length >= 2);

  return (
    <div ref={containerRef} className="relative">
      <label
        className={cn(
          fieldShell,
          "focus-within:w-[280px] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/25",
        )}
      >
        <Search className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
        <input
          aria-label="Search ASX stocks"
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value.toUpperCase());
            setIsOpen(true);
          }}
          onFocus={() => {
            if (query) setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Search ASX stocks"
          autoComplete="off"
          spellCheck={false}
          role="combobox"
          aria-expanded={showDropdown}
          aria-controls="nav-search-results"
          aria-autocomplete="list"
          className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
        />
        {query ? (
          loading ? (
            <LoaderCircle className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
          ) : (
            <button
              type="button"
              onClick={reset}
              className="shrink-0 rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Clear search"
            >
              <X className="h-4 w-4" />
            </button>
          )
        ) : (
          <kbd aria-hidden="true" className={kbdClass}>⌘K</kbd>
        )}
      </label>

      {showDropdown && (
        <div className={cn(panelShell, "w-[360px]")}>
          <ResultsContent
            results={results}
            loading={loading}
            query={query}
            selectedIndex={selectedIndex}
            onHighlight={setSelectedIndex}
            onSelect={handleSelect}
            onNavigateDirect={() => {
              router.push(`/shorts/${query.toUpperCase()}`);
              reset();
            }}
            activeIndustry={activeIndustry}
            onIndustryFilter={setActiveIndustry}
          />
        </div>
      )}
    </div>
  );
}

const chipClass = (on: boolean) =>
  cn(
    "shrink-0 truncate rounded-full border px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    on
      ? "border-transparent bg-primary-soft text-primary"
      : "border-border text-muted-foreground hover:text-foreground",
  );

function ResultsContent({
  results,
  loading,
  query,
  selectedIndex,
  onHighlight,
  onSelect,
  onNavigateDirect,
  activeIndustry,
  onIndustryFilter,
}: {
  results: StockResult[];
  loading: boolean;
  query: string;
  selectedIndex: number;
  onHighlight: (i: number) => void;
  onSelect: (stock: StockResult) => void;
  onNavigateDirect: () => void;
  activeIndustry: string | null;
  onIndustryFilter: (industry: string | null) => void;
}) {
  const [imgErrors, setImgErrors] = useState<Set<string>>(new Set());

  // Unique industries in the results, for filter chips (at most five).
  const industries = Array.from(new Set(results.map((r) => r.industry).filter(Boolean))).slice(0, 5);

  const filteredResults = activeIndustry ? results.filter((r) => r.industry === activeIndustry) : results;

  if (loading && results.length === 0) {
    return (
      <div className="flex items-center justify-center gap-2.5 py-8 text-muted-foreground">
        <LoaderCircle className="h-4 w-4 animate-spin" />
        <span className="text-sm">Searching...</span>
      </div>
    );
  }

  if (results.length === 0 && query.length >= 2) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-8">
        <TrendingDown className="h-5 w-5 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">No stocks found for &ldquo;{query}&rdquo;</p>
        {query.length >= 2 && query.length <= 4 && (
          <button
            type="button"
            onClick={onNavigateDirect}
            className="mt-1 text-xs text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
      {industries.length >= 2 && (
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-b border-border px-3 py-2">
          <button type="button" onClick={() => onIndustryFilter(null)} className={chipClass(activeIndustry === null)}>
            All
          </button>
          {industries.map((ind) => (
            <button
              type="button"
              key={ind}
              onClick={() => onIndustryFilter(activeIndustry === ind ? null : ind!)}
              className={cn(chipClass(activeIndustry === ind), "max-w-[120px]")}
            >
              {ind}
            </button>
          ))}
        </div>
      )}

      <ul id="nav-search-results" className="max-h-[340px] overflow-auto py-1" role="listbox" aria-label="Stock search results">
        {filteredResults.map((stock, index) => (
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
              "relative flex cursor-pointer items-center gap-3 px-3 py-2.5 transition-colors duration-fast ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              selectedIndex === index ? "bg-accent" : "hover:bg-accent/60",
            )}
          >
            {stock.logoUrl && !imgErrors.has(stock.productCode) ? (
              <span className="flex h-8 w-[52px] shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-card">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={normalizedLogoUrl(stock.productCode)}
                  alt={stock.productCode}
                  className="h-7 w-7 object-contain"
                  onError={() => setImgErrors((prev) => new Set(prev).add(stock.productCode))}
                />
              </span>
            ) : (
              <span className="flex h-8 w-[52px] shrink-0 items-center justify-center rounded-md bg-primary-soft">
                <span className="font-mono text-xs font-semibold tracking-[0.02em] text-primary">{stock.productCode}</span>
              </span>
            )}

            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium leading-tight">{stock.name}</span>
              {stock.industry && (
                <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">{stock.industry}</span>
              )}
            </span>

            {stock.percentageShorted !== null && stock.percentageShorted > 0 && (
              <span className="shrink-0 font-mono text-xs font-medium tabular-nums text-foreground">
                {stock.percentageShorted.toFixed(1)}%
              </span>
            )}

            <ArrowRight
              aria-hidden="true"
              className={cn(
                "h-3.5 w-3.5 shrink-0 transition-[opacity,transform] duration-fast ease-out",
                selectedIndex === index ? "translate-x-0 text-muted-foreground opacity-100" : "-translate-x-1 opacity-0",
              )}
            />
          </li>
        ))}
      </ul>

      <div className="flex items-center justify-between border-t border-border bg-sunken px-3 py-2">
        <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
          {filteredResults.length} result{filteredResults.length !== 1 ? "s" : ""}
          {activeIndustry && ` in ${activeIndustry}`}
        </span>
        <span className="hidden items-center gap-2.5 text-[11px] text-muted-foreground sm:flex">
          <span className="flex items-center gap-1">
            <kbd className={kbdClass}>↑↓</kbd>
            navigate
          </span>
          <span className="flex items-center gap-1">
            <kbd className={kbdClass}>↵</kbd>
            select
          </span>
          <span className="flex items-center gap-1">
            <kbd className={kbdClass}>esc</kbd>
            close
          </span>
        </span>
      </div>
    </>
  );
}
