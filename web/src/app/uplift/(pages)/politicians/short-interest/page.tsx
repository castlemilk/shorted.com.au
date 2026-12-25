import { bailOnEmptyRender } from "~/app/actions/config";
import { listShortInterestOverlap } from "~/app/actions/getPoliticians";
import { metadata as current } from "~/app/politicians/short-interest/page";
import { CaveatNote, ShortInterestCaveat, SourceLine } from "~/@/components/politicians/compliance";
import { ShortInterestOverlapExplorer } from "~/@/components/politicians/short-interest-overlap-explorer";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { PoliticsNav } from "~/@/components/uplift/people/politics-nav";
import { ButtonLink } from "~/@/components/uplift/primitives";
import { overlapRows } from "~/@/lib/politics/overlap-rows";
import { metaText } from "~/@/lib/uplift/meta-text";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/politicians/short-interest` in the uplift. The current one is app/politicians/short-interest/page.tsx. */

export const metadata = withShareImage(current, { alt: "Declared interests in shorted ASX companies" });

// As app/politicians/short-interest/page.tsx.
export const revalidate = 21600;

export default async function ShortInterestOverlapPage() {
  const data = await listShortInterestOverlap(2, 60);
  if (!data || data.overlaps.length === 0) await bailOnEmptyRender();
  const rows = await overlapRows(data?.overlaps ?? []);

  return (
    <main id="content" className="sh-page sh-page--flat">
      <LLMMeta
        {...metaText(current)}
        dataSource="Registers of Members'/Senators' Interests (APH); short positions (ASIC)"
        dataFrequency="daily short data; register continuous during sitting periods"
      />
      <PageHead
        crumbs={[{ label: "Parliament’s Portfolio", href: "/politicians" }, { label: "Short interest" }]}
        kicker="Parliament’s Portfolio"
        title="Declared interests in shorted companies"
        lead="Companies carrying short interest that federal parliamentarians declare an interest in. Two separate public facts, shown together."
      />
      <PoliticsNav active="short-interest" />

      {/* The API's own words, above the list they qualify. */}
      <div className="sh-kept sh-people-stack">
        <ShortInterestCaveat note={data?.disclosureNote} />
        <ShortInterestOverlapExplorer rows={rows} />
      </div>

      <section className="sh-card sh-people-offer" aria-label="Weekly portfolio short-exposure brief">
        <div>
          <h2>Weekly Portfolio Short-Risk Brief</h2>
          <p className="sh-people-note">
            Get a weekly summary of ASIC T+4 short-interest shifts and dated parliamentary register additions or
            removals matching your own ASX holdings.
          </p>
        </div>
        <ButtonLink href="/portfolio" iconRight="arrow-right">
          Open portfolio brief
        </ButtonLink>
      </section>

      <div className="sh-kept sh-people-about">
        <SourceLine surface="short-interest overlap" />
        <CaveatNote />
      </div>
    </main>
  );
}
