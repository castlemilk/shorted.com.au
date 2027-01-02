"use client";

import { AlertChoices } from "./alert-choices";
import { AlertLevel, SaveLevel } from "./alert-level";
import { AlertSaved, LevelMoved } from "./alert-saved";
import type { useAlertSetup } from "./use-alert-setup";

/** What follows a choice: the level on its chart, the other alerts, and what came of turning them on. */
export function SetUp({ setup }: { setup: ReturnType<typeof useAlertSetup> }) {
  const { watch, result, unlevelled, moved, editing } = setup;
  return (
    <>
      {result && <AlertSaved setup={setup} result={result} />}
      {moved && !watch && !result && <LevelMoved {...moved} />}
      {watch?.scope === "stock" && !unlevelled && <AlertLevel setup={setup} />}
      {watch && (editing ? <SaveLevel setup={setup} /> : <AlertChoices setup={setup} />)}
    </>
  );
}
