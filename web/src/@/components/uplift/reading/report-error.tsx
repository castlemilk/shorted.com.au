"use client";

import { useEffect } from "react";
import { reportFlaggrError } from "~/@/lib/analytics-events";
import { useRetry } from "../page/use-retry";
import { Button, ButtonLink, Icon } from "../primitives";

/** A report, or the list of them, that failed to load. */
export function ReportError({
  title,
  text,
  boundary,
  error,
  reset,
  list = true,
}: {
  title: string;
  text: string;
  boundary: string;
  error: Error & { digest?: string };
  reset: () => void;
  /** Offer the list of reports. */
  list?: boolean;
}) {
  const { retry, busy } = useRetry(reset);
  useEffect(() => {
    console.error("Report page error:", error);
    reportFlaggrError(error, { boundary, digest: error.digest });
  }, [boundary, error]);
  return (
    <main id="content" className="sh-page">
      <section className="sh-empty" role="alert">
        <span className="sh-empty-icon">
          <Icon name="info" size={26} />
        </span>
        <h1>{title}</h1>
        <p>{text}</p>
        <div className="sh-empty-actions">
          <Button variant="primary" icon="refresh" onClick={retry} disabled={busy} aria-busy={busy}>
            {busy ? "Trying again" : "Try again"}
          </Button>
          {list && (
            <ButtonLink href="/reports" icon="report">
              All reports
            </ButtonLink>
          )}
          <ButtonLink href="/">Go to the home page</ButtonLink>
        </div>
      </section>
    </main>
  );
}
