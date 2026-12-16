const WINDOW_MS = 10 * 60 * 1000;
const MAX_SENDS_PER_WINDOW = 3;
const recentSends = new Map<string, number[]>();

export function checkPortfolioDigestRateLimit(
  userKey: string,
  now = Date.now(),
): boolean {
  const prev = (recentSends.get(userKey) ?? []).filter(
    (t) => now - t < WINDOW_MS,
  );
  if (prev.length >= MAX_SENDS_PER_WINDOW) {
    recentSends.set(userKey, prev);
    return false;
  }
  prev.push(now);
  recentSends.set(userKey, prev);
  return true;
}

export function resetPortfolioDigestRateLimit(): void {
  recentSends.clear();
}
