import "~/styles/uplift/places.css";
import { notFound } from "next/navigation";
import { loadCouncilIndex } from "~/app/housing/[state]/council/council-index";
import { CouncilIndexMap } from "~/@/components/housing/council/council-client";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { JsonLd } from "~/@/components/seo/json-ld";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { CouncilTable } from "~/@/components/uplift/places/council-table";
import { NearScreen } from "~/@/components/uplift/places/lazy";
import { PageNote, Sources } from "~/@/components/uplift/places/parts";
import { StateSwitch } from "~/@/components/uplift/places/state-switch";
import { Section, TextLink } from "~/@/components/uplift/primitives";
import { SITE } from "~/@/lib/housing/council-page";
import { STATE_NAMES, slugToState, stateSlug } from "~/@/lib/housing/states";

/** `/housing/[state]/council` in the uplift. The current one is app/housing/[state]/council/page.tsx. */

export { generateMetadata } from "~/app/housing/[state]/council/page";

export const revalidate = 86400;
/** None at build time: the first visitor of each makes it, so the build does not grow twice. */
export function generateStaticParams(): Array<{ state: string }> {
  return [];
}

export default async function StateCouncilsPage({
  params,
}: {
  params: Promise<{ state: string }>;
}) {
  const { state } = await params;
  const code = slugToState(state);
  if (!code) notFound();
  const name = STATE_NAMES[code]!;
  const slug = stateSlug(code);
  const { rows, dropsStamps, erpYear, approvalsThrough, medianPeriod, fagYear, url, itemList } =
    await loadCouncilIndex(code);

  return (
    <main id="content" className="sh-page sh-page--flat">
      {rows.length === 0 && <span hidden data-isr-shell="empty" />}
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: SITE },
          { name: "Housing", url: `${SITE}/housing` },
          { name, url: `${SITE}/housing/${slug}` },
          { name: "Councils", url },
        ]}
      />
      {rows.length > 0 && <JsonLd data={itemList} />}

      <PageHead
        crumbs={[
          { label: "Housing", href: "/housing" },
          { label: name, href: `/housing/${slug}` },
          { label: "Councils" },
        ]}
        kicker="Local government"
        title={`${name} councils`}
        lead={
          code === "ACT" ? (
            <>
              The ACT has no local councils: the ACT Government delivers municipal services across
              the whole territory, which ABS treats as one unincorporated area.{" "}
              <TextLink href={`/housing/${slug}`}>Explore ACT suburbs on the map</TextLink>
            </>
          ) : (
            <>
              Every {name} local government area with the facts we hold for it. Population is the
              ABS estimated resident population{erpYear ? ` at 30 June ${erpYear}` : ""}; house
              medians are council-wide, not any suburb’s. Sort the table by any column.
            </>
          )
        }
        actions={<StateSwitch stateCode={code} base="/housing" suffix="/council" />}
      />

      {rows.length === 0 ? (
        <PageNote>The councils did not load. Please try again shortly.</PageNote>
      ) : (
        <CouncilTable
          stateCode={code}
          stateName={name}
          councils={rows}
          erpYear={erpYear}
          medianPeriod={medianPeriod}
          fagYear={fagYear}
        />
      )}

      {code !== "ACT" && rows.length > 1 && (
        <Section id="council-map" title={`${name} council map`}>
          <div className="sh-card sh-pl-map sh-kept">
            <NearScreen tall>
              <CouncilIndexMap stateCode={code} councils={rows} dropsStamps={dropsStamps} />
            </NearScreen>
          </div>
        </Section>
      )}

      <Sources>
        ABS ASGS 2024 local government areas and estimated resident population; council-wide medians
        from ABS Data by Region; grants from the Financial Assistance Grants (Dept of
        Infrastructure){fagYear ? `, ${fagYear},` : ""} per ABS resident; approvals from ABS
        Building Approvals{approvalsThrough ? `, 12 months to ${approvalsThrough}` : ""}; SEIFA
        2021. Hazard shares are population-weighted over member suburbs a state layer covers, and
        shown only where covered suburbs hold at least half the council’s residents; a dash means no
        source covers enough of it, not zero. ABS, Dept of Infrastructure and state data CC BY 4.0.
      </Sources>
    </main>
  );
}
