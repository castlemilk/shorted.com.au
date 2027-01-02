"use client";

import { AlertChoices } from "./alert-choices";
import { AlertLevel } from "./alert-level";
import { AlertSaved } from "./alert-saved";
import type { useAlertSetup } from "./use-alert-setup";

/** What follows a choice: the level on its chart, the other alerts, and what came of turning them on. */
export function SetUp({ setup }: { setup: ReturnType<typeof useAlertSetup> }) {
  const { watch, result, unlevelled } = setup;
  return (
    <>
      {result && <AlertSaved setup={setup} result={result} />}
      {watch?.scope === "stock" && !unlevelled && <AlertLevel setup={setup} />}
      {watch && <AlertChoices setup={setup} />}
    </>
  );
}
