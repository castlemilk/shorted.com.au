"use client";

import { useRef } from "react";
import { cx } from "../format";

/**
 * Tabs over one panel on the page. The panel is the caller's, with `role="tabpanel"` and
 * `aria-labelledby={`${id}-${value}`}`. Links between pages are not tabs: use a nav.
 */
export function ViewTabs<T extends string>({
  id,
  label,
  options,
  value,
  onChange,
}: {
  id: string;
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (index: number) => {
    const at = (index + options.length) % options.length;
    const next = options[at];
    if (!next) return;
    onChange(next.value);
    buttons.current[at]?.focus();
  };
  return (
    <div className="sh-tabs" role="tablist" aria-label={label}>
      {options.map((option, index) => {
        const on = option.value === value;
        return (
          <button
            key={option.value}
            ref={(element) => {
              buttons.current[index] = element;
            }}
            id={`${id}-${option.value}`}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={`${id}-panel`}
            tabIndex={on ? 0 : -1}
            className={cx("sh-tab", on && "is-active")}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight") move(index + 1);
              else if (event.key === "ArrowLeft") move(index - 1);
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
