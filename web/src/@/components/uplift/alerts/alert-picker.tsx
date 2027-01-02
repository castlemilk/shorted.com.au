"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { cx, fixed } from "../format";
import { Icon, SectorIcon } from "../primitives";
import { findStocks, type StockMatch } from "../search/data";
import { Marked } from "../search/marked";
import { StockLogo } from "../stock-logo";
import { formatCompanyName } from "~/@/lib/company-name";
import { alertsOf } from "~/@/lib/uplift/alert-copy";
import type { Watched } from "./use-alert-setup";

const LOOKS_LIKE_A_CODE = /^[A-Z0-9]{3,6}$/;

interface Answer {
  term: string;
  stocks: StockMatch[];
  failed?: boolean;
}

export const watchedStock = (stock: StockMatch): Watched => ({
  scope: "stock",
  target: stock.productCode,
  name: formatCompanyName(stock.name, stock.productCode) || stock.productCode,
  pct: stock.percentageShorted,
  industry: stock.industry,
});

/** Industries with a word that starts with what is typed. */
function findIndustries(term: string, names: readonly string[]): string[] {
  const typed = term.toLowerCase();
  if (typed.length < 2) return [];
  return names
    .filter((name) =>
      [name, ...name.split(/[\s,&/()-]+/)].some((word) => word.toLowerCase().startsWith(typed)),
    )
    .slice(0, 3);
}

/**
 * A company or an industry, found as it is typed. It asks the same search as the site's own search
 * box. When that does not answer, a code typed in full still counts, so a fault in the search never
 * stops an alert.
 */
export function AlertPicker({
  industryNames,
  alertsOn,
  focused,
  onPick,
}: {
  industryNames: readonly string[];
  /** How many alerts are on already, by stock code or industry name. */
  alertsOn: ReadonlyMap<string, number>;
  /** Takes the keyboard when it appears, after a press that asked for it. */
  focused?: boolean;
  onPick: (watch: Watched) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [text, setText] = useState("");
  const [answer, setAnswer] = useState<Answer>({ term: "", stocks: [] });
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  /** Enter came before the answer: take the best match once it is here. */
  const early = useRef(false);

  const term = text.trim();
  const code = term.toUpperCase();
  const waiting = term !== "" && answer.term !== term;
  const { failed } = answer;
  const industries = findIndustries(term, industryNames);
  const stocks: StockMatch[] =
    failed && !waiting && LOOKS_LIKE_A_CODE.test(code)
      ? [{ productCode: code, name: code }]
      : // Fewer companies leave room for an industry to be seen without scrolling.
        answer.stocks.slice(0, industries.length > 0 ? 4 : undefined);
  const rows: Watched[] = [
    ...stocks.map(watchedStock),
    ...industries.map((name): Watched => ({ scope: "industry", target: name, name })),
  ];
  const shown = open && term !== "" && rows.length > 0;
  const none = open && !waiting && term !== "" && rows.length === 0;

  const pick = (watch: Watched | undefined) => {
    early.current = false;
    if (watch) onPick(watch);
  };

  useEffect(() => {
    if (focused) input.current?.focus();
  }, [focused]);

  useEffect(() => {
    if (!term || answer.term === term) return;
    const abort = new AbortController();
    const settle = (next: Answer) => {
      if (abort.signal.aborted) return;
      setAnswer(next);
      setAt(0);
      if (early.current && next.stocks[0]) pick(watchedStock(next.stocks[0]));
      early.current = false;
    };
    const timer = setTimeout(() => {
      findStocks(term, abort.signal)
        .then((found) => settle({ term, stocks: found }))
        .catch(() => settle({ term, stocks: [], failed: true }));
    }, 150);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
    // `pick` is new at every drawing, and asking again is only for new words.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term, answer.term]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      setOpen(false);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (!term) return;
      setOpen(true);
      if (waiting) early.current = true;
      else pick(rows[at]);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!shown) return setOpen(true);
      const next = (at + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
      setAt(next);
      list.current?.querySelector(`[id="${id}-${next}"]`)?.scrollIntoView?.({ block: "nearest" });
    }
  };

  const option = (watch: Watched, index: number) => {
    const already = alertsOn.get(watch.target) ?? 0;
    const stock = watch.scope === "stock";
    return (
      // The keyboard is the field's: arrows move, Enter takes.
      // eslint-disable-next-line jsx-a11y/click-events-have-key-events
      <div
        key={`${watch.scope} ${watch.target}`}
        id={`${id}-${index}`}
        role="option"
        aria-selected={index === at}
        tabIndex={-1}
        className={cx("sh-al-row", index === at && "is-on")}
        onPointerMove={() => index !== at && setAt(index)}
        onClick={() => pick(watch)}
      >
        {stock ? <StockLogo code={watch.target} size={40} /> : <SectorIcon industry={watch.name} size={40} />}
        <span>
          <b>
            <Marked text={watch.name} term={term} />
          </b>
          <small>
            {stock ? <Marked text={watch.target} term={term} /> : "Every company in the industry"}
            {already > 0 && `, ${alertsOf(already)} on`}
          </small>
        </span>
        {!!watch.pct && (
          <em>
            {fixed(watch.pct, 2)}%<span className="sh-visually-hidden"> sold short</span>
          </em>
        )}
      </div>
    );
  };

  return (
    <div className="sh-al-pick">
      <label className="sh-al-field">
        <Icon name="search" size={22} />
        <span className="sh-visually-hidden">A company or an industry to watch</span>
        <input
          ref={input}
          type="text"
          placeholder="Company, code or industry"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="done"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={shown}
          aria-controls={`${id}-list`}
          aria-activedescendant={shown ? `${id}-${at}` : undefined}
          aria-describedby={`${id}-note`}
          value={text}
          onFocus={(event) => {
            if (term) setOpen(true);
            // Room for the list above a phone's keyboard.
            if (window.matchMedia?.("(pointer: coarse)").matches) {
              event.currentTarget.closest("label")?.scrollIntoView?.({ block: "start", behavior: "smooth" });
            }
          }}
          onBlur={() => {
            early.current = false;
            setOpen(false);
          }}
          onChange={(event) => {
            early.current = false;
            setText(event.target.value);
            setOpen(true);
            setAt(0);
            if (!event.target.value.trim()) setAnswer({ term: "", stocks: [] });
          }}
          onKeyDown={onKeyDown}
        />
        {open && waiting && <i className="sh-al-spin" aria-hidden />}
      </label>
      <div
        ref={list}
        id={`${id}-list`}
        role="listbox"
        aria-label="Matches"
        aria-busy={waiting || undefined}
        className="sh-al-list"
        hidden={!shown}
        // Never reached with Tab: the field moves through it with the arrows.
        tabIndex={-1}
        // The field keeps the focus, or the list would shut before the press lands.
        onMouseDown={(event) => event.preventDefault()}
      >
        {shown && (
          <>
            {stocks.length > 0 && (
              <div role="group" aria-label="Companies">
                {rows.slice(0, stocks.length).map(option)}
              </div>
            )}
            {industries.length > 0 && (
              <div role="group" aria-label="Industries">
                {rows.slice(stocks.length).map((watch, index) => option(watch, stocks.length + index))}
              </div>
            )}
          </>
        )}
      </div>
      <div id={`${id}-note`} role="status" className={cx(none && "sh-al-list")}>
        {none && (
          <div className="sh-al-none">
            <b>{failed ? "The search didn’t answer." : `Nothing matches “${term}”.`}</b>
            <p>
              {failed
                ? "Type the company’s code in full, such as BHP."
                : "Check the spelling, or try the company’s code."}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
