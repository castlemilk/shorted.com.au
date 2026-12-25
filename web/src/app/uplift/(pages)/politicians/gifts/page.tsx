import { bailOnEmptyRender } from "~/app/actions/config";
import { listPoliticians } from "~/app/actions/getPoliticians";
import { loadPoliticianGifts } from "~/app/actions/politicianGifts";
import { metadata as current } from "~/app/politicians/gifts/page";
import { CaveatNote, SourceLine } from "~/@/components/politicians/compliance";
import { AboutThisData } from "~/@/components/politicians/explorer/about-this-data";
import { GiftsRegistryExplorer } from "~/@/components/politicians/gifts-registry-explorer";
import { JsonLd } from "~/@/components/seo/json-ld";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { PoliticsNav } from "~/@/components/uplift/people/politics-nav";
import {
  DESCRIPTION,
  GIFTS_JSON_LD,
  GIFTS_URL,
  REGISTER_LICENCE,
  REGISTER_SOURCE_URL,
  REPORT_ERROR_HREF,
  TITLE,
  parseIsoDate,
} from "~/@/lib/politics/gifts-page";
import { partyLabel } from "~/@/lib/politics/party-palette";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/politicians/gifts` in the uplift. The current one is app/politicians/gifts/page.tsx. */

export const metadata = withShareImage(current, {
  alt: "Parliamentary Gifts and Sponsored Travel Registry — Register of Interests",
});

// As app/politicians/gifts/page.tsx.
export const revalidate = 21600;

export default async function PoliticianGiftsPage() {
  const [initialData, roll] = await Promise.all([
    loadPoliticianGifts({ currentOnly: true, limit: 50, offset: 0 }),
    listPoliticians("", "", "", "", 500, 0),
  ]);
  const read = initialData.ok || initialData.entries.length > 0;
  if (!read) await bailOnEmptyRender();
  const partyOptions = [...new Set((roll?.politicians ?? []).map(({ partyAb }) => partyAb).filter(Boolean))].sort(
    (a, b) => partyLabel(a).localeCompare(partyLabel(b)),
  );

  return (
    <main
      id="content"
      className="sh-page sh-page--flat"
      data-public-document={read ? "politicians-gifts-v1" : undefined}
    >
      <JsonLd data={GIFTS_JSON_LD} />
      <LLMMeta
        title={TITLE}
        description={DESCRIPTION}
        url={GIFTS_URL}
        dataSource="Registers of Members' and Senators' Interests, Parliament of Australia (Items 11 & 12)"
        dataFrequency="continuous during sitting periods"
        keywords={["parliamentary gift registry", "sponsored travel", "register of interests"]}
      />
      <PageHead
        crumbs={[{ label: "Parliament’s Portfolio", href: "/politicians" }, { label: "Gifts and travel" }]}
        kicker="Parliament’s Portfolio"
        title="Gifts & sponsored travel registry"
        lead={
          <>
            Gifts (Item 11) and sponsored travel or hospitality (Item 12) declared in the Registers of Members&rsquo;
            and Senators&rsquo; Interests, in each member&rsquo;s own words. The registers record <strong>what</strong>{" "}
            was declared and for whom — they do not record monetary value.
          </>
        }
      />
      <PoliticsNav active="gifts" />

      <div className="sh-kept">
        <GiftsRegistryExplorer initialData={initialData} loadPage={loadPoliticianGifts} partyOptions={partyOptions} />
      </div>

      <div className="sh-kept sh-people-about">
        <p className="sh-people-note">
          Method: entries are drawn verbatim from Items 11 (Gifts) and 12 (Sponsored travel or hospitality) of published
          parliamentary registers. Topic chips apply descriptive keyword matching over declared text so readers can
          browse common categories; every row links directly to its source APH PDF. Counts reflect register extraction
          coverage as much as lodgement frequency.
        </p>
        <SourceLine surface="gifts and sponsored travel registry" asAt={parseIsoDate(initialData.summary.asAt)} />
        <AboutThisData
          sourceHref={REGISTER_SOURCE_URL}
          licence={REGISTER_LICENCE}
          asAt={initialData.summary.asAt}
          updateCadence="Re-extracted as new register statements and alterations are published."
          methodologyHref="#method-and-caveats"
          reportErrorHref={REPORT_ERROR_HREF}
        />
        <div id="method-and-caveats">
          <CaveatNote />
        </div>
      </div>
    </main>
  );
}
