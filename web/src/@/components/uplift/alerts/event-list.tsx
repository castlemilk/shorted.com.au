"use client";

import { useAlertEvents } from "~/app/alerts/use-alert-lists";
import { Icon } from "../primitives";
import { EventRows } from "./event-rows";

/** The last alerts that fired on the account, newest report first. */
export function EventList() {
  const { status, signedIn, query } = useAlertEvents();

  if (status === "loading" || (signedIn && query.isPending)) {
    return <div className="sh-card sh-mon-wait" role="status" aria-label="Loading what has fired" />;
  }
  if (!signedIn) {
    return (
      <div className="sh-card">
        <p>Sign in to see what has set off your alerts.</p>
      </div>
    );
  }
  const result = query.data;
  if (!result?.ok) {
    return (
      <div className="sh-banner sh-banner--coral" role="alert">
        <Icon name="info" />
        <div>
          <p className="sh-banner-title">What has fired did not load</p>
          <p className="sh-banner-body">
            {result?.error ?? "Could not load recent alerts. Try again shortly."}
          </p>
        </div>
      </div>
    );
  }
  if (result.events.length === 0) {
    return (
      <div className="sh-empty">
        <p>
          Nothing has fired yet. Each new ASIC report is checked against your alerts, and any that fire are
          listed here.
        </p>
      </div>
    );
  }
  return <EventRows events={result.events} />;
}
