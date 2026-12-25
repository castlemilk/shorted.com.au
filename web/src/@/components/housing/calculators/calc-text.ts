import { splitMonths } from "@/lib/housing/mortgage-math";

/** How the housing calculators say a length of time or a date, for both looks of the page. */

export function fmtDuration(months: number): string {
  const { years, months: rem } = splitMonths(months);
  if (years === 0) return `${rem} mo`;
  if (rem === 0) return `${years} yr`;
  return `${years} yr ${rem} mo`;
}

function monthsAhead(months: number, month: "short" | "long"): string {
  const d = new Date();
  d.setMonth(d.getMonth() + months);
  return d.toLocaleDateString("en-AU", { month, year: "numeric" });
}

export const payoffDate = (months: number) => monthsAhead(months, "short");

/** When the savings reach the target. `null` months means never. */
export function depositReading(months: number | null): { when: string; sub: string } {
  if (months === null) {
    return { when: "Never", sub: "at this saving rate the target is out of reach" };
  }
  if (months === 0) return { when: "Now", sub: "your savings already cover the target" };
  return { when: fmtDuration(months), sub: `around ${monthsAhead(months, "long")}` };
}
