import { cx } from "../format";

export type View = "ladder" | "treemap" | "field" | "lines";

const VIEWS: { value: View; label: string; draw: string; dots?: boolean }[] = [
  { value: "ladder", label: "Ladder", draw: "M4 6H20M4 12H15M4 18H10" },
  { value: "treemap", label: "Treemap", draw: "M4 4H20V20H4ZM12 4V20M12 12H20" },
  { value: "field", label: "Field", draw: "M5.5 17h.01M11 8.5h.01M18 6h.01M17 15.5h.01M10.5 18.5h.01", dots: true },
  { value: "lines", label: "Lines", draw: "M4 17L9 11L13 14L20 5" },
];

/** The four ways to see the same companies. */
export function ViewPicker({ value, onChange }: { value: View; onChange: (view: View) => void }) {
  return (
    <div className="sh-ex-views" role="group" aria-label="View">
      {VIEWS.map(({ value: view, label, draw, dots }) => (
        <button key={view} type="button" aria-pressed={view === value} onClick={() => onChange(view)}>
          <svg viewBox="0 0 24 24" width={18} height={18} aria-hidden className={cx(dots && "is-dots")}>
            <path d={draw} />
          </svg>
          {label}
        </button>
      ))}
    </div>
  );
}
