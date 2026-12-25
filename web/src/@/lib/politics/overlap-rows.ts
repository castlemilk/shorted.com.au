import type {
  ShortInterestOverlapMember,
  ShortInterestOverlapRow,
} from "@/components/politicians/short-interest-overlap-explorer";
import { listStockPoliticians } from "~/app/actions/getPoliticians";
import type { ShortInterestOverlap } from "~/gen/shorts/v1alpha1/politicians_pb";

/**
 * The rows of /politicians/short-interest, for both looks of the page. A member lookup that is
 * slow or fails leaves that company's list empty and never holds the page.
 */

const MEMBER_LOOKUP_CONCURRENCY = 8;
const MEMBER_LOOKUP_TIMEOUT_MS = 2500;

async function fetchMembersForStock(
  stockCode: string,
): Promise<ShortInterestOverlapMember[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const resp = await Promise.race([
      listStockPoliticians(stockCode),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), MEMBER_LOOKUP_TIMEOUT_MS);
      }),
    ]);
    if (!resp?.interests?.length) return [];

    const bySlug = new Map<string, ShortInterestOverlapMember>();
    for (const item of resp.interests) {
      const p = item.politician;
      if (!p?.slug || bySlug.has(p.slug)) continue;
      bySlug.set(p.slug, {
        slug: p.slug,
        displayName: p.displayName,
        partyAb: p.partyAb ?? "",
        chamber: p.chamber ?? "",
        stateCode: p.stateCode ?? "",
      });
    }
    return [...bySlug.values()].sort((a, b) =>
      a.displayName.localeCompare(b.displayName),
    );
  } catch {
    return [];
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function enrichMembersBatch(
  stockCodes: readonly string[],
): Promise<Map<string, ShortInterestOverlapMember[]>> {
  const results = new Map<string, ShortInterestOverlapMember[]>();
  let cursor = 0;

  async function worker(): Promise<void> {
    while (cursor < stockCodes.length) {
      const code = stockCodes[cursor++];
      if (!code) continue;
      const members = await fetchMembersForStock(code);
      results.set(code, members);
    }
  }

  const workers = Array.from(
    { length: Math.min(MEMBER_LOOKUP_CONCURRENCY, stockCodes.length) },
    () => worker(),
  );
  await Promise.all(workers);
  return results;
}

export async function overlapRows(
  overlaps: readonly ShortInterestOverlap[],
): Promise<ShortInterestOverlapRow[]> {
  const membersByStock = await enrichMembersBatch(
    overlaps.map((o) => o.stockCode),
  );
  return overlaps.map((o) => ({
    stockCode: o.stockCode,
    companyName: o.companyName,
    industry: o.industry ?? "",
    shortPercent: o.shortPercent,
    politicianCount: o.politicianCount,
    partyCounts: (o.partyCounts ?? []).map((pc) => ({
      partyAb: pc.partyAb ?? "",
      party: pc.party ?? "",
      politicianCount: pc.politicianCount ?? 0,
    })),
    members: membersByStock.get(o.stockCode) ?? [],
  }));
}
