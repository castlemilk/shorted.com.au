import { bailOnEmptyRender } from "~/app/actions/config";
import { listPoliticians } from "~/app/actions/getPoliticians";
import { getRegisterActivityAsAt, loadRegisterActivity } from "~/app/actions/registerActivity";
import { metadata as current } from "~/app/politicians/changes/page";
import { CaveatNote, SourceLine } from "~/@/components/politicians/compliance";
import { RegisterActivityExplorer } from "~/@/components/politicians/register-activity-explorer";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { PoliticsNav } from "~/@/components/uplift/people/politics-nav";
import { partyLabel } from "~/@/lib/politics/party-palette";
import { metaText } from "~/@/lib/uplift/meta-text";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/politicians/changes` in the uplift. The current one is app/politicians/changes/page.tsx. */

export const metadata = withShareImage(current, {
  alt: "Register of Interests — recent additions and removals",
});

// As app/politicians/changes/page.tsx.
export const revalidate = 21600;

export default async function RegisterChangesPage() {
  const page = await loadRegisterActivity({});
  const [asAt, roll] = await Promise.all([
    getRegisterActivityAsAt(page.windowDays),
    listPoliticians("", "", "", "", 500, 0),
  ]);
  if (!page.ok || !page.railsOk || page.events.length === 0) await bailOnEmptyRender();

  // From the roll, never the palette: two abbreviations share the name "Liberal".
  const partyOptions = [...new Set((roll?.politicians ?? []).map(({ partyAb }) => partyAb).filter(Boolean))].sort(
    (a, b) => partyLabel(a).localeCompare(partyLabel(b)),
  );

  return (
    <main id="content" className="sh-page sh-page--flat">
      <LLMMeta
        {...metaText(current)}
        dataSource="Registers of Members' and Senators' Interests, Parliament of Australia"
        dataFrequency="continuous during sitting periods"
      />
      <PageHead
        crumbs={[{ label: "Parliament’s Portfolio", href: "/politicians" }, { label: "Changes" }]}
        kicker="Parliament’s Portfolio"
        title="Register additions and removals"
        lead="Entries that entered or left the registers, newest first. These are register events, not transactions — an entry can disappear because an asset was disposed of, because a declaration was corrected, or because the member left parliament."
      />
      <PoliticsNav active="changes" />

      <div className="sh-kept">
        <RegisterActivityExplorer initialPage={page} loadPage={loadRegisterActivity} partyOptions={partyOptions} />
      </div>

      <div className="sh-kept sh-people-about">
        <p className="sh-people-note">
          Method: every count on this page is of DATED register events — an entry whose start date the register never
          stated has no point on a timeline and is excluded rather than placed at a parliament&rsquo;s opening. Counts
          are of entries and of people; the registers record no quantity and no value. A member&rsquo;s event count
          reflects how much of their register we have read as well as what they lodged, so a low count is coverage, not
          a finding.
        </p>
        <SourceLine surface="register changes" asAt={asAt} />
        <CaveatNote />
      </div>
    </main>
  );
}
