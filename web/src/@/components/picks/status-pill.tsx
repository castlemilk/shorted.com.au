import { cn } from "~/@/lib/utils";
import { STATUS_LABELS } from "~/@/lib/strategies/shortlist";
import type { PickStatus } from "~/@/lib/strategies/types";

/**
 * A status as an indicator lamp: lit (triggered, every core rule passes),
 * armed (setup, hollow amber: only the trigger is missing) or standby
 * (watch, hollow muted, unknown dashed: a rule cannot be tested yet). Square, so it is never mistaken for the round rule
 * dots; decorative, so the word beside it stays the carrier of meaning.
 */
export function StatusLamp({ status }: { status: PickStatus }) {
  return (
    <span
      aria-hidden="true"
      data-status-lamp={status}
      className={cn(
        "h-1.5 w-1.5 shrink-0 rounded-[1px]",
        status === "triggered" && "bg-primary",
        status === "setup" && "border border-primary/70",
        status === "watch" && "border border-muted-foreground/60",
        status === "unknown" && "border border-dashed border-muted-foreground/70",
      )}
    />
  );
}

export function StatusPill({ status }: { status: PickStatus }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-sm border px-1.5 py-0.5 text-[11px] font-medium uppercase leading-none tracking-[0.12em]",
        status === "triggered" && "border-primary/50 bg-primary/10 text-primary",
        status === "setup" && "border-input text-foreground",
        status === "watch" && "border-border text-muted-foreground",
        status === "unknown" && "border-dashed border-muted-foreground/70 text-muted-foreground",
      )}
    >
      <StatusLamp status={status} />
      {STATUS_LABELS[status]}
    </span>
  );
}
