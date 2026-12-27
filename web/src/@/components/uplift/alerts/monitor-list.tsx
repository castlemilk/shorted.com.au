"use client";

import { useRef } from "react";
import dynamic from "next/dynamic";
import { useSession } from "next-auth/react";
import { formatReportDate } from "~/app/alerts/alert-model";
import { useAlertMonitors } from "~/app/alerts/use-alert-lists";
import { Icon, TextLink } from "../primitives";
import { MonitorRows } from "./monitor-rows";

const EmailVerificationPrompt = dynamic(
  () => import("~/@/components/email-verification-prompt").then((m) => m.EmailVerificationPrompt),
  { ssr: false, loading: () => null },
);

/** The account's alerts: what each waits for, when it last fired, and pausing or deleting it. */
export function MonitorList({ onDeleted }: { onDeleted?: (id: string) => void }) {
  const { status, signedIn, verified, query, actionError, busyId, statusMutation, deleteMutation } =
    useAlertMonitors();
  const list = useRef<HTMLDivElement>(null);

  if (status === "loading" || (signedIn && query.isPending)) {
    return <div className="sh-card sh-mon-wait" role="status" aria-label="Loading your alerts" />;
  }
  if (!signedIn) {
    return (
      <div className="sh-card">
        <p>
          <TextLink href="/signin?callbackUrl=%2Falerts">Sign in</TextLink> to see the alerts on your
          account.
        </p>
      </div>
    );
  }
  const result = query.data;
  if (!result?.ok) {
    return (
      <Failure title="Your alerts did not load">
        {result?.error ?? "Could not load your alerts. Try again shortly."}
      </Failure>
    );
  }

  return (
    <div className="sh-mon" ref={list} tabIndex={-1}>
      {actionError && <Failure title="That change was not made">{actionError}</Failure>}
      {result.monitors.length === 0 ? (
        <div className="sh-empty">
          <p>No alerts yet. Save one with the form above.</p>
        </div>
      ) : (
        <MonitorRows
          monitors={result.monitors}
          busyId={busyId}
          verified={verified}
          onToggle={({ id, status: now }) =>
            statusMutation.mutate({ id, next: now === "active" ? "paused" : "active" })
          }
          onDelete={({ id }) => {
            // The row is about to go, and the focus with it.
            list.current?.focus();
            deleteMutation.mutate(id, {
              onSuccess: (done) => {
                if (done.ok) onDeleted?.(id);
              },
            });
          }}
        />
      )}
      <DeliveryNote
        checked={
          result.checkedThroughReportDate
            ? `Latest ASIC report checked: ${formatReportDate(result.checkedThroughReportDate)}.`
            : "No ASIC report has been checked yet. The first check runs after the next report."
        }
      />
    </div>
  );
}

function Failure({ title, children }: { title: string; children: string }) {
  return (
    <div className="sh-banner sh-banner--coral" role="alert">
      <Icon name="info" />
      <div>
        <p className="sh-banner-title">{title}</p>
        <p className="sh-banner-body">{children}</p>
      </div>
    </div>
  );
}

/** Where the emails go, when the reports are checked, and the way to verify the address. */
function DeliveryNote({ checked }: { checked: string }) {
  const { data: session } = useSession();
  const email = session?.user?.email;
  const unverified = email && session?.user?.emailVerified !== true ? email : null;
  return (
    <div className="sh-mon-note">
      <p>
        {unverified
          ? `Verify ${unverified} to receive alert emails. Until it is verified, alerts are recorded here but not emailed.`
          : email
            ? `Alerts are emailed to ${email}.`
            : "Alerts are emailed to the address on your account."}{" "}
        We check hourly on business days and send once for each new ASIC report. ASIC publishes around
        11:30am Sydney time, for positions held four trading days earlier. Alerts need an active Premium
        subscription; while it is inactive, alerts are recorded here but not emailed.
      </p>
      {unverified && (
        <div className="sh-kept">
          <EmailVerificationPrompt id="email-verification" />
        </div>
      )}
      <p>{checked}</p>
    </div>
  );
}
