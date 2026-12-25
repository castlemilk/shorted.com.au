import { NOTICE_WINDOW_ALL, defaultNoticeQuery, serialiseNoticeParams } from "~/@/lib/ownership/query";
import { getInstitutionOrNotFound } from "~/app/actions/getOwnership";
import { NotFoundError } from "~/app/actions/withRetry";
import type { GetInstitutionResponse, SubstantialHolding } from "~/gen/shorts/v1alpha1/ownership_pb";

/** The institution page's read and the order of its stakes, for both looks of the page. */

/**
 * The stakes, largest first: voting power times the stock's market cap where the row has one,
 * else voting power alone. The two keys are in different units (dollars against a share of the
 * vote), so every row with a market cap sorts ahead of every row without one, and the two groups
 * are ordered within themselves. The sort is stable, so equal keys keep the API's order.
 */
export function stakesLargestFirst(
  positions: readonly SubstantialHolding[],
  caps: ReadonlyMap<string, number | null> | null,
): SubstantialHolding[] {
  const dollars = (p: SubstantialHolding): number | null => {
    const cap = caps?.get(p.stockCode);
    return cap ? p.votingPowerPct * cap : null;
  };
  return [...positions].sort((a, b) => {
    const da = dollars(a);
    const db = dollars(b);
    if (da !== null && db !== null) return db - da;
    if (da !== null) return -1;
    if (db !== null) return 1;
    return b.votingPowerPct - a.votingPowerPct;
  });
}

/**
 * The page's one read, split by cause (loadStockOrFail's rule). Undefined for
 * a slug the API does not know, which is a 404. A failed read THROWS: ISR
 * caches whatever a regeneration renders, so answering it with notFound() put
 * a 404 in place of a live institution for the hour, where a failed
 * regeneration keeps serving the last good page. generateMetadata and the
 * page make the same call, so React's cache reads once.
 */
export async function readInstitutionPage(slug: string): Promise<GetInstitutionResponse | undefined> {
  let data: GetInstitutionResponse | undefined;
  try {
    data = await getInstitutionOrNotFound(slug);
  } catch (err) {
    if (err instanceof NotFoundError) return undefined;
    throw err;
  }
  if (!data) {
    throw new Error(
      `ownership data transiently unavailable for ${slug}; failing the ISR render instead of caching a 404`,
    );
  }
  return data;
}

/**
 * The feed's whole-register view of this holder, for the same reason as the register
 * page's link: the default window is 30 days, and the link promises every notice.
 */
export function allNoticesHref(slug: string): string {
  return `/ownership/notices?${serialiseNoticeParams({
    ...defaultNoticeQuery(),
    windowDays: NOTICE_WINDOW_ALL,
    institutionSlug: slug,
  }).toString()}`;
}
