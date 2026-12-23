"use client";

import { useRef, useState, type KeyboardEvent } from "react";

import { cn } from "~/@/lib/utils";
import {
  rangeOption,
  rangeOptionActive,
  rangeOptionSize,
  rangeTrack,
  type RangeSize,
} from "~/@/components/ui/range-links";

export interface RangeOption<T extends string = string> {
  value: T;
  label: string;
}

export interface RangePickerProps<T extends string> {
  items: readonly RangeOption<T>[];
  /** The chosen value, when the caller owns it (pair with `onChange`). */
  value?: T;
  /** The first chosen value, when the picker owns it. */
  defaultValue?: T;
  /** Called with the new value each time the choice changes. */
  onChange?: (value: T) => void;
  /** The radio group's accessible name. */
  label?: string;
  size?: RangeSize;
  className?: string;
}

/**
 * Pick one of a few options in place, most often a time range (DESIGN.md,
 * `RangePicker`): a sunken track of mono labels, the chosen one raised.
 *
 * A radio group by the ARIA pattern: one tab stop (the checked option, or
 * the first when none is), arrow keys move the choice and select as they go
 * (wrapping at the ends), Home and End jump to the first and last. Controlled
 * with `value` + `onChange`, or uncontrolled with `defaultValue`.
 *
 * When each option is its own URL, use `RangeLinks` (a server component).
 */
export function RangePicker<T extends string>({
  items,
  value,
  defaultValue,
  onChange,
  label = "Time range",
  size = "sm",
  className,
}: RangePickerProps<T>) {
  const [own, setOwn] = useState<T | undefined>(defaultValue);
  const controlled = value !== undefined;
  const current = controlled ? value : own;
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const checkedIndex = items.findIndex((item) => item.value === current);
  const tabStop = checkedIndex >= 0 ? checkedIndex : 0;

  const choose = (index: number) => {
    const item = items[index];
    if (!item) return;
    if (!controlled) setOwn(item.value);
    if (item.value !== current) onChange?.(item.value);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const count = items.length;
    if (count === 0) return;
    const from = refs.current.findIndex((el) => el === event.target);
    const at = from >= 0 ? from : tabStop;
    let next: number;
    switch (event.key) {
      case "ArrowRight":
      case "ArrowDown":
        next = (at + 1) % count;
        break;
      case "ArrowLeft":
      case "ArrowUp":
        next = (at - 1 + count) % count;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = count - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    refs.current[next]?.focus();
    choose(next);
  };

  return (
    // The group is not a tab stop on purpose: focus lives on one radio at a
    // time (roving tabindex), and the group handles the arrow keys for it.
    // eslint-disable-next-line jsx-a11y/interactive-supports-focus
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cn(rangeTrack, className)}
    >
      {items.map((item, index) => {
        const checked = index === checkedIndex;
        return (
          <button
            key={item.value}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={index === tabStop ? 0 : -1}
            onClick={() => choose(index)}
            className={cn(rangeOption, rangeOptionSize[size], checked && rangeOptionActive)}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
