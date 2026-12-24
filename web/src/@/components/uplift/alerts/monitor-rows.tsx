"use client";

import { useEffect, useRef, useState } from "react";
import {
  deliveryCopy,
  formatReportDate,
  skippedDeliveryNotice,
  type AlertMonitorView,
} from "~/app/alerts/alert-model";
import { alertName } from "~/@/lib/uplift/alert-copy";
import { cx } from "../format";
import { Button, SectorIcon, TextLink } from "../primitives";
import { StockLogo } from "../stock-logo";

/** One row for each alert, with its pause and its delete. */
export function MonitorRows({
  monitors,
  busyId,
  verified,
  onToggle,
  onDelete,
}: {
  monitors: readonly AlertMonitorView[];
  busyId?: string;
  /** Whether the account's address is verified, so an alert that was not emailed can say why. */
  verified: boolean;
  onToggle: (monitor: AlertMonitorView) => void;
  onDelete: (monitor: AlertMonitorView) => void;
}) {
  return (
    <ul className="sh-card sh-mon-list">
      {monitors.map((monitor) => (
        <MonitorRow
          key={monitor.id}
          monitor={monitor}
          busy={busyId === monitor.id}
          verified={verified}
          onToggle={() => onToggle(monitor)}
          onDelete={() => onDelete(monitor)}
        />
      ))}
    </ul>
  );
}

function MonitorRow({
  monitor,
  busy,
  verified,
  onToggle,
  onDelete,
}: {
  monitor: AlertMonitorView;
  busy: boolean;
  verified: boolean;
  onToggle: () => void;
  onDelete: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const active = monitor.status === "active";
  const name = alertName(monitor);
  const which = `${name}, ${monitor.target}`;
  const cadence = monitor.cadence.toLowerCase();
  const anyCompany = monitor.scope === "industry" && monitor.condition !== "new-top-ten-entry";
  const row = useRef<HTMLLIElement>(null);
  const notice = skippedDeliveryNotice(monitor.lastDeliveryState, { verified });

  return (
    <li className="sh-mon-row" ref={row}>
      <div className="sh-mon-what">
        <b>{name}</b>
        <span className="sh-muted">
          {anyCompany ? `Any company in the industry, checked ${cadence}` : `Checked ${cadence}`}
        </span>
      </div>
      <span className="sh-iconcell">
        {monitor.scope === "stock" ? (
          <>
            <StockLogo code={monitor.target} size={24} />
            <TextLink className="sh-mono" href={`/shorts/${monitor.target}`}>
              {monitor.target}
            </TextLink>
          </>
        ) : (
          <>
            <SectorIcon industry={monitor.target} size={24} />
            {monitor.target}
          </>
        )}
      </span>
      <div className="sh-mon-last">
        {monitor.lastEventReportDate ? (
          <>
            <span>Last fired {formatReportDate(monitor.lastEventReportDate)}</span>
            <span className="sh-muted">{deliveryCopy(monitor.lastDeliveryState)}</span>
          </>
        ) : (
          <span className="sh-muted">Has not fired</span>
        )}
      </div>
      <span className={cx("sh-badge", active ? "sh-badge--rise" : "sh-badge--outline")}>
        {active ? "On" : "Paused"}
      </span>
      {asking ? (
        <ConfirmDelete
          name={which}
          onKeep={() => {
            setAsking(false);
            // Back to the button that asked, once it is drawn again.
            requestAnimationFrame(() =>
              row.current?.querySelector<HTMLButtonElement>(".sh-mon-acts button:last-child")?.focus(),
            );
          }}
          onDelete={() => {
            setAsking(false);
            onDelete();
          }}
        />
      ) : (
        <div className="sh-mon-acts">
          <Button
            size="sm"
            disabled={busy}
            onClick={onToggle}
            aria-label={`${active ? "Pause" : "Resume"} ${which}`}
          >
            {busy ? "Saving" : active ? "Pause" : "Resume"}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => setAsking(true)}
            aria-label={`Delete ${which}`}
          >
            Delete
          </Button>
        </div>
      )}
      {notice && (
        <p className="sh-mon-notice">
          <span className="sh-badge sh-badge--warn">{notice.label}</span>
          <span>
            {notice.detail}
            {notice.needsVerification && (
              <>
                {" "}
                <a className="sh-lnk" href="#email-verification">
                  Verify now
                </a>
              </>
            )}
          </span>
        </p>
      )}
    </li>
  );
}

/** Asked in the row itself. The focus starts on the answer that changes nothing. */
function ConfirmDelete({
  name,
  onKeep,
  onDelete,
}: {
  name: string;
  onKeep: () => void;
  onDelete: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector("button")?.focus();
  }, []);
  return (
    <div className="sh-mon-ask" role="group" aria-label={`Delete ${name}?`} ref={box}>
      <p>
        <b>Delete this alert?</b> {name} will be removed along with its alert history. This cannot be
        undone.
      </p>
      <div className="sh-actions">
        <Button size="sm" onClick={onKeep}>
          Keep alert
        </Button>
        <Button size="sm" variant="ghost" className="sh-btn--danger" onClick={onDelete}>
          Delete alert
        </Button>
      </div>
    </div>
  );
}
