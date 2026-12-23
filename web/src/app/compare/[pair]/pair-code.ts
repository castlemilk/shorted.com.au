/**
 * Two codes GetStock accepts (validateStockCode in services/shorts: three or
 * four alphanumerics), so any other pair is a 404 before a read. The API
 * answers a shorter code InvalidArgument, which loadStockOrFail takes for a
 * failed read: the render would fail, cache nothing, and fail again on every
 * request.
 */
const PAIR_RE = /^([A-Z0-9]{3,4})-vs-([A-Z0-9]{3,4})$/i;

export function parsePair(pair: string): [string, string] | null {
  const m = PAIR_RE.exec(pair);
  if (!m) return null;
  const a = m[1]!.toUpperCase();
  const b = m[2]!.toUpperCase();
  if (a === b) return null;
  return [a, b];
}

export function canonicalSlug(a: string, b: string): string {
  const [lo, hi] = a < b ? [a, b] : [b, a];
  return `${lo}-vs-${hi}`;
}
