import { type DailyShortPoint } from "~/app/actions/getDailyShortSeries";

/** ASX codes are 1-4 alphanumerics. Checked before any fetch. */
export const STOCK_CODE_PATTERN = /^[A-Z0-9]{1,4}$/;

export function shortObservationOnDate(
  latest: DailyShortPoint | undefined,
  asOf: Date | null,
): DailyShortPoint | undefined {
  return latest && asOf && latest.date === asOf.toISOString().slice(0, 10)
    ? latest
    : undefined;
}
