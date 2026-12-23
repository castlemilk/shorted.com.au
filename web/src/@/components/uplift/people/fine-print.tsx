import type { ReactNode } from "react";

/** A one-line claim, with how it was counted folded under it. It is in the HTML either way. */
export function FinePrint({ lead, summary, children }: { lead?: ReactNode; summary: string; children: ReactNode }) {
  return (
    <div className="sh-people-notes">
      {lead && <p className="sh-people-note">{lead}</p>}
      <details className="sh-people-more">
        <summary>{summary}</summary>
        <div className="sh-people-notes">{children}</div>
      </details>
    </div>
  );
}
