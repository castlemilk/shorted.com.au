/**
 * Geo-pricing helper derived from Cloudflare / Vercel edge country headers
 * (`cf-ipcountry`, fallback `x-vercel-ip-country`).
 *
 * Two non-invasive mechanisms designed for an ASX market product:
 *  1. Local currency estimate hint for Tier-1 international visitors (USD, GBP,
 *     NZD, SGD, CAD, EUR, HKD) — billing stays AUD (with Stripe Adaptive Pricing
 *     handling native settlement currency at checkout).
 *  2. Respectful purchasing-power-parity (PPP) promo code banner (`GLOBAL40`,
 *     40% off) for emerging-market visitors, backed by a Stripe Coupon.
 */

export interface LocalCurrencyEstimate {
  code: string;
  symbol: string;
  /** Indicative exchange rate from 1 AUD to local currency (display hint only). */
  audRate: number;
}

export interface RegionalPppOffer {
  countryCode: string;
  countryName: string;
  promoCode: string;
  discountPercent: number;
}

export interface GeoPricingContext {
  countryCode: string | null;
  localCurrency: LocalCurrencyEstimate | null;
  pppOffer: RegionalPppOffer | null;
}

export const PPP_PROMO_CODE = "GLOBAL40";
export const PPP_DISCOUNT_PERCENT = 40;

const EU_COUNTRIES = new Set([
  "AT", "BE", "CY", "DE", "EE", "ES", "FI", "FR", "GR", "HR",
  "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PT", "SI", "SK",
]);

const CURRENCY_BY_COUNTRY: Record<string, LocalCurrencyEstimate> = {
  US: { code: "USD", symbol: "US$", audRate: 0.65 },
  GB: { code: "GBP", symbol: "£", audRate: 0.51 },
  NZ: { code: "NZD", symbol: "NZ$", audRate: 1.1 },
  SG: { code: "SGD", symbol: "S$", audRate: 0.87 },
  CA: { code: "CAD", symbol: "CA$", audRate: 0.91 },
  HK: { code: "HKD", symbol: "HK$", audRate: 5.05 },
};

const EUR_CURRENCY: LocalCurrencyEstimate = {
  code: "EUR",
  symbol: "€",
  audRate: 0.6,
};

const PPP_COUNTRIES: Record<string, string> = {
  IN: "India",
  PH: "the Philippines",
  ID: "Indonesia",
  MY: "Malaysia",
  VN: "Vietnam",
  TH: "Thailand",
  BR: "Brazil",
  MX: "Mexico",
  ZA: "South Africa",
  PK: "Pakistan",
  BD: "Bangladesh",
  NG: "Nigeria",
  KE: "Kenya",
  AR: "Argentina",
  CO: "Colombia",
  PL: "Poland",
  TR: "Turkey",
};

export function normalizeCountryCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const code = raw.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code) || code === "XX" || code === "T1") {
    return null;
  }
  return code;
}

export function resolveGeoPricing(rawCountry: string | null | undefined): GeoPricingContext {
  const countryCode = normalizeCountryCode(rawCountry);
  if (!countryCode || countryCode === "AU") {
    return { countryCode, localCurrency: null, pppOffer: null };
  }

  const localCurrency =
    CURRENCY_BY_COUNTRY[countryCode] ??
    (EU_COUNTRIES.has(countryCode) ? EUR_CURRENCY : null);

  const pppCountryName = PPP_COUNTRIES[countryCode];
  const pppOffer: RegionalPppOffer | null = pppCountryName
    ? {
        countryCode,
        countryName: pppCountryName,
        promoCode: PPP_PROMO_CODE,
        discountPercent: PPP_DISCOUNT_PERCENT,
      }
    : null;

  return {
    countryCode,
    localCurrency,
    pppOffer,
  };
}

/** Format an AUD cent amount as an approximate local currency string (e.g. "~US$1.95"). */
export function formatLocalCurrencyEstimate(
  audCents: number,
  currency: LocalCurrencyEstimate,
): string {
  const converted = (audCents / 100) * currency.audRate;
  const formatted =
    converted >= 100
      ? Math.round(converted).toLocaleString("en-US")
      : converted.toFixed(2);
  return `~${currency.symbol}${formatted}`;
}
