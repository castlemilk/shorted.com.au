// Logo URL helpers.
//
// We store TWO versions of each company logo in GCS:
//   - logos/<CODE>.png             — raw source, variable size/aspect/whitespace
//   - logos-normalized/<CODE>.png  — 256×256 transparent canvas, content trimmed
//                                    and centred (scripts/logo-normalize)
//
// Prefer the normalized version for any UI surface. Fall back to the
// raw URL if the normalized one isn't there yet (the normalize batch
// is idempotent + runs on demand; new companies may not be processed).

const BUCKET = "shorted-company-logos-prod";

// Explicit logo-asset version suffix. Company logos in GCS only change when
// a logo normalization batch runs (scripts/logo-normalize), NOT on every app
// code deploy. Binding ?v= to VERCEL_GIT_COMMIT_SHA busted Cloudflare's
// /_next/image edge cache, Vercel's Image Optimizer cache, and browser caches
// for all 2,000+ ASX logos on every single deploy. Set NEXT_PUBLIC_LOGO_VERSION
// (or bump the fallback constant) only when a logo batch updates assets.
const LOGO_VERSION = process.env.NEXT_PUBLIC_LOGO_VERSION ?? "2026-12";

/**
 * Returns the normalized (256×256, trimmed, centred) logo URL for an
 * ASX stock code with a logo-batch-scoped cache-bust query string.
 */
export function normalizedLogoUrl(stockCode: string): string {
  const code = stockCode.toUpperCase();
  return `https://storage.googleapis.com/${BUCKET}/logos-normalized/${code}.png?v=${LOGO_VERSION}`;
}

/** Raw, un-processed source logo URL (no cache bust). */
export function rawLogoUrl(stockCode: string): string {
  const code = stockCode.toUpperCase();
  return `https://storage.googleapis.com/${BUCKET}/logos/${code}.png`;
}
