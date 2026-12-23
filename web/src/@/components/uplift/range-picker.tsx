"use client";

import { useRef } from "react";
import { cx } from "./format";

export interface RangeOption<T extends string> {
  value: T;
  label: string;
}

/**
 * One choice from a short row: a time range, or two to four views of one thing. A radio
 * group with one tab stop; the arrow keys move and choose.
 */
export function RangePicker<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled,
}: {
  label: string;
  options: readonly RangeOption<T>[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (index: number) => {
    const next = options[(index + options.length) % options.length];
    if (!next) return;
    onChange(next.value);
    buttons.current[options.indexOf(next)]?.focus();
  };
  return (
    <div className="sh-range" role="radiogroup" aria-label={label}>
      {options.map((option, index) => {
        const on = option.value === value;
        return (
          <button
            key={option.value}
            ref={(el) => {
              buttons.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            disabled={disabled}
            className={cx("sh-range-opt", on && "is-active")}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight" || event.key === "ArrowDown") move(index + 1);
              else if (event.key === "ArrowLeft" || event.key === "ArrowUp") move(index - 1);
              else return;
              event.preventDefault();
            }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
