"use client";

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { MAX_ACTIVE_ALERT_MONITORS } from "~/@/config/plan-limits";
import { useSubscription } from "~/@/hooks/use-subscription";
import { alertName, alertsOf } from "~/@/lib/uplift/alert-copy";
import { deleteAlertMonitor, setAlertMonitorStatus } from "~/app/actions/alerts";
import {
  ALERT_EVENTS_QUERY_KEY,
  ALERT_MONITORS_QUERY_KEY,
  skippedDeliveryNotice,
  type AlertMonitorView,
} from "~/app/alerts/alert-model";
import { cx, shortDate } from "../format";
import { Icon, SectorIcon, TextLink } from "../primitives";
import { StockLogo } from "../stock-logo";
import { GetPremium } from "./alert-choices";
import { Say, Switch, reasonOf } from "./parts";

export const nameOf = (names: ReadonlyMap<string, string>, code: string) => names.get(code) ?? code;

/** The account's alerts, a company or an industry at a time. */
export function AlertList({
  monitors,
  names,
  verified,
  onChange,
}: {
  monitors: readonly AlertMonitorView[];
  /** Company names by code, where they are known. */
  names: ReadonlyMap<string, string>;
  verified: boolean;
  /** Opens an alert to change its level. */
  onChange: (monitor: AlertMonitorView, name: string) => void;
}) {
  const { isPremium, isLoading, failed } = useSubscription();
  const heading = useRef<HTMLHeadingElement>(null);
  const groups = new Map<string, AlertMonitorView[]>();
  for (const monitor of monitors) {
    const key = `${monitor.scope} ${monitor.target}`;
    groups.set(key, [...(groups.get(key) ?? []), monitor]);
  }
  const active = monitors.filter(({ status }) => status === "active").length;
  const ended = !isLoading && !failed && !isPremium && active > 0;

  return (
    <section id="your-alerts" className="sh-al-tile sh-al-mine" aria-labelledby="your-alerts-title">
      <div className="sh-al-head">
        <h2 id="your-alerts-title" ref={heading} tabIndex={-1}>
          Your alerts
        </h2>
        {monitors.length > 0 && (
          <p>
            {active} of {MAX_ACTIVE_ALERT_MONITORS}
          </p>
        )}
      </div>
      {ended && (
        <GetPremium
          address="/alerts"
          title={`Your ${alertsOf(active)} ${active === 1 ? "is" : "are"} kept, but not sent.`}
          go="Renew Premium"
        >
          {active === 1 ? "It starts again as soon as you renew." : "They start again as soon as you renew."}
        </GetPremium>
      )}
      {monitors.length === 0 ? (
        <Say title="None yet.">Choose a company or an industry above to set up the first.</Say>
      ) : (
        [...groups].map(([key, group]) => {
          const { scope, target } = group[0]!;
          const name = scope === "stock" ? nameOf(names, target) : target;
          return (
            <div key={key} className="sh-al-group">
              {scope === "stock" ? (
                <StockLogo code={target} size={44} />
              ) : (
                <SectorIcon industry={target} size={44} />
              )}
              <div>
                <h3>
                  {scope === "stock" ? <TextLink href={`/shorts/${target}`}>{name}</TextLink> : name}
                </h3>
                <ul>
                  {group.map((monitor) => (
                    <AlertRow
                      key={monitor.id}
                      monitor={monitor}
                      name={name}
                      verified={verified}
                      onChange={() => onChange(monitor, name)}
                      // The row takes the keyboard's place with it when it goes.
                      onGone={() => heading.current?.focus()}
                    />
                  ))}
                </ul>
              </div>
            </div>
          );
        })
      )}
    </section>
  );
}

function AlertRow({
  monitor,
  name,
  verified,
  onChange,
  onGone,
}: {
  monitor: AlertMonitorView;
  name: string;
  verified: boolean;
  onChange: () => void;
  onGone: () => void;
}) {
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<string | null>(null);
  const row = useRef<HTMLLIElement>(null);
  const active = monitor.status === "active";
  const rule = alertName(monitor);
  const notice = skippedDeliveryNotice(monitor.lastDeliveryState, { verified });
  const last = !active
    ? "Paused"
    : (notice?.label ??
      (monitor.lastEventReportDate
        ? `Last email ${shortDate(monitor.lastEventReportDate)}${monitor.lastDeliveryState === "failed" ? ", not delivered" : ""}`
        : "No email yet"));

  const settle = () => {
    void queryClient.invalidateQueries({ queryKey: ALERT_EVENTS_QUERY_KEY });
    return queryClient.invalidateQueries({ queryKey: ALERT_MONITORS_QUERY_KEY });
  };
  const turn = async () => {
    setBusy(true);
    setWrong(null);
    const answer = await setAlertMonitorStatus(monitor.id, active ? "paused" : "active").catch(
      () => ({ ok: false as const, error: "" }),
    );
    if (!answer.ok) {
      setWrong(
        `Still ${active ? "on" : "paused"}. ${reasonOf(answer.error) ?? "That didn’t save, so try again."}`,
      );
    } else await settle();
    setBusy(false);
  };
  const stop = async () => {
    setBusy(true);
    setWrong(null);
    const answer = await deleteAlertMonitor(monitor.id).catch(() => ({ ok: false as const }));
    if (answer.ok) {
      onGone();
      await settle();
    } else {
      setAsking(false);
      setWrong("Still here. That didn’t save, so try again.");
    }
    setBusy(false);
  };

  if (asking) {
    return (
      <li ref={row} className="is-asking">
        <Ask
          name={name}
          onStop={() => void stop()}
          busy={busy}
          onKeep={() => {
            setAsking(false);
            // Back to the button that asked, once it is drawn again.
            requestAnimationFrame(() => row.current?.querySelector<HTMLElement>(".sh-al-x")?.focus());
          }}
        />
      </li>
    );
  }
  return (
    <li ref={row} className={cx(!active && "is-off")}>
      <span>
        {monitor.scope === "stock" && monitor.condition === "short-interest-above" ? (
          <button type="button" className="sh-al-link" aria-label={`Change ${name}: ${rule}`} onClick={onChange}>
            {rule}
          </button>
        ) : (
          <b>{rule}</b>
        )}
        <small role={wrong ? "alert" : undefined}>
          {wrong ?? last}
          {!wrong && monitor.cadence === "Weekly" && active && ", once a week"}
        </small>
      </span>
      <Switch on={active} busy={busy} label={`${name}: ${rule}`} onChange={() => void turn()} />
      <button type="button" className="sh-al-x" aria-label={`Stop watching ${name}: ${rule}`} onClick={() => setAsking(true)}>
        <Icon name="close" size={18} />
      </button>
    </li>
  );
}

/** Asked in the row itself. The keyboard starts on the answer that changes nothing. */
function Ask({
  name,
  busy,
  onKeep,
  onStop,
}: {
  name: string;
  busy: boolean;
  onKeep: () => void;
  onStop: () => void;
}) {
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => keep.current?.focus(), []);
  return (
    <Say
      title={`Stop watching ${name} for this?`}
      action={
        <>
          <button type="button" className="sh-al-plain" aria-disabled={busy || undefined} onClick={() => !busy && onStop()}>
            Stop watching
          </button>
          <button ref={keep} type="button" className="sh-al-link" onClick={onKeep}>
            Keep it
          </button>
        </>
      }
    >
      Its past emails leave the list too.
    </Say>
  );
}
