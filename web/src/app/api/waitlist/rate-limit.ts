const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX = 5;

const ipWindow = new Map<string, number[]>();

export function isWaitlistRateLimited(ip: string, now = Date.now()): boolean {
  const recent = (ipWindow.get(ip) ?? []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX) {
    ipWindow.set(ip, recent);
    return true;
  }
  recent.push(now);
  ipWindow.set(ip, recent);
  // Keep memory bounded under bursty traffic.
  if (ipWindow.size > 2000) {
    for (const [key, timestamps] of ipWindow) {
      if (timestamps.every((ts) => now - ts >= RATE_WINDOW_MS)) {
        ipWindow.delete(key);
      }
    }
  }
  return false;
}

export function resetWaitlistRateLimitForTests(): void {
  ipWindow.clear();
}
