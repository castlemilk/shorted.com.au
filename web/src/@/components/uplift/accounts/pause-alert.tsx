"use client";

import { usePauseAlert } from "~/app/alerts/unsubscribe/use-pause-alert";
import { Button, TextLink } from "../primitives";
import { Spinner } from "./auth-parts";
import { Notice, Support } from "./notice";

const Alerts = () => <TextLink href="/alerts">your alerts</TextLink>;

/** The pause link in an alert email. Nothing is paused until the button is pressed. */
export function PauseAlert({ token }: { token: string }) {
  const { state, handlePause } = usePauseAlert(token);

  switch (state.kind) {
    case "invalid":
      return (
        <Notice icon="info" title="This link is not valid">
          <p>
            This pause link is invalid or has expired. You can manage every alert at <Alerts />. If
            you keep receiving alert emails, contact <Support />.
          </p>
        </Notice>
      );
    case "paused":
      return (
        <Notice icon="check" title="Alert paused" live="status">
          <p>
            {state.summary}. You can resume it any time at <Alerts />.
          </p>
        </Notice>
      );
    case "already-paused":
      return (
        <Notice icon="check" title="This alert was already paused" live="status">
          <p>
            {state.summary}. Nothing changed. You can resume it any time at <Alerts />.
          </p>
        </Notice>
      );
    case "gone":
      return (
        <Notice icon="check" title="That alert no longer exists" live="status">
          <p>
            Nothing more to do. It was deleted, so no more emails will be sent for it. You can manage
            your other alerts at <Alerts />.
          </p>
        </Notice>
      );
    case "error":
      return (
        <Notice
          icon="info"
          title="Something went wrong"
          live="alert"
          actions={
            <Button variant="primary" size="lg" onClick={handlePause}>
              Try again
            </Button>
          }
        >
          <p>
            We could not pause this alert. Try again, or manage it at <Alerts />. If it keeps failing,
            contact <Support />.
          </p>
        </Notice>
      );
    case "idle":
    case "loading": {
      const busy = state.kind === "loading";
      return (
        <Notice
          icon="alert"
          title="Pause this alert?"
          actions={
            <Button variant="primary" size="lg" className="sh-btn--mark" onClick={handlePause} disabled={busy}>
              {busy && <Spinner />}
              {busy ? "Pausing…" : "Pause this alert"}
            </Button>
          }
        >
          <p>
            The alert stays paused, and no more emails are sent for it, until you resume it at{" "}
            <Alerts />.
          </p>
        </Notice>
      );
    }
  }
}
