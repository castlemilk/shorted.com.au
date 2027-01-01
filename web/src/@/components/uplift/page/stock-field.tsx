"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { cx, fixed } from "../format";
import { findStocks, type StockMatch } from "../search/data";
import { Marked } from "../search/marked";
import { StockLogo } from "../stock-logo";

const LOOKS_LIKE_A_CODE = /^[A-Z0-9]{3,6}$/;

interface Answer {
  term: string;
  stocks: StockMatch[];
  failed?: boolean;
}

/**
 * One stock, found by its code or its company's name as it is typed. It asks the same search as the
 * site's own search box. `onChange` gives the code of a stock that is there, or "" while the words
 * are not one yet. When the search does not answer, a code typed in full still counts, so a fault
 * in the search never stops a form.
 */
export function StockField({
  label = "Stock",
  value,
  onChange,
}: {
  label?: string;
  /** The code the field starts with. */
  value: string;
  onChange: (code: string) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [text, setText] = useState(value);
  const [answer, setAnswer] = useState<Answer>({ term: "", stocks: [] });
  const [chosen, setChosen] = useState<StockMatch | null>(null);
  const [open, setOpen] = useState(false);
  const [left, setLeft] = useState(false);
  const [at, setAt] = useState(0);
  /** Enter came before the answer: take the best match once it is here. */
  const early = useRef(false);

  const term = text.trim();
  const waiting = term !== "" && answer.term !== term;
  const { stocks, failed } = answer;
  const none = open && !waiting && term !== "" && stocks.length === 0;
  const shown = open && term !== "" && stocks.length > 0;

  const choose = (stock: StockMatch) => {
    early.current = false;
    setChosen(stock);
    setText(stock.productCode);
    setAnswer({ term: stock.productCode, stocks: [stock] });
    setOpen(false);
    onChange(stock.productCode);
    // A phone's keyboard would stay over the rest of the form.
    if (window.matchMedia?.("(pointer: coarse)").matches) input.current?.blur();
  };

  useEffect(() => {
    if (!term || answer.term === term) return;
    const abort = new AbortController();
    const settle = (next: Answer) => {
      setAnswer(next);
      setAt(0);
      const code = term.toUpperCase();
      const exact = next.stocks.find(({ productCode }) => productCode === code);
      if (early.current && next.stocks[0]) return choose(next.stocks[0]);
      early.current = false;
      if (exact) {
        setChosen(exact);
        onChange(exact.productCode);
      } else if (next.failed && LOOKS_LIKE_A_CODE.test(code)) onChange(code);
    };
    const timer = setTimeout(() => {
      findStocks(term, abort.signal)
        .then((found) => {
          if (!abort.signal.aborted) settle({ term, stocks: found });
        })
        .catch(() => {
          if (!abort.signal.aborted) settle({ term, stocks: [], failed: true });
        });
    }, 150);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
    // `choose` and `onChange` are new at every drawing, and asking again is only for new words.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term, answer.term]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      setOpen(false);
    } else if (event.key === "Enter" && open && term) {
      // It takes the stock. The form is sent by the next Enter.
      event.preventDefault();
      if (waiting) early.current = true;
      else if (stocks[at]) choose(stocks[at]!);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!shown) return setOpen(true);
      const next = (at + (event.key === "ArrowDown" ? 1 : -1) + stocks.length) % stocks.length;
      setAt(next);
      list.current?.children[next]?.scrollIntoView?.({ block: "nearest" });
    }
  };

  const hint = none
    ? failed
      ? "The search did not answer. Type the ASX code in full, such as BHP."
      : `No stock matches “${term}”. Try its ASX code or another part of the name.`
    : chosen
      ? `${chosen.name}${chosen.percentageShorted ? `, ${fixed(chosen.percentageShorted, 2)}% short now` : ""}`
      : left && term && !value
        ? "Choose a stock from the list."
        : "";

  return (
    <div className="sh-field sh-stockfield">
      <label className="sh-field-label" htmlFor={id}>
        {label}
      </label>
      <div className="sh-stockfield-box">
        <input
          ref={input}
          id={id}
          className="sh-input"
          type="text"
          placeholder="Code or company name"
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
          aria-describedby={`${id}-hint`}
          value={text}
          onFocus={(event) => {
            setLeft(false);
            event.currentTarget.select();
            // Room for the list above a phone's keyboard.
            if (window.matchMedia?.("(pointer: coarse)").matches) {
              event.currentTarget.scrollIntoView?.({ block: "start", behavior: "smooth" });
            }
          }}
          onBlur={() => {
            early.current = false;
            setOpen(false);
            setLeft(true);
          }}
          onChange={(event) => {
            early.current = false;
            setText(event.target.value);
            setChosen(null);
            setOpen(true);
            if (!event.target.value.trim()) setAnswer({ term: "", stocks: [] });
            onChange("");
          }}
          onKeyDown={onKeyDown}
        />
        {open && waiting && <i className="sh-stockfield-wait" aria-hidden />}
        {shown && (
          <ul
            ref={list}
            id={`${id}-list`}
            role="listbox"
            aria-label="Matching stocks"
            aria-busy={waiting || undefined}
            className="sh-stockfield-list"
            // The field keeps the focus, or the list would shut before the press lands.
            onMouseDown={(event) => event.preventDefault()}
          >
            {stocks.map((stock, index) => (
              // The keyboard is the field's: arrows move, Enter takes.
              // eslint-disable-next-line jsx-a11y/click-events-have-key-events
              <li
                key={stock.productCode}
                id={`${id}-${index}`}
                role="option"
                aria-selected={index === at}
                className={cx("sh-find-row", index === at && "is-on")}
                onPointerMove={() => index !== at && setAt(index)}
                onClick={() => choose(stock)}
              >
                <StockLogo code={stock.productCode} size={32} />
                <span className="sh-find-name">
                  <b>
                    <Marked text={stock.productCode} term={term} />
                  </b>
                  <span>
                    <Marked text={stock.name} term={term} />
                  </span>
                </span>
                {!!stock.percentageShorted && (
                  <span className="sh-find-pct">
                    <b className="sh-num">{fixed(stock.percentageShorted, 2)}%</b>
                    <span>short</span>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <p id={`${id}-hint`} className="sh-field-hint" role="status">
        {hint}
      </p>
    </div>
  );
}
