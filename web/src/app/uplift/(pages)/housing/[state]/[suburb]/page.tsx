import "~/styles/uplift/places.css";
import { SuburbPageMeta, loadSuburb } from "~/app/housing/[state]/[suburb]/load-suburb";
import { generateMetadata as current } from "~/app/housing/[state]/[suburb]/page";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { StateSwitch } from "~/@/components/uplift/places/state-switch";
import { Suburb, suburbFigures } from "~/@/components/uplift/places/suburb";
import { FigureStrip } from "~/@/components/uplift/figure-strip";
import { ButtonLink, TextLink } from "~/@/components/uplift/primitives";
import {
  STATE_NAMES,
  splitSalName,
  stateSlug,
  suburbExplorerHref,
  suburbHref,
} from "~/@/lib/housing/states";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/housing/[state]/[suburb]` in the uplift. The current one is app/housing/[state]/[suburb]/page.tsx. */

type Params = Parameters<typeof current>[0];

export async function generateMetadata(props: Params) {
  return withShareImage(await current(props), {
    alt: "Suburb house prices & demographics — Shorted.com.au",
  });
}

export const revalidate = 604800;
/** None at build time: the first visitor of each makes it, as on the current page. */
export function generateStaticParams(): Array<{ state: string; suburb: string }> {
  return [];
}

export default async function SuburbPage({ params }: Params) {
  const loaded = await loadSuburb(await params);
  const { code, sal, profile, name, priced, geometry, context, councilLink } = loaded;
  const { summary, demographics, banner } = profile;
  const { place, region } = splitSalName(name);
  const stateName = STATE_NAMES[code] ?? code;
  const suburb = { stateCode: code, salCode: sal, profile, context, geometry };
  const near = context?.nearby.slice(0, 2) ?? [];

  return (
    <main id="content" className="sh-page sh-page--flat">
      <SuburbPageMeta {...loaded} />

      <PageHead
        crumbs={[
          { label: "Housing", href: "/housing" },
          { label: stateName, href: `/housing/${stateSlug(code)}` },
          ...(councilLink ? [{ label: councilLink.name, href: councilLink.href }] : []),
          { label: name },
        ]}
        kicker={[
          region,
          stateName,
          summary.postcode,
          demographics?.censusYear ? `Census ${demographics.censusYear}` : "",
        ]
          .filter(Boolean)
          .join(", ")}
        title={place}
        lead={banner?.blurb}
        actions={
          <>
            <ButtonLink
              href={suburbExplorerHref(code, sal)}
              icon="map-pin"
              aria-label={`View ${name} on the ${stateName} map`}
            >
              View on the map
            </ButtonLink>
            {priced && (
              <ButtonLink
                href={`/housing/calculators?price=${Math.round(summary.latestMedianPrice)}&state=${code}`}
                icon="calculator"
              >
                Estimate repayments
              </ButtonLink>
            )}
            <StateSwitch stateCode={code} base="/housing" />
          </>
        }
      />

      <FigureStrip label={`${place} at a glance`} items={suburbFigures(suburb)} />

      <p className="sh-muted">
        For state-level context, explore the{" "}
        <TextLink href={`/economy/${stateSlug(code)}`}>{stateName} economy</TextLink>.
        {near.length > 0 && (
          <>
            {" "}
            {context?.nearbyBasis === "postcode" ? "Same postcode" : "Similar price"}:{" "}
            {near.map((other, index) => (
              <span key={other.salCode}>
                {index > 0 && ", "}
                <TextLink href={suburbHref(code, other)}>{other.salName}</TextLink>
              </span>
            ))}
            .
          </>
        )}
      </p>

      <Suburb {...suburb} />
    </main>
  );
}
