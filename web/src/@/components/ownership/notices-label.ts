/**
 * What the notices' control says. GetInstitution serves a holder's newest 100 notices,
 * so a holder with more on record (State Street has 1,117) is told how many
 * it shows instead of "all".
 */
export function showNoticesLabel(served: number, onRecord: number | undefined): string {
  return onRecord !== undefined && onRecord > served
    ? `Show the latest ${served} of ${onRecord.toLocaleString("en-AU")} notices`
    : `Show all ${served} notices`;
}
