import type { Metadata } from "next";
import Link from "next/link";

import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { SuburbContextBar } from "@/components/housing/suburb-context-bar";
import { SuburbProfile } from "@/components/housing/suburb-profile";
import { getSuburbProfile, resolveSuburbSalCode } from "~/app/actions/getHousing";
import { NotFoundError } from "~/app/actions/withRetry";
import { STATE_NAMES, slugToState, stateSlug, suburbSlug, titleCaseName } from "@/lib/housing/states";
import { getSuburbGeometry } from "@/lib/housing/suburb-geometry.server";
import { isSuburbIndexable, suburbMetaCopy } from "@/lib/seo/suburb-indexability";
import { SuburbPageMeta, loadSuburb } from "./load-suburb";

// Official ABS/Valuer-General suburb data updates quarterly/monthly; 7d ISR
// avoids daily crawler regeneration storms while tag=housing busts immediately
// on official refreshes and takedowns.
export const revalidate = 604800;

interface PageProps {
  params: Promise<{ state: string; suburb: string }>;
}

// An empty list enables on-demand ISR for this dynamic segment without
// prebuilding or warming the ~15k suburb corpus during deploys.
export function generateStaticParams(): Array<{ state: string; suburb: string }> {
  return [];
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { state, suburb } = await params;
  const code = slugToState(state);
  if (!code) return {};
  const sal = await resolveSuburbSalCode(code, suburb);
  let profile;
  try {
    profile = sal ? await getSuburbProfile(sal) : undefined;
  } catch (error) {
    if (error instanceof NotFoundError) return {};
    throw error;
  }
  if (sal && !profile) {
    throw new Error(`Unable to load suburb profile for SAL ${sal}`);
  }
  const name = profile?.summary?.salName ?? suburb.replace(/-/g, " ");
  const canonicalSlug = profile?.summary
    ? suburbSlug(profile.summary.salName, profile.summary.postcode)
    : suburb.replace(/-$/, "");
  const url = `https://shorted.com.au/housing/${stateSlug(code)}/${canonicalSlug}`;

  // Say what the page can actually show. Priced suburbs keep the existing
  // wording so already-ranking URLs are undisturbed; a suburb with no ingested
  // Valuer-General feed — every one in QLD, WA, ACT, TAS and NT — stops
  // promising a median house price it has never had.
  const summary = profile?.summary;
  const demographics = profile?.demographics;
  const displayName = summary ? titleCaseName(summary.salName) : name;
  const { title, description } = suburbMetaCopy({
    name: displayName,
    stateName: STATE_NAMES[code] ?? code,
    latestMedianPrice: summary?.latestMedianPrice,
    yoyPct: summary?.yoyPct,
    latestPeriodSeconds: summary?.latestPeriod?.seconds,
    population: demographics?.population,
    medianAge: demographics?.medianAge,
    medianWeeklyHhdIncome: demographics?.medianWeeklyHhdIncome,
    lgaName: profile?.council?.lgaName,
    federalDivision: summary?.federalDivision,
  });

  // Coordinates from the committed ABS boundary (the same geometry the page's
  // locator draws). The classic geo.* tags are what Bing, DuckDuckGo and the
  // LLM crawlers still read for place pages; Google gets the same point via
  // the Place JSON-LD in the page body.
  const centroid = sal ? getSuburbGeometry(code, sal)?.centroid : undefined;
  const geoMeta: Record<string, string> = {
    "geo.region": `AU-${code}`,
    "geo.placename": `${displayName}, ${STATE_NAMES[code] ?? code}, Australia`,
  };
  if (centroid) {
    geoMeta["geo.position"] = `${centroid.lat.toFixed(5)};${centroid.lon.toFixed(5)}`;
    geoMeta.ICBM = `${centroid.lat.toFixed(5)}, ${centroid.lon.toFixed(5)}`;
  }
  const priced = (summary?.latestMedianPrice ?? 0) > 0;
  const keywords = [
    priced ? `${displayName} house prices` : `${displayName} suburb profile`,
    priced ? `${displayName} median house price` : `${displayName} demographics`,
    `${displayName} population`,
    `${displayName} ${code}`,
    ...(profile?.council?.lgaName ? [`${displayName} lga`, `${profile.council.lgaName} council suburbs`] : []),
    ...(priced ? [`${displayName} suburb profile`, `${displayName} demographics`] : []),
  ];

  // The sitemap gate was a DISCOVERY gate: with no robots directive here, every
  // suburb URL was indexable regardless of what the sitemap advertised. This
  // makes the two agree, with the sitemap a strict subset.
  const indexable = isSuburbIndexable({
    salCode: summary?.salCode,
    salName: summary?.salName,
    latestMedianPrice: summary?.latestMedianPrice,
    population: profile?.demographics?.population,
  });

  return {
    title, description, keywords, alternates: { canonical: url },
    // Omitted, never undefined, when indexable: Next merges metadata with
    // `for (key in source)`, so an own `robots: undefined` replaces the root
    // layout's robots (and its googleBot max-image-preview / max-snippet
    // directives) with nothing. Absent, the page inherits them.
    ...(indexable ? {} : { robots: { index: false, follow: true } }),
    openGraph: { type: "website", url, title, description, siteName: "Shorted", locale: "en_AU" },
    twitter: { card: "summary_large_image", title, description, creator: "@shorted___" },
    other: geoMeta,
  };
}

export default async function SuburbPage({ params }: PageProps) {
  const loaded = await loadSuburb(await params);
  const { code, sal, profile, name, geometry, context, councilLink } = loaded;

  return (
    <DashboardLayout>
      <SuburbPageMeta {...loaded} />
      <div className="mx-auto max-w-[1072px] px-4 pb-14">
        <SuburbContextBar
          stateCode={code}
          suburbName={name}
          salCode={sal}
          council={councilLink}
          neighbours={context?.nearby}
          basis={context?.nearbyBasis}
        />
        <p className="mt-2 text-xs text-muted-foreground">
          For state-level context, explore the{" "}
          <Link
            href={`/economy/${stateSlug(code)}`}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            {STATE_NAMES[code]} economy
          </Link>
          .
        </p>
        <div className="pt-6">
          <SuburbProfile
            salCode={sal}
            regionCode={undefined}
            stateCode={code}
            profile={profile}
            context={context}
            geometry={geometry}
          />
        </div>
      </div>
    </DashboardLayout>
  );
}
