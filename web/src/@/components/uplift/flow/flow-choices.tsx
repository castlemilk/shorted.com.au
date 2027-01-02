import { Icon } from "../primitives";

/** One of a few, in a pill: what is measured, which year, or which part a phone shows. */
export function FlowSwitch<Value extends string | number>({
  label,
  options,
  value,
  onChange,
  wide,
}: {
  label: string;
  options: readonly { value: Value; label: string }[];
  value: Value;
  onChange: (value: Value) => void;
  /** The whole width of the chart, each option as wide as the next. */
  wide?: boolean;
}) {
  return (
    <div className={wide ? "sh-flow-seg sh-flow-steps" : "sh-flow-seg"} role="group" aria-label={label}>
      {options.map((one) => (
        <button key={one.value} type="button" aria-pressed={value === one.value} onClick={() => onChange(one.value)}>
          {one.label}
        </button>
      ))}
    </div>
  );
}

/** What is chosen, each name let go with a press. */
export function FlowCrumbs({ crumbs, onClear }: { crumbs: readonly { name: string; letGo: () => void }[]; onClear: () => void }) {
  if (crumbs.length === 0) return null;
  return (
    <ul className="sh-flow-crumbs" aria-label="Chosen">
      {crumbs.map(({ name, letGo }) => (
        <li key={name}>
          <button type="button" aria-label={`Let ${name} go`} onClick={letGo}>
            <span>{name}</span>
            <Icon name="close" size={14} />
          </button>
        </li>
      ))}
      <li>
        <button type="button" className="is-plain" onClick={onClear}>
          Show everything
        </button>
      </li>
    </ul>
  );
}
