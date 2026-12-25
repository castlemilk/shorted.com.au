import { Suspense } from "react";
import { ComparePanel } from "~/app/politicians/compare/compare-panel-loader";
import { metadata as current } from "~/app/politicians/compare/page";
import { CaveatNote, SourceLine } from "~/@/components/politicians/compliance";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { PoliticsNav } from "~/@/components/uplift/people/politics-nav";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/politicians/compare` in the uplift. The current one is app/politicians/compare/page.tsx. */

export const metadata = withShareImage(current, {
  alt: "Compare declared interests — Parliament's Portfolio",
});

// As app/politicians/compare/page.tsx.
export const revalidate = 21600;

export default function ComparePoliticiansPage() {
  return (
    <main id="content" className="sh-page sh-page--flat" data-public-document="politicians-compare-v1">
      <PageHead
        crumbs={[{ label: "Parliament’s Portfolio", href: "/politicians" }, { label: "Compare" }]}
        kicker="Parliament’s Portfolio · Influence layer"
        title="Compare declared interests"
        lead={
          <>
            Two federal parliamentarians, their register entries beside each other. Everything on this page is a count
            of entries on a form: the Registers of Members&rsquo; and Senators&rsquo; Interests record{" "}
            <strong>what</strong> is held and record no quantity and no value, so there is nothing here to total and
            nothing to rank.
          </>
        }
      />
      <PoliticsNav active="compare" />

      <div className="sh-kept">
        {/* The panel reads `?a=` and `?b=`, so a fixed page needs the boundary. */}
        <Suspense fallback={<p className="sh-people-note">Loading the picker…</p>}>
          <ComparePanel />
        </Suspense>
      </div>

      <div className="sh-kept sh-people-about">
        <SourceLine surface="politician comparison" />
        <CaveatNote />
      </div>
    </main>
  );
}
