"use client";

import { useRetry } from "~/@/components/uplift/page/use-retry";
import { Button, ButtonLink, Icon } from "~/@/components/uplift/primitives";
import { usePageError } from "~/@/hooks/use-page-error";

/** A failed read or a fault on an uplift page. The header and footer stay. */
export default function UpliftError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { retry, busy } = useRetry(reset);
  const tryAgain = usePageError(
    error,
    { boundary: "uplift-page-error", label: "Uplift page error:" },
    retry,
  );
  return (
    <main id="content" className="sh-page">
      <section className="sh-empty" role="alert">
      <span className="sh-empty-icon">
        <Icon name="info" size={26} />
      </span>
      <h1>This page did not load</h1>
      <p>Our data may be busy for a moment. Try again, or start from the home page.</p>
      <div className="sh-empty-actions">
        <Button variant="primary" icon="refresh" onClick={tryAgain} disabled={busy} aria-busy={busy}>
          {busy ? "Trying again" : "Try again"}
        </Button>
        <ButtonLink href="/">Go to the home page</ButtonLink>
      </div>
      </section>
    </main>
  );
}
