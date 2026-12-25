import {
  getDropIndexSeries,
  getPriceDropsOverview,
  listAddressPriceDrops,
  listAgencyPriceStats,
  listSuburbPriceDrops,
} from "~/app/actions/getHousing";
import { bailOnEmptyRender } from "~/app/actions/config";
import { dropsFreshness, timestampToDate } from "@/lib/housing/drops-freshness";

/** What /price-drops says and reads, for the current page and the uplift's. */

export const URL = "https://shorted.com.au/price-drops";
export const TITLE = "Historical Australian House Price Drops";
export const DESCRIPTION =
  "Explore historical asking-price cuts by state, suburb, address and agency from realestate.com.au and Domain listings. New listing collection is paused.";

export async function loadPriceDrops() {
  const [overview, suburbs, agencies, addresses, dropIndex] = await Promise.all([
    getPriceDropsOverview(),
    // Fetch 25 (the /housing suburb panels' page size) and show the top 15 below,
    // so the backend MemoryCache serves ONE entry across both surfaces.
    listSuburbPriceDrops("", "count", 25),
    listAgencyPriceStats("", "drops", 12),
    // Seed the address board's default (all-states, biggest-%) view so the static
    // shell renders rows without a client round-trip. One bounded attempt: the
    // board fetches for itself when the seed is empty, so a slow address query
    // costs the seed, never the render (it once held every render for 44s).
    listAddressPriceDrops(),
    getDropIndexSeries(),
  ]);

  const national = overview?.national;
  const states = overview?.states ?? [];
  const suburbRows = (suburbs?.suburbs ?? []).slice(0, 15);
  const hasData = Boolean(national && national.totalActiveListings > 0);
  // The kill switch (a takedown) empties every crawl-derived read on purpose.
  // That is neither "loading" nor a cold fetch worth retrying per request.
  const withheld = overview?.withheld === true;
  // Every figure below is a rolling window anchored at the last view refresh,
  // so the page says what date it runs to, and warns once that date is old.
  // Computed at render: ISR regenerates at most hourly, and the crawl ping
  // busts it when a drain that wrote data ends.
  const freshness = dropsFreshness(overview);
  const stale = freshness.stale || dropsFreshness(suburbs).stale;
  const catalogSuburbs = national?.catalogSuburbs ?? 0;
  // The index's own data horizon: its snapshots are written daily even while
  // the crawl is down, so the reading must be dated against this, not the
  // snapshot date alone.
  const indexDataThroughIso = timestampToDate(dropIndex.dataThrough)?.toISOString();
  // What an empty page says. Only "loading" is a failed or cold fetch; the
  // other two are real, stable answers.
  //  - withheld: the kill switch (a takedown) empties every crawl-derived read
  //    on purpose; the takedown runbook revalidates the route when it flips.
  //  - dated: the views answered, with a data date, and counted no listing
  //    seen in the last 14 days — a crawl outage longer than that. It stays
  //    true until the crawl lands, and the crawl flush revalidates the route.
  const emptyState: "withheld" | "dated" | "loading" | null = hasData
    ? null
    : withheld
      ? "withheld"
      : national && freshness.dataToLabel
        ? "dated"
        : "loading";
  // A failed/cold fetch must not bake the "data is loading" shell into the
  // route cache for the whole revalidate window. The two stable answers cache
  // like any other render.
  if (emptyState === "loading") await bailOnEmptyRender();

  const dataThroughDate = timestampToDate(overview?.dataThrough)?.toISOString().slice(0, 10);
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: TITLE,
    description: DESCRIPTION,
    creator: { "@type": "Organization", name: "Shorted", url: "https://shorted.com.au" },
    isAccessibleForFree: true,
    // Aggregates derived from portal listings we do not license openly, so no
    // open-data licence is claimed — the site terms govern reuse.
    license: "https://shorted.com.au/terms",
    spatialCoverage: "Australia",
    ...(dataThroughDate ? { temporalCoverage: `2026/${dataThroughDate}` } : {}),
    // The view refresh, not the render time: an ISR regeneration over frozen
    // data must not tell a crawler the dataset changed.
    ...(freshness.asOfIso ? { dateModified: freshness.asOfIso } : {}),
  };

  return {
    national,
    states,
    suburbRows,
    agencies: agencies?.agencies ?? [],
    addresses: addresses?.addresses ?? [],
    dropIndex,
    indexDataThroughIso,
    freshness: { ...freshness, stale },
    catalogSuburbs,
    emptyState,
    jsonLd,
  };
}
