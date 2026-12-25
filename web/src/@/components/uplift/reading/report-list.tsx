"use client";

import { useState, type ReactNode } from "react";
import { ViewTabs } from "../page/view-tabs";
import { ReportRows, type ReportRow } from "./report-rows";

const KINDS = [
  { value: "all", label: "All" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "yearly", label: "Year in review" },
] as const;
type Kind = (typeof KINDS)[number]["value"];

/** The reports before the latest, all of them or one kind. Every one is in the page's HTML. */
export function ReportArchive({
  rows,
  notes,
}: {
  rows: readonly ReportRow[];
  /** What a kind's list leaves out. */
  notes: Partial<Record<Kind, ReactNode>>;
}) {
  const [kind, setKind] = useState<Kind>("all");
  const kinds = KINDS.filter(({ value }) => value === "all" || rows.some((row) => row.kind === value));
  const shown = kind === "all" ? rows : rows.filter((row) => row.kind === kind);
  return (
    <>
      <ViewTabs id="report-kind" label="Kind of report" options={kinds} value={kind} onChange={setKind} />
      <div id="report-kind-panel" role="tabpanel" aria-labelledby={`report-kind-${kind}`}>
        <ReportRows label="Earlier reports" rows={shown} />
      </div>
      {notes[kind] && <p className="sh-rd-note">{notes[kind]}</p>}
    </>
  );
}
