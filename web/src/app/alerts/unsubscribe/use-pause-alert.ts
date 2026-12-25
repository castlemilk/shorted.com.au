"use client";

import { useState } from "react";

import {
  pauseAlertByToken,
  type PauseAlertByTokenResult,
} from "~/app/actions/alert-unsubscribe";
import { buildMonitorSummary } from "~/app/alerts/alert-model";

type ViewState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "paused"; summary: string }
  | { kind: "already-paused"; summary: string }
  | { kind: "invalid" }
  | { kind: "gone" }
  | { kind: "error" };

/** Pauses the alert a mailed link names, only when the reader presses the button. */
export function usePauseAlert(token: string) {
  const [state, setState] = useState<ViewState>(
    token ? { kind: "idle" } : { kind: "invalid" },
  );

  async function handlePause() {
    setState({ kind: "loading" });
    let result: PauseAlertByTokenResult;
    try {
      result = await pauseAlertByToken(token);
    } catch {
      setState({ kind: "error" });
      return;
    }

    if (!result.ok) {
      setState(
        result.reason === "invalid"
          ? { kind: "invalid" }
          : result.reason === "gone"
            ? { kind: "gone" }
            : { kind: "error" },
      );
      return;
    }

    const summary = buildMonitorSummary({
      target: result.monitor.target,
      scope: result.monitor.scope,
      condition: result.monitor.condition,
      threshold: result.monitor.threshold,
      cadence: result.monitor.cadence,
    });
    setState(
      result.alreadyPaused
        ? { kind: "already-paused", summary }
        : { kind: "paused", summary },
    );
  }

  return { state, handlePause };
}
