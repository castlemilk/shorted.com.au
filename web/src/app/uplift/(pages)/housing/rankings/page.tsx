import "~/styles/uplift/places.css";
import { metadata as current } from "~/app/housing/rankings/page";
import {
  BreadcrumbListSchema,
  ItemListStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { LinkTiles, Sources } from "~/@/components/uplift/places/parts";
import { ButtonLink, Section, TextLink } from "~/@/components/uplift/primitives";
import { siteConfig } from "~/@/config/site";
import { HOUSING_RANKINGS } from "~/@/lib/housing-rankings/registry";
import { ALL_STATES, STATE_NAMES, stateSlug } from "~/@/lib/housing/states";
import { rankingTitle } from "~/@/lib/uplift/places";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/housing/rankings` in the uplift. The current one is app/housing/rankings/page.tsx. */

export const metadata = withShareImage(current, { alt: "Australian Suburb House Price Rankings" });

export const revalidate = 21600;

const breadcrumbSchema = [
  { name: "Home", url: siteConfig.url },
  { name: "Housing", url: `${siteConfig.url}/housing` },
  { name: "Rankings", url: `${siteConfig.url}/housing/rankings` },
];

export default function HousingRankingsPage() {
  const rankings = Object.values(HOUSING_RANKINGS);
  // Only states with a priced suburb feed have rankings.
  const states = ALL_STATES.map((stateCode) => ({
    stateCode,
    name: STATE_NAMES[stateCode]!,
    rows: rankings.filter((ranking) => ranking.stateCode === stateCode),
  })).filter(({ rows }) => rows.length > 0);

  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbListSchema items={breadcrumbSchema} />
      <ItemListStructuredData
        name="Australian Suburb House Price Rankings"
        description="State-by-state suburb rankings from Valuer-General-derived prices and ABS Census demographics."
        itemType="WebPage"
        items={rankings.map((ranking) => ({
          name: ranking.h1,
          url: `${siteConfig.url}/housing/rankings/${ranking.slug}`,
          description: ranking.dek,
        }))}
      />

      <PageHead
        crumbs={[{ label: "Housing", href: "/housing" }, { label: "Rankings" }]}
        kicker="Housing"
        title="Australian suburb house price rankings"
        lead={`${rankings.length} fixed, live rankings over Australian suburbs: price extremes, year-on-year median movement and a simple price-to-household-income comparison. Choose a state or territory below.`}
        actions={
          <ButtonLink href="/housing" icon="housing">
            National housing dashboard
          </ButtonLink>
        }
      />

      {states.map(({ stateCode, name, rows }) => (
        <Section
          key={stateCode}
          id={`rankings-${stateSlug(stateCode)}`}
          title={name}
          sub={`${rows.length} rankings`}
          action={{ href: `/housing/${stateSlug(stateCode)}`, label: `All ${name} suburbs` }}
        >
          <LinkTiles
            items={rows.map((ranking) => ({
              href: `/housing/rankings/${ranking.slug}`,
              title: rankingTitle(ranking.h1),
              body: ranking.dek,
            }))}
          />
        </Section>
      ))}

      <Sources>
        Rankings use Valuer-General-derived median house prices delivered by ListStateSuburbs and
        ABS Census demographics. Zero-price records and suburbs below 200 residents are excluded;
        price-to-income pages also require positive household income. Medians describe the sales mix
        and are not valuations, forecasts or advice. See current asking price reductions on the{" "}
        <TextLink href="/price-drops">property price-drops board</TextLink>.
      </Sources>
    </main>
  );
}
