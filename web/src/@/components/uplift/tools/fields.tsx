"use client";

import { useId, useState, type ReactNode } from "react";
import { FunnelGatePrompt, UsageMeterPill } from "~/@/components/funnel/funnel-gate-prompt";
import type { UseFeatureGateResult } from "~/@/hooks/use-feature-gate";
import type { useCalculatorTicker } from "~/app/calculators/use-calculator-ticker";

export type Ticker = ReturnType<typeof useCalculatorTicker>;

/**
 * A figure to type, with no slider because it has no natural top. As in `RangeField`, the box
 * keeps what is being typed until it is a number in range.
 */
export function NumberField({
  label,
  value,
  min,
  max = Infinity,
  unit,
  prefix,
  hint,
  name,
  after,
  onChange,
}: {
  label: ReactNode;
  value: number;
  /** None means the figure can be below zero. */
  min?: number;
  max?: number;
  unit?: string;
  prefix?: string;
  hint?: ReactNode;
  /** The field's name for a screen reader, when the label is more than its words. */
  name?: string;
  after?: ReactNode;
  onChange: (value: number) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? String(value);
  return (
    <div className="sh-tools-num">
      <div className="sh-rfield-top">
        <label className="sh-field-label" htmlFor={id}>
          {label}
        </label>
        <span className="sh-tools-numbox">
          <span className="sh-rfield-box">
            {prefix && <span>{prefix}</span>}
            <input
              id={id}
              type="text"
              // A phone's number pad has no minus sign.
              inputMode={min === undefined ? "text" : "decimal"}
              aria-label={name}
              value={shown}
              size={Math.max(2, shown.length)}
              autoComplete="off"
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => {
                const text = event.currentTarget.value;
                setDraft(text);
                const next = Number(text.replace(/,/g, "").replace("−", "-"));
                if (text.trim() === "" || !Number.isFinite(next)) return;
                if (next >= (min ?? -Infinity)) onChange(Math.min(max, next));
              }}
              onBlur={() => setDraft(null)}
            />
            {unit && <span>{unit}</span>}
          </span>
          {after}
        </span>
      </div>
      {hint && <p className="sh-field-hint">{hint}</p>}
    </div>
  );
}

/** The stock a calculator is about. It counts against the visitor's limit once it is entered. */
export function TickerField({
  code,
  ticker,
  onCode,
}: {
  code: string;
  ticker: Ticker;
  onCode: (code: string) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(code);
  const commit = () =>
    ticker.commit(draft, (next) => {
      onCode(next);
      setDraft(next);
    });
  return (
    <div className="sh-field">
      <label className="sh-field-label" htmlFor={id}>
        ASX code
      </label>
      <input
        id={id}
        className="sh-input sh-tools-code"
        type="text"
        value={draft}
        maxLength={4}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        onChange={(event) => setDraft(event.currentTarget.value.toUpperCase().slice(0, 4))}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          commit();
        }}
      />
    </div>
  );
}

/** What is left of a metered feature. Nothing for a subscriber. */
export function Usage({ gate }: { gate: Pick<UseFeatureGateResult, "usage"> }) {
  return (
    <span className="sh-kept">
      <UsageMeterPill usage={gate.usage} />
    </span>
  );
}

/** The way on when a limit is reached. */
export function Limit({ gate }: { gate: UseFeatureGateResult }) {
  if (!gate.blockedGate) return null;
  return (
    <div className="sh-kept">
      <FunnelGatePrompt
        feature={gate.usage.feature}
        gate={gate.blockedGate}
        used={gate.usage.used}
        limit={gate.usage.limit}
        onDismiss={gate.dismissGate}
      />
    </div>
  );
}
