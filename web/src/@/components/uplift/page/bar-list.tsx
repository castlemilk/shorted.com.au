import type { ReactNode } from "react";
import { cx } from "../format";

/** Horizontal bars, longest first as given. The first is the coral one unless `mark` names another. */
export function BarList({
  label,
  items,
  mark,
}: {
  label: string;
  items: readonly { key: string; name: ReactNode; value: number; text: ReactNode }[];
  /** The key of the bar the page is about. `null` marks none. */
  mark?: string | null;
}) {
  const top = Math.max(...items.map(({ value }) => value), 0) || 1;
  const marked = mark === undefined ? items[0]?.key : mark;
  return (
    <ul className="sh-hbars" aria-label={label}>
      {items.map((item) => (
        <li key={item.key} className={cx("sh-hbar", item.key === marked && "is-hl")}>
          <span className="sh-hbar-label">{item.name}</span>
          <span className="sh-hbar-track" aria-hidden>
            <span
              className="sh-hbar-fill"
              style={{ width: `${Math.max(0, (item.value / top) * 100).toFixed(1)}%` }}
            />
          </span>
          <span className="sh-hbar-val sh-num">{item.text}</span>
        </li>
      ))}
    </ul>
  );
}
