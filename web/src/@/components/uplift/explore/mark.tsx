"use client";

import type { CSSProperties, KeyboardEvent, MouseEvent, ReactNode } from "react";
import { isPlainLeftClick } from "~/@/lib/utils";
import { toneOf, type Company } from "~/@/lib/uplift/explore";
import { cx } from "../format";
import { spoken } from "./ladder";

/**
 * A company in a drawing: a tile, a dot, or the name at the end of a line. The drawing is one stop
 * for the keyboard, on the chosen company, and the arrow keys go from one to the next.
 */
export function Mark({
  company,
  on,
  stop,
  dim,
  periodName,
  className,
  style,
  children,
  onPick,
}: {
  company: Company;
  on: boolean;
  /** Whether Tab lands here. */
  stop: boolean;
  /** Not one of those asked for. */
  dim?: boolean;
  periodName: string;
  className: string;
  style: CSSProperties;
  children?: ReactNode;
  onPick: (code: string) => void;
}) {
  return (
    <a
      href={`/shorts/${company.code}`}
      role="button"
      aria-pressed={on}
      aria-label={spoken(company, periodName)}
      title={company.name}
      data-code={company.code}
      data-tone={toneOf(company)}
      tabIndex={stop ? 0 : -1}
      className={cx("sh-ex-mark", className, on && "is-on", dim && "is-dim")}
      style={style}
      onClick={(event: MouseEvent) => {
        if (!isPlainLeftClick(event)) return;
        event.preventDefault();
        event.stopPropagation();
        onPick(company.code);
      }}
      onKeyDown={(event: KeyboardEvent<HTMLElement>) => {
        if (event.key === " ") {
          event.preventDefault();
          onPick(company.code);
          return;
        }
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
        if (!step) return;
        event.preventDefault();
        const marks = [...(event.currentTarget.closest("[data-marks]")?.querySelectorAll<HTMLElement>(".sh-ex-mark") ?? [])];
        marks[marks.indexOf(event.currentTarget) + step]?.focus();
      }}
    >
      {children}
    </a>
  );
}
