"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { canonicalSlug, parsePair } from "~/app/compare/[pair]/pair-code";
import { Button } from "../primitives";

/** Two ASX codes, and the page that compares them. */
export function PairPicker() {
  const router = useRouter();
  const [codes, setCodes] = useState({ first: "", second: "" });
  const [failed, setFailed] = useState(false);
  const field = (name: "first" | "second", label: string, example: string) => (
    <label className="sh-field">
      <span className="sh-field-label">{label}</span>
      <input
        className="sh-input"
        name={name}
        value={codes[name]}
        placeholder={example}
        maxLength={4}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        aria-invalid={failed}
        aria-describedby={failed ? "pair-picker-error" : undefined}
        onChange={(event) => {
          const value = event.currentTarget.value;
          setFailed(false);
          setCodes((current) => ({ ...current, [name]: value }));
        }}
      />
    </label>
  );
  return (
    <form
      className="sh-card sh-mk-pick"
      aria-label="Compare two stocks"
      onSubmit={(event) => {
        event.preventDefault();
        const pair = parsePair(`${codes.first.trim()}-vs-${codes.second.trim()}`);
        if (pair) router.push(`/compare/${canonicalSlug(...pair)}`);
        else setFailed(true);
      }}
    >
      {field("first", "First stock", "ASX code, such as NXT")}
      {field("second", "Second stock", "ASX code, such as WTC")}
      <Button type="submit" variant="primary" icon="compare">
        Compare
      </Button>
      {failed && (
        <p id="pair-picker-error" role="alert" className="sh-field-error">
          Enter two different ASX codes of three or four letters or numbers.
        </p>
      )}
    </form>
  );
}
