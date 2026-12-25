import { Suspense } from "react";
import "~/styles/uplift/kept-page.css";
import "~/styles/uplift/tools2.css";
import { CompareIsland } from "~/app/strategies/compare/compare-island";
import { PageHead } from "~/@/components/uplift/page/page-head";

/** `/strategies/compare` in the uplift. The picker, its sign-in and the comparison are the current page's. */
export { metadata } from "~/app/strategies/compare/page";

export default function CompareStrategiesPage() {
  return (
    <main id="content" className="sh-page sh-page--flat">
      <PageHead
        crumbs={[{ label: "Strategies", href: "/strategies" }, { label: "Compare" }]}
        title="Compare strategies"
        lead="Two or three strategies over the window they all cover, with their curves on one scale."
      />
      <div className="sh-kept sh-keptpage sh-t2-kept sh-t2-island">
        <Suspense
          fallback={
            <p role="status" aria-busy="true">
              Loading the comparison
            </p>
          }
        >
          <CompareIsland />
        </Suspense>
      </div>
    </main>
  );
}
