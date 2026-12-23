/**
 * How a figure is written on shorted, in one place, so a number reads the same
 * in the list, the table, the treemap and the stock page.
 *
 * Pure functions, safe on the server and in the browser. A missing figure is
 * not formatted here: callers render `<NotAvailable />` for it, never 0.
 */

export type Direction = "up" | "down" | "flat";

/**
 * Round the way the figure is displayed (`toFixed`), so a direction or a
 * comparison decided from the result always agrees with the text on screen.
 * `roundTo(-0.004, 2)` is -0, which compares equal to 0.
 */
export function roundTo(value: number, decimals: number): number {
  return Number(value.toFixed(decimals));
}

/**
 * Up, down or flat, decided from the figure as rounded for display: a change
 * shown as "0.00" is flat, never a tiny rise painted red.
 */
export function directionOf(value: number, decimals: number): Direction {
  const rounded = roundTo(value, decimals);
  if (rounded > 0) return "up";
  if (rounded < 0) return "down";
  return "flat";
}

/** "12.34%" */
export function formatPercent(value: number, decimals = 2): string {
  return `${value.toFixed(decimals)}%`;
}

/**
 * "+1.23", "−0.40" (a true minus sign, U+2212) or "0.00". The sign follows
 * the rounded figure, so "−0.00" never appears.
 */
export function formatSigned(value: number, decimals = 2): string {
  const rounded = roundTo(value, decimals);
  if (rounded === 0) return (0).toFixed(decimals);
  return `${rounded > 0 ? "+" : "\u2212"}${Math.abs(rounded).toFixed(decimals)}`;
}

const COUNT = new Intl.NumberFormat("en-AU", { maximumFractionDigits: 0 });

/** "1,234" */
export function formatCount(value: number): string {
  return COUNT.format(value);
}

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const MONTHS_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/**
 * Read an ISO calendar date (YYYY-MM-DD, or the date part of a timestamp) as
 * the day it names. Never through `new Date(iso)`, which shifts a date-only
 * string by the reader's time zone.
 */
function calendarDay(isoDate: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

/** "12 Nov". An unreadable input is returned as given. */
export function formatDay(isoDate: string): string {
  const d = calendarDay(isoDate);
  return d ? `${d.day} ${MONTHS_SHORT[d.month - 1]}` : isoDate;
}

/** "12 Nov 2026". An unreadable input is returned as given. */
export function formatDayYear(isoDate: string): string {
  const d = calendarDay(isoDate);
  return d ? `${d.day} ${MONTHS_SHORT[d.month - 1]} ${d.year}` : isoDate;
}

/** "12 November 2026". An unreadable input is returned as given. */
export function formatDayLong(isoDate: string): string {
  const d = calendarDay(isoDate);
  return d ? `${d.day} ${MONTHS_LONG[d.month - 1]} ${d.year}` : isoDate;
}
