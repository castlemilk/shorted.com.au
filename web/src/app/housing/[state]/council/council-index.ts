import type { CouncilIndexRow } from "~/@/components/housing/council/council-index-table";
import { councilHref } from "~/@/lib/housing/council";
import { SITE, councilIndexPath } from "~/@/lib/housing/council-page";
import { STATE_NAMES } from "~/@/lib/housing/states";
import { bailOnEmptyRender } from "~/app/actions/config";
import { listCouncils } from "~/app/actions/getHousing";

/** A state's councils as plain rows, with the periods they are on. Both looks of the page use it. */
export async function loadCouncilIndex(code: string) {
  const name = STATE_NAMES[code]!;
  const res = await listCouncils(code);
  const councils = res?.councils ?? [];
  if (councils.length === 0) await bailOnEmptyRender();
  const erpYear = councils.find((c) => c.erpYear > 0)?.erpYear;
  const approvalsThrough = mostCommon(councils.map((c) => c.approvalsThrough));
  // Headers carry the period most councils are on; a council on another
  // period shows its own beside the value.
  const medianPeriod = mostCommon(councils.map((c) => c.councilHouseMedianPeriod));
  const fagYear = mostCommon(councils.map((c) => (c.fagPerResident !== undefined ? c.fagYear : "")));
  const url = `${SITE}${councilIndexPath(code)}`;
  // Plain JSON for the client table and map (never a protobuf message object).
  const rows: CouncilIndexRow[] = councils.map((c) => ({
    lgaCode: c.lgaCode, slug: c.slug, displayName: c.displayName, kind: c.kind,
    population: c.population, erpYear: c.erpYear, popGrowthPct: c.popGrowthPct, densityPerSqkm: c.densityPerSqkm,
    councilHouseMedian: c.councilHouseMedian, councilHouseMedianPeriod: c.councilHouseMedianPeriod,
    fagPerResident: c.fagPerResident, fagYear: c.fagYear, approvalsPer1000: c.approvalsPer1000,
    approvalsThrough: c.approvalsThrough, seifaIrsadDecile: c.seifaIrsadDecile,
    floodSharePct: c.floodSharePct, bushfireSharePct: c.bushfireSharePct, priceDropShare: c.priceDropShare,
  }));

  // Plain JSON too: the drops share's freshness stamps, for the map legend.
  const plainStamp = (ts: { seconds: bigint; nanos: number } | undefined) =>
    ts ? { seconds: Number(ts.seconds), nanos: ts.nanos } : undefined;
  const dropsStamps = { asOf: plainStamp(res?.priceDropsAsOf), dataThrough: plainStamp(res?.priceDropsDataThrough) };

  const itemList = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: `${name} local government areas`,
    numberOfItems: councils.length,
    itemListElement: councils.map((c, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: c.displayName,
      url: `${SITE}${councilHref(code, c.slug, true)}`,
    })),
  };

  return { councils, rows, dropsStamps, erpYear, approvalsThrough, medianPeriod, fagYear, url, itemList };
}

/** The most common non-empty value (ties to the later-sorting, i.e. newer, period). */
function mostCommon(values: readonly string[]): string | undefined {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: string | undefined;
  for (const [v, n] of counts) {
    const bn = best ? counts.get(best)! : 0;
    if (n > bn || (n === bn && best !== undefined && v > best)) best = v;
  }
  return best;
}
