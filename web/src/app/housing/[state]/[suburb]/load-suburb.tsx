import { notFound, permanentRedirect } from "next/navigation";

import { LLMMeta } from "@/components/seo/llm-meta";
import { SuburbStructuredData } from "@/components/housing/suburb-structured-data";
import { councilHref } from "@/lib/housing/council";
import { bailOnEmptyRender } from "~/app/actions/config";
import { getSuburbProfile, resolveSuburbSalCode } from "~/app/actions/getHousing";
import { getStateSuburbIndex } from "~/app/actions/getHousingStateIndex";
import { NotFoundError } from "~/app/actions/withRetry";
import { slugToState, stateSlug, suburbSlug, titleCaseName } from "@/lib/housing/states";
import { deriveSuburbContext, type SuburbContext } from "@/lib/housing/suburb-stats";
import { getSuburbGeometry } from "@/lib/housing/suburb-geometry.server";

/** Everything a suburb's page shows, or its 404 or redirect. Both looks of the page use it. */
export async function loadSuburb({ state, suburb }: { state: string; suburb: string }) {
  const code = slugToState(state);
  if (!code) notFound();
  // Depends only on `code`, so it starts here and is awaited after the profile —
  // otherwise the page serialises three RPCs it could overlap two of.
  const stateIndex = getStateSuburbIndex(code).catch(async (error: unknown) => {
    // Degrade to the profile the RPC already returned — but say so, or a
    // persistent state-index outage just looks like a quietly emptier page.
    console.warn(`[suburb] state suburb index unavailable for ${code}:`, error);
    // And do not let ISR bake the degraded render: without this the rank-less
    // page is a perfectly valid cache entry and gets served for the full 24h
    // window, long after the backend recovers.
    await bailOnEmptyRender();
    return [];
  });

  // Always resolve from the path. Existing `?sal=` links remain valid, but the
  // query value cannot spoof another state's profile or force dynamic rendering.
  const sal = await resolveSuburbSalCode(code, suburb);
  if (!sal) notFound();
  let profile;
  try {
    profile = await getSuburbProfile(sal);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  if (!profile) {
    throw new Error(`Unable to load suburb profile for SAL ${sal}`);
  }
  if (!profile?.summary) notFound();
  const profileState = slugToState(profile.summary.stateCode);
  if (!profileState) {
    throw new Error(`Suburb profile ${sal} returned invalid state ${profile.summary.stateCode}`);
  }
  const canonicalSlug = suburbSlug(profile.summary.salName, profile.summary.postcode);
  if (profileState !== code || suburb !== canonicalSlug) {
    permanentRedirect(`/housing/${stateSlug(profileState)}/${canonicalSlug}`);
  }
  const name = profile.summary.salName;
  const priced = profile.summary.latestMedianPrice > 0;

  // Boundary paths for the banner inset and the state locator, projected here
  // during ISR from the committed ABS TopoJSON. This replaced a client fetch of
  // the whole state file (336 KB gzipped for NSW) on every suburb visit.
  const geometry = getSuburbGeometry(code, sal);

  // Rank this suburb inside its own state, and pick its neighbours. This is what
  // retired the 5,000-row fetch the nearby rail used to run in every visitor's
  // browser: the ranking now happens once, on the server, off a cached index.
  const suburbs = await stateIndex;
  const context: SuburbContext | undefined = suburbs.length
    ? deriveSuburbContext(suburbs, {
        salCode: profile.summary.salCode,
        salName: profile.summary.salName,
        stateCode: profile.summary.stateCode,
        postcode: profile.summary.postcode,
        latestMedianPrice: profile.summary.latestMedianPrice,
        yoyPct: profile.summary.yoyPct,
        medianWeeklyHhdIncome: profile.summary.medianWeeklyHhdIncome,
        amenityScore: profile.summary.amenities?.amenityDensityScore ?? 0,
      })
    : undefined;

  // The dominant council's hub, when it has one (a pseudo area or an
  // unslugged council has no page, and councilHref says so).
  const councilUrl = profile.council ? councilHref(profile.council.stateCode, profile.council.slug) : null;
  const councilLink = councilUrl && profile.council
    ? { name: profile.council.displayName || profile.council.lgaName, href: councilUrl }
    : undefined;

  return {
    code, sal, suburb, canonicalSlug, name, priced, geometry, context, councilLink,
    profile: { ...profile, summary: profile.summary },
  };
}

type LoadedSuburb = Awaited<ReturnType<typeof loadSuburb>>;

/** What the page tells crawlers and language models about the suburb. */
export function SuburbPageMeta({
  code, suburb, canonicalSlug, name, priced, geometry, profile,
}: LoadedSuburb) {
  return (
    <>
      {/* Same rule as the on-page provenance line: describe what this suburb
          actually has. QLD, WA, ACT, TAS and NT have no Valuer-General feed, so
          an unpriced suburb must not advertise a median house price to a crawler
          or an LLM either. */}
      <LLMMeta
        title={priced ? `${name} House Prices` : `${name} Suburb Profile`}
        description={priced
          ? `Median house price and demographics for ${name}.`
          : `Demographics, amenities and local context for ${name}.`}
        url={`https://shorted.com.au/housing/${stateSlug(code)}/${suburb}`}
        dataSource={priced ? "ABS Census, state Valuer-General" : "ABS Census"}
        dataFrequency={priced ? "quarterly / 5-yearly" : "5-yearly"}
        keywords={priced
          ? [`${name} house prices`, `${name} demographics`]
          : [`${name} demographics`, `${name} suburb profile`]}
      />
      <SuburbStructuredData
        name={titleCaseName(name)}
        url={`https://shorted.com.au/housing/${stateSlug(code)}/${canonicalSlug}`}
        stateCode={code}
        centroid={geometry?.centroid ? { lat: geometry.centroid.lat, lon: geometry.centroid.lon } : null}
        lgaName={profile.council?.lgaName}
        population={profile.demographics?.population}
        medianAge={profile.demographics?.medianAge}
        medianWeeklyHhdIncome={profile.demographics?.medianWeeklyHhdIncome}
        latestMedianPrice={profile.summary.latestMedianPrice}
        latestPeriodIso={priced && profile.summary.latestPeriod?.seconds
          ? new Date(Number(profile.summary.latestPeriod.seconds) * 1000).toISOString().slice(0, 10)
          : null}
        yoyPct={profile.summary.yoyPct}
        censusYear={profile.demographics?.censusYear}
      />
    </>
  );
}
