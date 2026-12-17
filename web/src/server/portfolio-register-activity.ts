import {
  clampRegisterChangeFeedQuery,
  listRegisterChangeFeed,
} from "~/app/actions/getPoliticians";
import { toDate } from "@/lib/politics/timestamp";
import { safeExternalHref } from "~/@/lib/safe-external-href";
import { RegisterChangeKind } from "~/gen/shorts/v1alpha1/politicians_pb";
import type { PortfolioRegisterActivityItem } from "~/app/portfolio/components/portfolio-short-brief";

const REGISTER_LOOKUP_TIMEOUT_MS = 2500;
const DEFAULT_WINDOW_DAYS = 14;
const MAX_ITEMS_PER_DIGEST = 15;

function isoDaysAgo(windowDays: number, now: Date = new Date()): string {
  const days = Math.max(1, Math.trunc(windowDays));
  const start = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) -
      days * 86_400_000,
  );
  return start.toISOString().slice(0, 10);
}

/**
 * Filter a fetched register-activity list down to events matching one of the
 * user's portfolio ASX codes, deduplicated and sorted newest first.
 */
export function filterRegisterActivityForSymbols(
  events: readonly PortfolioRegisterActivityItem[],
  symbols: readonly string[],
  limit = MAX_ITEMS_PER_DIGEST,
): PortfolioRegisterActivityItem[] {
  const wanted = new Set(
    symbols
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean),
  );
  if (wanted.size === 0 || events.length === 0) return [];

  const seen = new Set<string>();
  const matched: PortfolioRegisterActivityItem[] = [];

  for (const item of events) {
    const code = item.stockCode.trim().toUpperCase();
    if (!code || !wanted.has(code)) continue;
    const dedupeKey = `${code}|${item.politicianSlug}|${item.eventKind}|${item.eventDate}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    matched.push({ ...item, stockCode: code });
  }

  matched.sort((a, b) => {
    if (b.eventDate !== a.eventDate) {
      return b.eventDate.localeCompare(a.eventDate);
    }
    return a.stockCode.localeCompare(b.stockCode);
  });

  return matched.slice(0, limit);
}

/**
 * Best-effort fetch of dated parliamentary register additions/removals over
 * the last `windowDays` (default 14 days). Never throws and bounds latency so
 * portfolio digest generation is never blocked or failed by register lookups.
 */
export async function fetchRecentRegisterActivityFeed(
  windowDays = DEFAULT_WINDOW_DAYS,
): Promise<PortfolioRegisterActivityItem[]> {
  const since = isoDaysAgo(windowDays);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const feed = await Promise.race([
      listRegisterChangeFeed(
        clampRegisterChangeFeedQuery({
          since,
          limit: 200,
          offset: 0,
        }),
      ),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), REGISTER_LOOKUP_TIMEOUT_MS);
        if (typeof timer === "object" && timer !== null && "unref" in timer) {
          timer.unref();
        }
      }),
    ]);

    if (!feed?.events?.length) return [];

    const items: PortfolioRegisterActivityItem[] = [];
    for (const ev of feed.events) {
      const stockCode = (ev.stockCode ?? "").trim().toUpperCase();
      const politician = ev.politician;
      if (!stockCode || !politician?.slug || !politician.displayName) continue;
      const changedOn = toDate(ev.changedOn);
      if (!changedOn) continue;
      const eventDate = changedOn.toISOString().slice(0, 10);
      if (eventDate < since) continue;

      items.push({
        stockCode,
        politicianName: politician.displayName,
        politicianSlug: politician.slug,
        partyAb: (politician.partyAb ?? "").trim().toUpperCase(),
        eventKind: ev.kind === RegisterChangeKind.ADDED ? "added" : "removed",
        eventDate,
        sourceUrl: safeExternalHref(ev.sourceUrl),
      });
    }
    return items;
  } catch {
    return [];
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Best-effort lookup of recent 14-day parliamentary register additions/removals
 * matching a user's portfolio symbols. Never throws.
 */
export async function fetchRecentPortfolioRegisterActivity(
  symbols: readonly string[],
  windowDays = DEFAULT_WINDOW_DAYS,
): Promise<PortfolioRegisterActivityItem[]> {
  if (symbols.length === 0) return [];
  const feed = await fetchRecentRegisterActivityFeed(windowDays);
  return filterRegisterActivityForSymbols(feed, symbols);
}
