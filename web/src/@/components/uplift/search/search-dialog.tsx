"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useFlag } from "~/@/hooks/use-flag";
import { isPlainLeftClick } from "~/@/lib/utils";
import { cx, fixed } from "../format";
import { Icon } from "../primitives";
import { useFavourites } from "../stock/favourites";
import { StockLogo } from "../stock-logo";
import {
  clearRecent,
  findPages,
  findStocks,
  keepRecent,
  PAGES,
  readRecent,
  splitMatch,
  START_PAGES,
  type PageMatch,
  type RecentStock,
  type StockMatch,
} from "./data";
import { onOpenSearch } from "./open";

interface Row {
  href: string;
  body: ReactNode;
  stock?: RecentStock;
}
interface Group {
  title: string;
  rows: Row[];
  /** A row of small codes in place of a list. */
  codes?: boolean;
  action?: ReactNode;
}

const stockHref = (code: string) => `/shorts/${encodeURIComponent(code)}`;

function Marked({ text, term }: { text: string; term: string }) {
  const [before, match, after] = splitMatch(text, term);
  if (!match) return <>{text}</>;
  return (
    <>
      {before}
      <mark>{match}</mark>
      {after}
    </>
  );
}

function stockRow(stock: StockMatch, term: string): Row {
  const { productCode: code, name, percentageShorted: pct, industry } = stock;
  return {
    href: stockHref(code),
    stock,
    body: (
      <>
        <StockLogo code={code} size={32} />
        <span className="sh-find-name">
          <b>
            <Marked text={code} term={term} />
          </b>
          <span>
            <Marked text={name} term={term} />
          </span>
        </span>
        {industry && <span className="sh-find-side">{industry}</span>}
        {pct !== undefined && pct > 0 && (
          <span className="sh-find-pct">
            <b className="sh-num">{fixed(pct, 2)}%</b>
            <span>short</span>
          </span>
        )}
      </>
    ),
  };
}

function pageRow({ href, icon, label, desc, requiresAuth }: PageMatch, member: boolean): Row {
  return {
    href: requiresAuth && !member ? `/signin?callbackUrl=${encodeURIComponent(href)}` : href,
    body: (
      <>
        <span className="sh-find-icon">
          <Icon name={icon} size={18} />
        </span>
        <span className="sh-find-name">
          <b>{label}</b>
          {desc && <span>{desc}</span>}
        </span>
      </>
    ),
  };
}

/**
 * The site's search: a sheet on a phone, a panel over the page on a computer. "/" and
 * Command or Control K open it, and so does every `SearchButton`.
 *
 * A choice is a real link. It is marked the moment it is taken and the search stays open until
 * the page is there, so a page that is slow to come never looks like a tap that did nothing.
 * Stocks are suggested to members, the rule the current site has; anyone can search the list.
 */
export function SearchDialog() {
  const router = useRouter();
  const { data: session, status } = useSession();
  const member = !!session;
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ term: string; stocks: StockMatch[]; failed?: boolean }>({
    term: "",
    stocks: [],
  });
  const [recent, setRecent] = useState<RecentStock[]>([]);
  const [at, setAt] = useState(-1);
  const [taken, setTaken] = useState<number | null>(null);
  const [going, startGoing] = useTransition();
  const early = useRef(false);
  const favourites = useFavourites(open).codes;
  // As in the header's menu: the page has a flag that can take it down.
  const politicians = useFlag("politician-interests", { until: true, ask: open });

  const term = query.trim();
  const waiting = member && term !== "" && found.term !== term;
  /** The first answer is on its way: its rows hold their room, or the window would shut and open. */
  const first = waiting && found.term === "";

  useEffect(() => {
    const show = () => {
      const box = dialog.current;
      // Approving another app is a page of its own, without the site around it.
      if (!box || box.open || document.querySelector(".sh-consent")) return;
      setRecent(readRecent());
      setOpen(true);
      box.showModal();
      input.current?.focus();
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      const command = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k";
      const slash =
        event.key === "/" &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !(event.target as Element | null)?.closest?.(
          "input, textarea, select, [contenteditable], [role=textbox], dialog, [role=dialog]",
        );
      if (event.defaultPrevented || (!command && !slash)) return;
      event.preventDefault();
      show();
    };
    const stop = onOpenSearch(show);
    document.addEventListener("keydown", onKey);
    return () => {
      stop();
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  // A phone's keyboard covers the page without making it shorter: keep the list above it.
  useEffect(() => {
    const view = window.visualViewport;
    if (!open || !view) return;
    const fit = () => dialog.current?.style.setProperty("--sh-find-h", `${view.height}px`);
    fit();
    view.addEventListener("resize", fit);
    return () => view.removeEventListener("resize", fit);
  }, [open]);

  useEffect(() => {
    if (!open || !member || !term) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      findStocks(term, abort.signal)
        .then((stocks) => setFound({ term, stocks }))
        .catch(() => {
          if (!abort.signal.aborted) setFound({ term, stocks: [], failed: true });
        });
    }, 150);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [open, member, term]);

  const pages = politicians ? PAGES : PAGES.filter(({ href }) => href !== "/politicians");
  const groups: Group[] = [];
  if (!term) {
    if (recent.length > 0) {
      groups.push({
        title: "Recent",
        rows: recent.map((stock) => stockRow(stock, "")),
        action: (
          <button
            type="button"
            className="sh-find-clear"
            onClick={() => {
              clearRecent();
              setRecent([]);
              setAt(-1);
              input.current?.focus();
            }}
          >
            Clear
          </button>
        ),
      });
    }
    if (favourites && favourites.length > 0) {
      groups.push({
        title: "Favourites",
        codes: true,
        rows: favourites.map((code) => ({
          href: stockHref(code),
          body: (
            <>
              <StockLogo code={code} size={20} />
              <b>{code}</b>
            </>
          ),
        })),
      });
    }
    groups.push({ title: "Go to", rows: START_PAGES.map((page) => pageRow(page, member)) });
  } else {
    // The last answer stays while the next one is on its way, so the list does not flicker.
    if (member && found.stocks.length > 0) {
      groups.push({ title: "Stocks", rows: found.stocks.map((stock) => stockRow(stock, term)) });
    }
    const all: Row = {
      href: `/search?q=${encodeURIComponent(term)}`,
      body: (
        <>
          <span className="sh-find-icon">
            <Icon name="search" size={18} />
          </span>
          <span className="sh-find-name">
            <b>{member ? `All results for “${term}”` : `Search stocks for “${term}”`}</b>
          </span>
        </>
      ),
    };
    const matches = findPages(term, pages).map((page) => pageRow(page, member));
    if (!member) groups.push({ title: "Stocks", rows: [all] });
    if (matches.length > 0) groups.push({ title: "Pages", rows: matches });
    if (member) groups.push({ title: "More", rows: [all] });
  }
  const rows = groups.flatMap((group) => group.rows);
  const none = member && !!term && !first && found.stocks.length === 0;

  const go = (place: number) => {
    const row = rows[place];
    if (!row) return;
    early.current = false;
    if (row.stock) keepRecent(row.stock);
    setAt(place);
    setTaken(place);
    startGoing(() => router.push(row.href));
  };

  // Enter came before the answer: open the best match once it is here.
  useEffect(() => {
    if (waiting || !early.current) return;
    early.current = false;
    go(0);
    // Only when the wait ends.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting]);

  // The page that was chosen is here.
  const wasGoing = useRef(false);
  useEffect(() => {
    if (wasGoing.current && !going) dialog.current?.close();
    wasGoing.current = going;
  }, [going]);

  // Only for the keyboard: a list that scrolls under a pointer moves the row it is on.
  const byKey = useRef(false);
  useEffect(() => {
    if (!byKey.current) return;
    byKey.current = false;
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [at]);

  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!step || rows.length === 0) return;
    event.preventDefault();
    byKey.current = true;
    setAt((now) => {
      const next = now + step;
      return next < 0 ? rows.length - 1 : next >= rows.length ? 0 : next;
    });
  };

  let index = -1;
  return (
    // The keyboard has Escape and the Close button; the press outside is a shortcut for a pointer.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={dialog}
      className="sh-find"
      aria-label="Search shorted"
      onClose={() => {
        early.current = false;
        setOpen(false);
        setQuery("");
        setFound({ term: "", stocks: [] });
        setAt(-1);
        setTaken(null);
      }}
      // A press on the dialog itself is a press on the page behind it.
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <div className="sh-find-box">
        <form
          action="/search"
          role="search"
          className="sh-find-head"
          onSubmit={(event) => {
            event.preventDefault();
            if (waiting) {
              early.current = true;
              return;
            }
            go(at);
          }}
        >
          <Icon name="search" size={20} />
          <input
            ref={input}
            type="search"
            name="q"
            enterKeyHint="go"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            placeholder="Ticker, company or page"
            aria-label="Search stocks and pages"
            value={query}
            onChange={(event) => {
              early.current = false;
              setQuery(event.target.value);
              setAt(event.target.value.trim() ? 0 : -1);
            }}
            onKeyDown={onKeyDown}
            role="combobox"
            aria-expanded={open}
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-activedescendant={rows[at] ? `${id}-${at}` : undefined}
          />
          <button type="button" className="sh-find-close" onClick={() => dialog.current?.close()}>
            <span>Close</span>
            <kbd>esc</kbd>
          </button>
          {(waiting || going) && <i className="sh-find-wait" aria-hidden />}
        </form>
        {open && (
          <div ref={list} className="sh-find-list" aria-busy={waiting || going || undefined}>
            <p role="status" className={cx("sh-find-note", !none && "sh-visually-hidden")}>
              {going
                ? "Opening"
                : none
                  ? found.failed
                    ? "Suggestions did not load. Search the full list instead."
                    : `No stock matches “${found.term}”.`
                  : ""}
            </p>
            {first && (
              <div aria-hidden>
                <div className="sh-find-title">
                  <span>Stocks</span>
                </div>
                {[0, 1, 2, 3].map((row) => (
                  <div key={row} className="sh-find-row sh-find-row--wait">
                    <span className="sh-pending" />
                    <span className="sh-find-name">
                      <span className="sh-pending" />
                      <span className="sh-pending sh-pending--wide" />
                    </span>
                  </div>
                ))}
              </div>
            )}
            <div id={`${id}-list`} role="listbox" aria-label="Results">
              {groups.map((group) => (
                <div key={group.title} role="group" aria-label={group.title}>
                  <div className="sh-find-title">
                    <span>{group.title}</span>
                    {group.action}
                  </div>
                  <div className={cx(group.codes && "sh-find-codes")}>
                    {group.rows.map((row) => {
                      index += 1;
                      const mine = index;
                      const opening = going && taken === mine;
                      return (
                        <Link
                          key={row.href}
                          id={`${id}-${mine}`}
                          role="option"
                          aria-selected={mine === at}
                          tabIndex={-1}
                          href={row.href}
                          prefetch={false}
                          className={cx(
                            group.codes ? "sh-find-code" : "sh-find-row",
                            mine === at && "is-on",
                            opening && "is-opening",
                          )}
                          onPointerMove={() => mine !== at && setAt(mine)}
                          onClick={(event) => {
                            if (!isPlainLeftClick(event)) return;
                            event.preventDefault();
                            go(mine);
                          }}
                        >
                          {row.body}
                          {opening ? (
                            <i className="sh-find-spin" aria-hidden />
                          ) : (
                            !group.codes && (
                              <Icon name="chevron-right" size={16} className="sh-find-go" />
                            )
                          )}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
            {status === "unauthenticated" && (
              <p className="sh-find-join">
                <Link href="/signin" prefetch={false}>
                  Sign in
                </Link>{" "}
                to see stocks as you type.
              </p>
            )}
          </div>
        )}
        <p className="sh-find-keys" aria-hidden>
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> move
          </span>
          <span>
            <kbd>↵</kbd> open
          </span>
          <span>
            <kbd>/</kbd> search from any page
          </span>
        </p>
      </div>
    </dialog>
  );
}
