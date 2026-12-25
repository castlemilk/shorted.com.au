"use client";

import { useUnsubscribe } from "~/app/unsubscribe/use-unsubscribe";
import { Button, ButtonLink } from "../primitives";
import { Spinner } from "./auth-parts";
import { Notice, Support } from "./notice";

/** The newsletter's unsubscribe link. Nothing is sent until the button is pressed. */
export function Unsubscribe({ token }: { token: string }) {
  const { state, handleUnsubscribe } = useUnsubscribe(token);

  if (!token) {
    return (
      <Notice icon="info" title="Unsubscribe">
        <p>
          This unsubscribe link is invalid or has expired. If you keep receiving emails, contact{" "}
          <Support />.
        </p>
      </Notice>
    );
  }
  if (state === "done") {
    return (
      <Notice
        icon="check"
        title="You've been unsubscribed"
        live="status"
        actions={<ButtonLink href="/">Return to Shorted</ButtonLink>}
      >
        <p>
          You won&apos;t receive any more newsletter emails from Shorted. You can resubscribe any time
          from the site.
        </p>
      </Notice>
    );
  }
  if (state === "error") {
    return (
      <Notice icon="info" title="Something went wrong" live="alert">
        <p>
          We couldn&apos;t process your unsubscribe request. Please try again or contact <Support />.
        </p>
      </Notice>
    );
  }
  const busy = state === "loading";
  return (
    <Notice
      icon="news"
      title="Unsubscribe"
      actions={
        <Button variant="primary" size="lg" className="sh-btn--mark" onClick={handleUnsubscribe} disabled={busy}>
          {busy && <Spinner />}
          {busy ? "Unsubscribing…" : "Unsubscribe me"}
        </Button>
      }
    >
      <p>Click the button below to unsubscribe from Shorted newsletters.</p>
    </Notice>
  );
}
