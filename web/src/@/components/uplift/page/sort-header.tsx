"use client";

/** The order a table is in. */
export interface Sort<K extends string> {
  key: K;
  down: boolean;
}

/** A column heading that sorts: the first press puts the largest first, the next turns it over. */
export function SortHeader<K extends string>({
  name,
  label,
  sort,
  onSort,
  num,
}: {
  name: K;
  label: string;
  sort: Sort<K>;
  onSort: (sort: Sort<K>) => void;
  /** A column of figures, set to the right. */
  num?: boolean;
}) {
  const on = sort.key === name;
  return (
    <th
      scope="col"
      className={num ? "is-num" : undefined}
      aria-sort={on ? (sort.down ? "descending" : "ascending") : "none"}
    >
      <button
        type="button"
        className="sh-sort"
        onClick={() => onSort({ key: name, down: on ? !sort.down : true })}
      >
        {label}
        {on && (
          <span className="sh-sort-mark" aria-hidden>
            {sort.down ? "↓" : "↑"}
          </span>
        )}
      </button>
    </th>
  );
}
