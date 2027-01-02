/** Joins the class names that are set. */
export function cx(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(" ");
}

export function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** `12.34`, or an en dash when there is no figure. Never a made-up zero. */
export function fixed(value: number | null | undefined, decimals = 1): string {
  return isNumber(value) ? value.toFixed(decimals) : "–";
}

/** A figure of two decimals with one: `16.95` as `17.0`, which `toFixed` alone makes `16.9`. */
export const tenth = (value: number) => (Math.round(value * 10 + 1e-6) / 10).toFixed(1);

/** `+1.20` or `−0.40`, with a true minus sign. A change that rounds to zero carries no sign. */
export function signed(value: number | null | undefined, decimals = 1): string {
  if (!isNumber(value)) return "–";
  const size = Math.abs(value).toFixed(decimals);
  if (Number(size) === 0) return size;
  return (value > 0 ? "+" : "−") + size;
}

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** `2026-12-11` as `11 Dec`, or `11 Dec 2026`. Read from the text, so no time zone moves it. */
export function shortDate(iso: string, withYear = false): string {
  const [year, month, day] = iso.split("-");
  const name = MONTHS[Number(month) - 1];
  if (!year || !name || !day) return iso;
  return `${Number(day)} ${name}${withYear ? ` ${year}` : ""}`;
}
