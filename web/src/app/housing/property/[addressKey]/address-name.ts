/**
 * "1-centre-road-brighton-vic-3186" -> "1 Centre Road Brighton Vic 3186".
 * address_key is derived from street+suburb+state+postcode (see
 * services/house-price-collector/crawl_address.go), so a dash-split title-case
 * is a reasonable fallback while the real display address loads client-side
 * (the page itself fetches over connect-web, which can't run server-side).
 */
export function prettifyAddressKey(key: string): string {
  return key
    .split("-")
    .filter(Boolean)
    .join(" ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
