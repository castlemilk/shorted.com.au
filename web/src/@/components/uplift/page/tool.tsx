"use client";

import { useId, useState, type ReactNode } from "react";
import { cx } from "../format";
import type { IconName } from "../icons";
import { Icon } from "../primitives";
import { StockLogo } from "../stock-logo";

/**
 * A tool: the inputs in one panel on the left, the answer first on the right, then what
 * supports it. On a phone the answer is above the inputs.
 */
export function Tool({
  side,
  answer,
  children,
}: {
  side: ReactNode;
  answer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={cx("sh-tool", answer !== undefined && "sh-tool--lead")}>
      {answer !== undefined && <div className="sh-tool-answer">{answer}</div>}
      <div className="sh-tool-side">{side}</div>
      <div className="sh-tool-main">{children}</div>
    </div>
  );
}

export function Panel({
  title,
  hint,
  note,
  children,
}: {
  title: string;
  hint?: ReactNode;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="sh-card sh-panel">
      <div className="sh-panel-head">
        <h2>{title}</h2>
        {hint && <span>{hint}</span>}
      </div>
      {children}
      {note && <p className="sh-panel-note">{note}</p>}
    </div>
  );
}

/**
 * A number to drag or type: the slider and the box are one value. The box keeps what is being
 * typed until it is a number in range, so clearing it to type another does not jump to zero.
 */
export function RangeField({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  prefix,
  hint,
  any,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  prefix?: string;
  hint?: ReactNode;
  /** The lowest value means no limit, and reads "Any". */
  any?: boolean;
  onChange: (value: number) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (any && value <= min ? "Any" : String(value));
  const filled = Math.max(0, Math.min(100, ((value - min) / (max - min || 1)) * 100));
  return (
    <div className="sh-rfield">
      <div className="sh-rfield-top">
        <label className="sh-field-label" htmlFor={id}>
          {label}
        </label>
        <span className="sh-rfield-box">
          {prefix && <span>{prefix}</span>}
          <input
            type="text"
            inputMode="decimal"
            aria-label={`${label}, typed`}
            value={shown}
            size={Math.max(2, shown.length)}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => {
              const text = event.currentTarget.value;
              setDraft(text);
              const next = Number(text.replace(/,/g, ""));
              if (text.trim() !== "" && Number.isFinite(next) && next >= min) onChange(next);
            }}
            onBlur={() => setDraft(null)}
          />
          {unit && <span>{unit}</span>}
        </span>
      </div>
      <input
        id={id}
        className="sh-rfield-slider"
        type="range"
        min={min}
        max={max}
        step={step}
        value={Math.min(max, value)}
        style={{ "--pc": `${filled}%` } as React.CSSProperties}
        onChange={(event) => {
          setDraft(null);
          onChange(Number(event.currentTarget.value));
        }}
      />
      {hint && <p className="sh-field-hint">{hint}</p>}
    </div>
  );
}

export interface AnswerItem {
  label: string;
  value: ReactNode;
}

/** The number a tool exists to give, said in a sentence, with the figures behind it beside it. */
export function AnswerCard({
  label,
  code,
  value,
  unit,
  children,
  items,
}: {
  label: string;
  code?: string;
  value: ReactNode;
  unit?: string;
  children?: ReactNode;
  items?: readonly AnswerItem[];
}) {
  return (
    <section className="sh-card sh-answer" aria-label={label}>
      <div className="sh-answer-main">
        <p className="sh-answer-label">
          {code && <StockLogo code={code} size={22} />}
          {label}
        </p>
        <p className="sh-answer-value sh-num" aria-live="polite">
          {value}
          {unit && <span>{unit}</span>}
        </p>
        {children && <p className="sh-answer-body">{children}</p>}
      </div>
      {items && (
        <dl className="sh-answer-list">
          {items.map((item) => (
            <div key={item.label}>
              <dt>{item.label}</dt>
              <dd className="sh-num">{item.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

export interface Preset<K extends string> {
  key: K;
  title: string;
  body?: string;
  icon?: IconName;
}

/** Ready-made starting points. One can be on, and pressing it again turns it off. */
export function PresetRow<K extends string>({
  label,
  items,
  active,
  onChange,
}: {
  label: string;
  items: readonly Preset<K>[];
  active: K | null;
  onChange: (key: K | null) => void;
}) {
  return (
    <div className="sh-presets" role="group" aria-label={label}>
      {items.map((item) => {
        const on = item.key === active;
        return (
          <button
            key={item.key}
            type="button"
            className={cx("sh-preset", on && "is-active")}
            aria-pressed={on}
            onClick={() => onChange(on ? null : item.key)}
          >
            {item.icon && <Icon name={item.icon} size={18} />}
            <span className="sh-preset-text">
              <b>{item.title}</b>
              {item.body && <span>{item.body}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** The filters that are on, each with its own way off, and how many rows are left. */
export function FilterChips({
  items,
  count,
  countLabel,
}: {
  items: readonly { key: string; label: string; value: string; onRemove: () => void }[];
  count?: number;
  countLabel: string;
}) {
  return (
    <div className="sh-fchips" role="group" aria-label="Filters on">
      {items.map((item) => (
        <span key={item.key} className="sh-fchip">
          <span className="sh-fchip-k">{item.label}</span>
          <b>{item.value}</b>
          <button type="button" aria-label={`Remove ${item.label}`} onClick={item.onRemove}>
            <Icon name="close" size={14} />
          </button>
        </span>
      ))}
      {count !== undefined && (
        <span className="sh-fchip-count" role="status">
          <b className="sh-num">{count.toLocaleString("en-AU")}</b> {countLabel}
        </span>
      )}
    </div>
  );
}
