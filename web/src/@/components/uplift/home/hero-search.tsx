"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { cx } from "../format";
import { Icon } from "../primitives";
import { StockLogo } from "../stock-logo";

interface Match {
  productCode: string;
  name: string;
}

/**
 * The home page's search. A plain form to /search, so it works before and without
 * JavaScript. For a signed-in visitor it also suggests stocks as they type, the same rule
 * the header's search follows.
 */
export function HeroSearch() {
  const router = useRouter();
  const { data: session } = useSession();
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<Match[]>([]);
  const [at, setAt] = useState(-1);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "k") {
        event.preventDefault();
        input.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const term = query.trim();
    if (!session || !term) {
      setMatches([]);
      return;
    }
    const abort = new AbortController();
    const timer = setTimeout(() => {
      fetch("/shorts.v1alpha1.ShortedStocksService/SearchStocks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: term, limit: 6, includeDetails: false }),
        signal: abort.signal,
      })
        .then((response) => (response.ok ? response.json() : { stocks: [] }))
        .then((body: { stocks?: Match[] }) => {
          setMatches(body.stocks ?? []);
          setAt(-1);
        })
        // Enter still goes to the search page.
        .catch(() => undefined);
    }, 200);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query, session]);

  const showing = open && matches.length > 0;
  const chosen = matches[at];
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") setOpen(false);
    if (!showing) return;
    if (event.key === "ArrowDown") setAt((i) => Math.min(i + 1, matches.length - 1));
    else if (event.key === "ArrowUp") setAt((i) => Math.max(i - 1, -1));
    else if (event.key === "Enter" && chosen) router.push(`/shorts/${chosen.productCode}`);
    else return;
    event.preventDefault();
  };

  return (
    <form
      action="/search"
      role="search"
      className="sh-hero-search"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <label className="sh-search sh-search--lg">
        <Icon name="search" size={22} />
        <span className="sh-visually-hidden">Search ASX stocks</span>
        <input
          ref={input}
          type="search"
          name="q"
          required
          autoComplete="off"
          spellCheck={false}
          placeholder="Search a ticker or company"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          role="combobox"
          aria-expanded={showing}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showing && at >= 0 ? `${listId}-${at}` : undefined}
        />
      </label>
      <ul id={listId} role="listbox" aria-label="Stocks" className="sh-hero-matches" hidden={!showing}>
        {matches.map((match, index) => (
          // The keyboard chooses a match from the input, which keeps the focus.
          // eslint-disable-next-line jsx-a11y/click-events-have-key-events
          <li
            key={match.productCode}
            id={`${listId}-${index}`}
            role="option"
            aria-selected={index === at}
            className={cx(index === at && "is-on")}
            // Before the input's blur, which would close the list under the pointer.
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => router.push(`/shorts/${match.productCode}`)}
          >
            <StockLogo code={match.productCode} size={24} />
            <span className="sh-ticker-code">{match.productCode}</span>
            <span className="sh-muted">{match.name}</span>
          </li>
        ))}
      </ul>
    </form>
  );
}
