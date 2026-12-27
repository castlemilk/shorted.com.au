/** ASIC publishes a report four trading days after its date, so no report is newer than this. */
const YOUNGEST_MS = 3 * 86_400_000;

/**
 * The date of the ASIC report behind some figures, or null when it is not known. The shared top
 * list answers with the present moment when it holds no report, and a page that prints that says
 * "as of" a day no report exists for.
 */
export function asicDate(value: string | null | undefined, now = Date.now()): string | null {
  const at = value ? Date.parse(value) : NaN;
  return Number.isFinite(at) && now - at >= YOUNGEST_MS ? value! : null;
}
