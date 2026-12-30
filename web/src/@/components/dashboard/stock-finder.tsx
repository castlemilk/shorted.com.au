"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { LoaderCircle, Search, X } from "lucide-react";
import { Badge } from "~/@/components/ui/badge";
import { Input } from "~/@/components/ui/input";
import { useTypedSearch } from "~/@/hooks/use-typed-search";
import { codeToAdd, findStocks } from "~/@/lib/find-stocks";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { cn } from "~/@/lib/utils";

/** Finds a stock by code or name and adds its code to a list, by click or by key. */
export function StockFinder({
  taken,
  onAdd,
  onClose,
  className,
}: {
  /** The codes that are in the list already. */
  taken: readonly string[];
  onAdd: (code: string) => void;
  /** Escape, or a press elsewhere. */
  onClose?: () => void;
  className?: string;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [typed, setTyped] = useState("");
  const [at, setAt] = useState(-1);
  const { matches, isSearching, answered, failed, retry } = useTypedSearch(
    typed,
    (text) => findStocks(text, 8),
  );

  const change = (text: string) => {
    setTyped(text);
    setAt(-1);
  };
  const add = (code: string | undefined) => {
    if (!code || taken.includes(code)) return;
    onAdd(code);
    change("");
  };
  const close = () => {
    change("");
    onClose?.();
  };

  const latestClose = useRef(close);
  useEffect(() => {
    latestClose.current = close;
  });
  useEffect(() => {
    const onPress = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) latestClose.current();
    };
    document.addEventListener("mousedown", onPress);
    return () => document.removeEventListener("mousedown", onPress);
  }, []);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown" && matches.length > 0) {
      event.preventDefault();
      setAt((now) => Math.min(now + 1, matches.length - 1));
    } else if (event.key === "ArrowUp" && matches.length > 0) {
      event.preventDefault();
      setAt((now) => Math.max(now - 1, -1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      add(matches[at]?.productCode ?? codeToAdd(typed, matches, answered));
    } else if (event.key === "Escape") {
      close();
    }
  };

  const message = failed
    ? "The search did not answer."
    : answered && matches.length === 0
      ? `No stocks found for "${typed.trim()}"`
      : null;

  return (
    <div ref={box} className="relative">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="text"
          role="combobox"
          aria-label="Search stocks to add"
          aria-expanded={matches.length > 0}
          aria-controls={`${id}-list`}
          aria-activedescendant={matches[at] ? `${id}-${at}` : undefined}
          aria-autocomplete="list"
          value={typed}
          onChange={(event) => change(event.target.value.toUpperCase())}
          onKeyDown={onKeyDown}
          placeholder="Search stocks to add..."
          className={cn("pl-8 pr-8", className)}
          autoComplete="off"
        />
        {isSearching ? (
          <LoaderCircle className="absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />
        ) : typed ? (
          <button
            type="button"
            aria-label="Clear the search"
            onClick={() => change("")}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      {matches.length > 0 && (
        <div className="absolute z-50 mt-1 w-full overflow-hidden rounded-md border bg-popover shadow-lg">
          <ul
            id={`${id}-list`}
            role="listbox"
            aria-label="Stock search results"
            aria-busy={isSearching}
            className="max-h-[200px] overflow-auto py-1"
          >
            {matches.map((stock, index) => {
              const added = taken.includes(stock.productCode);
              const industry = industryLabel(stock.industry);
              return (
                <li
                  key={stock.productCode}
                  id={`${id}-${index}`}
                  ref={at === index ? (row) => row?.scrollIntoView?.({ block: "nearest" }) : undefined}
                  role="option"
                  aria-selected={at === index}
                  aria-disabled={added}
                  // A press on a row takes the focus with it, and the arrows still work there.
                  tabIndex={-1}
                  onKeyDown={onKeyDown}
                  onClick={() => add(stock.productCode)}
                  className={cn(
                    "px-3 py-2 text-sm outline-none transition-colors",
                    added ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:bg-accent",
                    at === index && !added && "bg-accent",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold">{stock.productCode}</span>
                        {industry && (
                          <span className="rounded bg-muted px-1 py-0.5 text-[10px] text-muted-foreground">
                            {industry}
                          </span>
                        )}
                        {added && (
                          <span className="rounded bg-lime-600/20 px-1 py-0.5 text-[10px] text-lime-800 dark:text-lime-300">
                            Added
                          </span>
                        )}
                      </div>
                      <p className="truncate text-xs text-muted-foreground">{stock.name}</p>
                    </div>
                    <Badge
                      variant="outline"
                      className={cn("h-5 text-[10px]", shortTone(stock.percentageShorted))}
                    >
                      {stock.percentageShorted.toFixed(1)}%
                    </Badge>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {message && (
        <div
          role="status"
          className="absolute z-50 mt-1 flex w-full flex-wrap items-center justify-center gap-x-2 rounded-md border bg-popover p-3 text-center text-xs text-muted-foreground shadow-lg"
        >
          {message}
          {failed && (
            <button type="button" className="underline hover:text-foreground" onClick={retry}>
              Try again
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function shortTone(percentage: number): string {
  if (percentage >= 15) return "text-red-600 font-semibold";
  if (percentage >= 10) return "text-orange-500 font-medium";
  if (percentage >= 5) return "text-yellow-600";
  return "text-muted-foreground";
}
