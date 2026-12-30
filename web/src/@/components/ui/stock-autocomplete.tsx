"use client";

import { useId, useState, type KeyboardEvent } from "react";
import { LoaderCircle, Search } from "lucide-react";
import { Input } from "~/@/components/ui/input";
import { useTypedSearch } from "~/@/hooks/use-typed-search";
import { findStocks } from "~/@/lib/find-stocks";
import { cn } from "~/@/lib/utils";

interface StockSuggestion {
  code: string;
  name: string;
}

interface StockAutocompleteProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  onSelect?: (stock: StockSuggestion) => void;
  placeholder?: string;
  className?: string;
}

/** A field for a stock's code, which finds the code by the company's name too. */
export function StockAutocomplete({
  id,
  value,
  onChange,
  onSelect,
  placeholder = "Search for a stock...",
  className,
}: StockAutocompleteProps) {
  const list = useId();
  // Suggestions follow typing only: a code that was picked, or was there, needs none.
  const [typing, setTyping] = useState(false);
  const [at, setAt] = useState(-1);
  const { matches, isSearching, answered, failed } = useTypedSearch(
    typing ? value : "",
    (text) => findStocks(text, 8),
  );

  const pick = (stock: StockSuggestion) => {
    setTyping(false);
    setAt(-1);
    onChange(stock.code);
    onSelect?.(stock);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && typing) {
      setTyping(false);
      setAt(-1);
    }
    if (matches.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setAt((now) => Math.min(now + 1, matches.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setAt((now) => Math.max(now - 1, -1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const stock = matches[at];
      if (stock) pick({ code: stock.productCode, name: stock.name });
    }
  };

  const message = failed
    ? "The search did not answer. You can still type the code."
    : answered && matches.length === 0
      ? "No stocks found."
      : null;

  return (
    <div
      className="relative"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setTyping(false);
      }}
    >
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          id={id}
          type="text"
          role="combobox"
          aria-expanded={matches.length > 0}
          aria-controls={list}
          aria-activedescendant={matches[at] ? `${list}-${at}` : undefined}
          aria-autocomplete="list"
          value={value}
          onChange={(event) => {
            setTyping(true);
            setAt(-1);
            onChange(event.target.value.toUpperCase());
          }}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          className={cn("pl-9", className)}
          autoComplete="off"
        />
        {isSearching && (
          <LoaderCircle className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />
        )}
      </div>

      {matches.length > 0 && (
        <div className="absolute z-50 mt-1 w-full rounded-md border bg-popover p-1 shadow-md">
          <ul
            id={list}
            className="max-h-60 overflow-auto"
            role="listbox"
            aria-label="Stock suggestions"
            aria-busy={isSearching}
          >
            {matches.map(({ productCode: code, name }, index) => (
              <li
                key={code}
                id={`${list}-${index}`}
                ref={at === index ? (row) => row?.scrollIntoView?.({ block: "nearest" }) : undefined}
                role="option"
                aria-selected={at === index}
                tabIndex={-1}
                onKeyDown={onKeyDown}
                onClick={() => pick({ code, name })}
                className={cn(
                  "cursor-pointer rounded-sm px-3 py-2 text-sm outline-none transition-colors",
                  "hover:bg-accent hover:text-accent-foreground",
                  at === index && "bg-accent text-accent-foreground",
                )}
              >
                <span className="font-medium">{code}</span>
                <span className="ml-2 text-xs text-muted-foreground">{name}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {message && (
        <p
          role="status"
          className="absolute z-50 mt-1 w-full rounded-md border bg-popover px-3 py-2 text-xs text-muted-foreground shadow-md"
        >
          {message}
        </p>
      )}
    </div>
  );
}
