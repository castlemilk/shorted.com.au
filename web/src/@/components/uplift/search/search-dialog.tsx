"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type KeyboardEvent,
} from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useFlag } from "~/@/hooks/use-flag";
import { isPlainLeftClick } from "~/@/lib/utils";
import { cx } from "../format";
import { Icon } from "../primitives";
import { useFavourites } from "../stock/favourites";
import {
  clearRecent,
  findPages,
  findStocks,
  keepRecent,
  PAGES,
  readRecent,
  START_PAGES,
  type RecentStock,
  type StockMatch,
} from "./data";
import { companiesFor, itemHref, startGroups, termGroups } from "./find";
import { FindRow } from "./find-row";
import { useMine } from "./mine";
import { onOpenSearch } from "./open";
import { useFindStart } from "./start";

/** Only a wide screen has room for it, and only once the search is open. */
const Look = dynamic(() => import("./look").then((m) => m.Look), { ssr: false });

const WIDE = "(min-width: 1000px)";
const onWide = (listener: () => void) => {
  const query = window.matchMedia?.(WIDE);
  query?.addEventListener("change", listener);
  return () => query?.removeEventListener("change", listener);
};
const isWide = () => window.matchMedia?.(WIDE).matches ?? false;

const NOTHING = { term: "", stocks: [] };

/**
 * The site's search: a sheet on a phone, a panel over the page on a computer. "/" and
 * Command or Control K open it, and so does every `SearchButton`.
 *
 * A choice is a real link. It is marked the moment it is taken and the search stays open until
 * the page is there, so a page that is slow to come never looks like a tap that did nothing.
 *
 * Companies are suggested to everyone as they type. What is already here answers first (the most
 * shorted hundred, the industries, the pages), and the service fills in the rest. On a wide screen
 * the row that is chosen shows what it leads to beside the list.
 */
export function SearchDialog() {
  const router = useRouter();
  const path = usePathname();
  const { data: session } = useSession();
  const member = !!session;
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ term: string; stocks: StockMatch[]; failed?: boolean }>(NOTHING);
  /** Goes up to ask the same thing again. */
  const [asks, setAsks] = useState(0);
  const [recent, setRecent] = useState<RecentStock[]>([]);
  const [at, setAt] = useState(-1);
  const [taken, setTaken] = useState<number | null>(null);
  const [going, startGoing] = useTransition();
  const early = useRef(false);
  const wide = useSyncExternalStore(onWide, isWide, () => false);
  const start = useFindStart(open);
  const mine = useMine(useFavourites(open).codes, start, open);
  // As in the header's menu: the page has a flag that can take it down.
  const politicians = useFlag("politician-interests", { until: true, ask: open });

  const term = query.trim();
  const waiting = term !== "" && found.term !== term;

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
    if (!open || !term) return;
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
  }, [open, term, asks]);

  const pages = politicians ? PAGES : PAGES.filter(({ href }) => href !== "/politicians");
  const failed = !!found.failed && !waiting;
  const companies = term ? companiesFor(term, { stocks: found.stocks, current: !waiting && !failed }, start) : [];
  /** None is here yet: their rows hold their room, or the window would shut and open. */
  const first = waiting && companies.length === 0;
  const groups = term
    ? termGroups({ term, companies, start, pages: findPages(term, pages), waiting: first })
    : startGroups({ start, recent, mine, pages: START_PAGES });
  const rows = groups.flatMap((group) => group.items);
  const none = !!term && !waiting && !failed && rows.every(({ kind }) => kind === "all");
  // With a panel beside it, the list starts on the first thing that the panel can show.
  const on = at < 0 && !term && wide ? rows.findIndex(({ kind }) => kind === "company") : at;
  const shown = rows[on];

  const go = (place: number) => {
    const row = rows[place];
    if (!row) return;
    early.current = false;
    if (row.kind === "company") keepRecent({ productCode: row.company.code, name: row.company.name });
    setAt(place);
    setTaken(place);
    startGoing(() => router.push(itemHref(row, member)));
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
  // The panel has ways on of its own.
  useEffect(() => {
    if (dialog.current?.open) dialog.current.close();
  }, [path]);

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
    const next = on + step;
    setAt(next < 0 ? rows.length - 1 : next >= rows.length ? 0 : next);
  };

  const forget = useCallback(() => {
    clearRecent();
    setRecent([]);
    setAt(-1);
    input.current?.focus();
  }, []);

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
        setFound(NOTHING);
        setAt(-1);
        setTaken(null);
      }}
      // A press on the dialog itself is a press on the page behind it.
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <div className={cx("sh-find-box", wide && open && "is-wide")}>
        <form
          action="/search"
          role="search"
          className="sh-find-head"
          onSubmit={(event) => {
            event.preventDefault();
            // A row that was chosen by hand is taken as it is.
            if (waiting && at <= 0) {
              early.current = true;
              return;
            }
            go(on);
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
            placeholder="Company, code or industry"
            aria-label="Search companies, industries and pages"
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
            aria-activedescendant={shown ? `${id}-${on}` : undefined}
          />
          <button type="button" className="sh-find-close" onClick={() => dialog.current?.close()}>
            <span>Close</span>
            <kbd>esc</kbd>
          </button>
          {(waiting || going) && <i className="sh-find-wait" aria-hidden />}
        </form>
        {open && (
          <div className="sh-find-body">
            <div ref={list} className="sh-find-list" aria-busy={waiting || going || undefined}>
              <p role="status" className="sh-visually-hidden">
                {going ? "Opening" : none ? `Nothing matches “${term}”.` : failed ? "Company search isn’t answering." : ""}
              </p>
              {(none || failed) && (
                <div className="sh-find-msg">
                  <b>{none ? `Nothing matches “${term}”.` : "Company search isn’t answering."}</b>
                  <span>
                    {none ? "Try the company’s code, or ask in your own words." : "Industries and pages still work."}
                  </span>
                  {none ? (
                    <Link href={member ? "/chat" : "/signin?callbackUrl=%2Fchat"} prefetch={false} className="sh-find-chip">
                      Ask shorted
                    </Link>
                  ) : (
                    <button
                      type="button"
                      className="sh-find-chip"
                      onClick={() => {
                        setFound(NOTHING);
                        setAsks((count) => count + 1);
                        input.current?.focus();
                      }}
                    >
                      Try again
                    </button>
                  )}
                </div>
              )}
              <div id={`${id}-list`} role="listbox" aria-label="Results">
                {groups.map((group) => (
                  <div key={group.title} role="group" aria-label={group.title}>
                    <div className="sh-find-title">
                      <span>{group.title}</span>
                      {group.recent && (
                        <button type="button" className="sh-find-clear" onClick={forget}>
                          Clear
                        </button>
                      )}
                    </div>
                    <div className={cx(group.chips && "sh-find-chips")}>
                      {group.items.map((item) => {
                        index += 1;
                        const mine = index;
                        const opening = going && taken === mine;
                        const href = itemHref(item, member);
                        return (
                          <Link
                            key={href}
                            id={`${id}-${mine}`}
                            role="option"
                            aria-selected={mine === on}
                            tabIndex={-1}
                            href={href}
                            prefetch={false}
                            className={cx(
                              group.chips ? "sh-find-chip" : "sh-find-row",
                              mine === on && "is-on",
                              opening && "is-opening",
                            )}
                            onPointerMove={() => mine !== at && setAt(mine)}
                            onClick={(event) => {
                              if (!isPlainLeftClick(event)) return;
                              event.preventDefault();
                              go(mine);
                            }}
                          >
                            {group.chips ? (
                              item.kind === "theme" ? (
                                item.theme.name
                              ) : (
                                item.kind === "page" && item.page.label
                              )
                            ) : (
                              <FindRow item={item} term={term} opening={opening} />
                            )}
                            {opening ? (
                              <i className="sh-find-spin" aria-hidden />
                            ) : (
                              !group.chips && <Icon name="chevron-right" size={18} className="sh-find-go" />
                            )}
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
              {first && (
                <div aria-hidden>
                  <div className="sh-find-title">
                    <span>Companies</span>
                  </div>
                  {[0, 1, 2].map((row) => (
                    <div key={row} className="sh-find-row sh-find-row--wait">
                      <span className="sh-pending" />
                      <span className="sh-find-name">
                        <span className="sh-pending sh-pending--wide" />
                        <span className="sh-pending" />
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            {wide && shown && !none && (
              <Look item={shown} start={start} href={itemHref(shown, member)} onGo={() => go(on)} />
            )}
          </div>
        )}
        <p className="sh-find-keys" aria-hidden>
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> move
          </span>
          <span>
            <kbd>enter</kbd> open
          </span>
          <span>
            <kbd>/</kbd> search from any page
          </span>
        </p>
      </div>
    </dialog>
  );
}
