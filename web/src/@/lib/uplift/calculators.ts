/** Arithmetic the redrawn calculators add to the shared models, and how they write money. */

const MINUS = "−";

/** `$1.25B`, `$80.0M`, `$650K`, `$42`: Australian dollars, short. */
export function money(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "–";
  const size = Math.abs(value);
  const text =
    size >= 1e9
      ? `${(size / 1e9).toFixed(2)}B`
      : size >= 1e6
        ? `${(size / 1e6).toFixed(1)}M`
        : size >= 1e3
          ? `${(size / 1e3).toFixed(0)}K`
          : String(Math.round(size));
  return `${value < 0 && text !== "0" ? MINUS : ""}$${text}`;
}

/** `$59.51`, with a true minus sign. */
export function price(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "–";
  const text = Math.abs(value).toLocaleString("en-AU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${value < 0 && text !== "0.00" ? MINUS : ""}$${text}`;
}

export interface PriceRise {
  rise: number;
  price: number;
  /** What buying every share back would cost at that price. */
  cost: number;
  /** What the same shares are down on paper: shares, times price, times the rise. */
  loss: number;
}

const RISES = [10, 20, 30, 40, 60];

/** A short position at five price rises, and at the one being tested when it is none of them. */
export function priceRises(shares: number, sharePrice: number, tested: number): PriceRise[] {
  const rises = tested > 0 && !RISES.includes(tested) ? [...RISES, tested] : RISES;
  return [...rises]
    .sort((a, b) => a - b)
    .map((rise) => {
      const next = sharePrice * (1 + rise / 100);
      return { rise, price: next, cost: shares * next, loss: (shares * sharePrice * rise) / 100 };
    });
}

/** A yearly figure that grows at one rate, from the first year on. */
export function growthPath(base: number, growthPct: number, years: number): number[] {
  return Array.from({ length: years }, (_, year) => base * (1 + growthPct / 100) ** (year + 1));
}
