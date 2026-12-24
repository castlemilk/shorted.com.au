"use client";

import { useId, useState } from "react";
import type { RangeSpec } from "~/@/lib/uplift/screener-fields";

/**
 * A range with two ends, each optional: one slider with two handles, and a box for each end
 * that takes any number. A handle at the end of the slider means no limit.
 */
export function RangePair({
  spec,
  low,
  high,
  onLow,
  onHigh,
}: {
  spec: RangeSpec;
  /** In the filter's own unit, which `spec.scale` turns into the one shown. */
  low?: number;
  high?: number;
  onLow: (value?: number) => void;
  onHigh: (value?: number) => void;
}) {
  const id = useId();
  const { label, unit, prefix, scale = 1 } = spec;
  const [min, max, step] = spec.slider;
  const shown = (value?: number) => (value === undefined ? undefined : value / scale);
  // Twelve digits: 1.1 million is 1,100,000 and not 1,100,000.0000000002.
  const stored = (value: number) => Number((value * scale).toPrecision(12));
  const inside = (value: number) => Math.max(min, Math.min(max, value));
  const from = inside(shown(low) ?? min);
  const to = inside(shown(high) ?? max);
  const share = (value: number) => `${(((value - min) / (max - min)) * 100).toFixed(1)}%`;
  const text = (value?: number) =>
    value === undefined ? "Any" : `${prefix ?? ""}${value}${unit ? ` ${unit}` : ""}`;

  return (
    <div className="sh-pair" role="group" aria-labelledby={id}>
      <span id={id} className="sh-field-label">
        {label}
      </span>
      <div className="sh-pair-boxes">
        <Bound
          label={`${label}, at least`}
          value={shown(low)}
          onChange={(value) => onLow(value === undefined ? undefined : stored(value))}
          prefix={prefix}
          unit={unit}
          signed={min < 0}
        />
        <span aria-hidden>to</span>
        <Bound
          label={`${label}, at most`}
          value={shown(high)}
          onChange={(value) => onHigh(value === undefined ? undefined : stored(value))}
          prefix={prefix}
          unit={unit}
          signed={min < 0}
        />
      </div>
      <div
        className="sh-pair-slider"
        style={{ "--lo": share(Math.min(from, to)), "--hi": share(to) } as React.CSSProperties}
      >
        <input
          className="sh-rfield-slider"
          type="range"
          aria-label={`${label}, at least, slider`}
          aria-valuetext={text(shown(low))}
          min={min}
          max={max}
          step={step}
          value={from}
          // Where both handles meet at the far end, this is the one that can still move.
          style={{ zIndex: from > (min + max) / 2 ? 2 : 1 }}
          onChange={(event) => {
            const value = Math.min(Number(event.currentTarget.value), to);
            onLow(value <= min ? undefined : stored(value));
          }}
        />
        <input
          className="sh-rfield-slider"
          type="range"
          aria-label={`${label}, at most, slider`}
          aria-valuetext={text(shown(high))}
          min={min}
          max={max}
          step={step}
          value={to}
          onChange={(event) => {
            const value = Math.max(Number(event.currentTarget.value), from);
            onHigh(value >= max ? undefined : stored(value));
          }}
        />
      </div>
    </div>
  );
}

/** One end, typed. It keeps what is being typed until it is a number; empty means no limit. */
function Bound({
  label,
  value,
  onChange,
  prefix,
  unit,
  signed,
}: {
  label: string;
  value?: number;
  onChange: (value?: number) => void;
  prefix?: string;
  unit?: string;
  signed: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <span className="sh-rfield-box">
      {prefix && <span>{prefix}</span>}
      <input
        type="text"
        // A phone's decimal keypad has no minus sign.
        inputMode={signed ? "text" : "decimal"}
        aria-label={label}
        placeholder="Any"
        autoComplete="off"
        value={draft ?? (value === undefined ? "" : String(value))}
        onChange={(event) => {
          const typed = event.currentTarget.value;
          setDraft(typed);
          const plain = typed.replace(/,/g, "").replace("−", "-").trim();
          if (plain === "") onChange(undefined);
          else if (Number.isFinite(Number(plain))) onChange(Number(plain));
        }}
        onBlur={() => setDraft(null)}
      />
      {unit && <span>{unit}</span>}
    </span>
  );
}
