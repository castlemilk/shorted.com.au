import { safeExternalHref } from "@/lib/safe-external-href";
import { sectionTitle } from "@/lib/typography";
import type { PoliticianAppointmentRow } from "~/server/parliament-v2";

const KIND_LABELS: Record<PoliticianAppointmentRow["appointmentKind"], string> = {
  ministry: "Ministry",
  shadow_ministry: "Shadow Ministry",
  committee: "Committee",
};

function formatSpan(start: string | null, end: string | null, isCurrent: boolean): string {
  if (start && end) return `${start} – ${end}`;
  if (start && isCurrent) return `${start} – present`;
  if (start) return `from ${start}`;
  if (end) return `until ${end}`;
  return isCurrent ? "Current" : "—";
}

export function ParliamentaryAppointments({
  appointments,
}: {
  appointments: PoliticianAppointmentRow[];
}) {
  if (appointments.length === 0) {
    return null;
  }

  const current = appointments.filter((a) => a.isCurrent);
  const former = appointments.filter((a) => !a.isCurrent);
  const sourceHref = safeExternalHref(
    appointments.find((a) => a.sourceUrl)?.sourceUrl ?? "https://handbook.aph.gov.au/",
  );

  return (
    <section
      aria-label="Parliamentary roles and committees"
      className="space-y-4 border-t border-border/60 pt-8"
    >
      <div className="space-y-1">
        <h2 className={sectionTitle}>Parliamentary Roles &amp; Committees</h2>
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          Official ministry, shadow ministry, and parliamentary committee
          appointments recorded verbatim from the Australian Parliamentary
          Handbook OData API (CC BY-NC-ND 4.0, facts only).
        </p>
      </div>

      {current.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            Current ({current.length})
          </h3>
          <ul className="divide-y divide-border/60 rounded-lg border bg-card">
            {current.map((item, idx) => (
              <li
                key={`curr-${item.appointmentKind}-${item.title}-${item.startDate ?? idx}`}
                className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-sm"
              >
                <div className="min-w-0">
                  <span className="font-medium text-foreground">{item.title}</span>
                  {item.role && item.role !== item.title && (
                    <span className="ml-2 text-xs text-muted-foreground">
                      {item.role}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 text-[11px] text-muted-foreground tabular-nums">
                  <span className="rounded border border-border/70 px-1.5 py-0.5 font-mono text-[10px]">
                    {KIND_LABELS[item.appointmentKind]}
                  </span>
                  <span>{formatSpan(item.startDate, item.endDate, item.isCurrent)}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {former.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer font-mono text-[11px] text-muted-foreground hover:text-foreground">
            Former appointments ({former.length})
          </summary>
          <ul className="mt-2 divide-y divide-border/60 rounded-lg border bg-card">
            {former.map((item, idx) => (
              <li
                key={`prev-${item.appointmentKind}-${item.title}-${item.startDate ?? idx}`}
                className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-2 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-medium text-foreground">{item.title}</span>
                  {item.role && item.role !== item.title && (
                    <span className="ml-2 text-muted-foreground">{item.role}</span>
                  )}
                </div>
                <div className="flex items-center gap-2 text-[11px] text-muted-foreground tabular-nums">
                  <span className="rounded border border-border/70 px-1.5 py-0.5 font-mono text-[10px]">
                    {KIND_LABELS[item.appointmentKind]}
                  </span>
                  <span>{formatSpan(item.startDate, item.endDate, item.isCurrent)}</span>
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}

      {sourceHref && (
        <p className="text-[11px] text-muted-foreground">
          Source:{" "}
          <a
            href={sourceHref}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-dotted underline-offset-2 hover:text-foreground"
          >
            Australian Parliamentary Handbook ↗
          </a>
        </p>
      )}
    </section>
  );
}
