"use client";

import { useEffect, useRef, useState } from "react";
import { alertName, alertsAre, alertsOf } from "~/@/lib/uplift/alert-copy";
import { GoButton, Mark, Say, reasonOf } from "./parts";
import type { AlertResult, AlertSetup } from "./use-alert-setup";

/** What came of the press: all on, some on, or on before. */
export function AlertSaved({ setup, result }: { setup: AlertSetup; result: AlertResult }) {
  const box = useRef<HTMLElement>(null);
  const [stuck, setStuck] = useState(false);
  const { watch, outcomes, emailed } = result;
  const fresh = outcomes.filter(({ id }) => id);
  const missed = outcomes.filter(({ id, had }) => !id && !had);
  // The tiles that were pressed are gone, and the keyboard's place with them.
  useEffect(() => box.current?.focus(), []);

  return (
    <section ref={box} tabIndex={-1} className="sh-al-tile sh-al-saved" role="status" aria-label="Your new alerts">
      {missed.length > 0 ? (
        <>
          <h2>
            {alertsAre(outcomes.length - missed.length)} on for {watch.name}
          </h2>
          <ul className="sh-al-rows">
            {outcomes.map(({ condition, threshold, id, had, error }) => (
              <li key={condition}>
                <Mark done={!!(id ?? had)} />
                <span>
                  <b>{alertName({ scope: watch.scope, condition, threshold })}</b>
                  <small>{id ? "On" : had ? "On already" : (reasonOf(error) ?? "Didn’t save")}</small>
                </span>
              </li>
            ))}
          </ul>
          <GoButton wide busy={setup.saving > 0} onClick={() => void setup.again()}>
            {setup.saving > 0
              ? `Turning on ${alertsOf(setup.saving)}`
              : missed.length === 1
                ? "Try that one again"
                : "Try those again"}
          </GoButton>
        </>
      ) : fresh.length === 0 ? (
        <Say
          title="You’re already watching this."
          action={
            <a className="sh-al-plain" href="#your-alerts">
              See your alerts
            </a>
          }
        >
          {`${watch.name}: ${outcomes
            .map(({ condition, threshold }) => alertName({ scope: watch.scope, condition, threshold }))
            .join(", ")}.`}
        </Say>
      ) : (
        <Say
          title={`${alertsAre(fresh.length)} on for ${watch.name}.`}
          action={
            <button
              type="button"
              className="sh-al-plain"
              aria-disabled={setup.saving > 0 || undefined}
              onClick={() => {
                setStuck(false);
                void setup.undo().then((done) => done === false && setStuck(true));
              }}
            >
              Undo
            </button>
          }
        >
          {stuck
            ? "That didn’t undo. You can stop them in the list below."
            : emailed
              ? "The first could come with the next report."
              : "We can’t email them yet. Confirm your address below first."}
        </Say>
      )}
    </section>
  );
}

/** An alert has another level. */
export function LevelMoved({ name, level }: { name: string; level: number }) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => box.current?.focus(), []);
  return (
    <section ref={box} tabIndex={-1} className="sh-al-tile sh-al-saved" role="status" aria-label="The changed alert">
      <Say title={`You’ll hear when ${name} goes above ${level}%.`}>
        What it has already sent you stays in the list.
      </Say>
    </section>
  );
}
