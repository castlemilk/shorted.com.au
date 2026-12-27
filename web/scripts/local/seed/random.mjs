// Figures that look random and never change: every number is made from its own name.

export function chance(...names) {
  const text = names.join("|");
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export const pick = (list, ...names) => list[Math.floor(chance(...names) * list.length)];

const DAY = 86_400_000;
/** Days are UTC midnights, as Postgres reads "2026-12-18". */
export const dayBefore = (day, count) => new Date(Math.floor(day.getTime() / DAY) * DAY - count * DAY);
export const isoDay = (day) => day.toISOString().slice(0, 10);

const HOLIDAYS = new Set(["01-01", "01-26", "04-25", "12-25", "12-26"]);
export function tradingDays(from, to) {
  const days = [];
  for (let t = from.getTime(); t <= to.getTime(); t += DAY) {
    const day = new Date(t);
    if (day.getUTCDay() % 6 && !HOLIDAYS.has(isoDay(day).slice(5))) days.push(day);
  }
  return days;
}
