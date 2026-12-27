import { Suspense } from "react";
import "~/styles/uplift/tools.css";
import { loadCalculatorData } from "~/app/calculators/calculator-data";
import { CalculatorPage } from "~/@/components/uplift/tools/calculator-page";
import { StressCalculator, StressTool } from "~/@/components/uplift/tools/stress-tool";
import { asicDate } from "~/@/lib/uplift/asic-date";

/** `/calculators/portfolio-stress-test` in the uplift. The current one is app/calculators/portfolio-stress-test/page.tsx. */
export { metadata } from "~/app/calculators/portfolio-stress-test/page";

// As app/calculators/portfolio-stress-test/page.tsx.
export const revalidate = 86400;

export default async function PortfolioStressTestPage() {
  const { portfolioReferences, portfolioAsOf } = await loadCalculatorData();
  const asOf = asicDate(portfolioAsOf);
  const data = { references: portfolioReferences, asOf };
  return (
    <CalculatorPage
      slug="portfolio-stress-test"
      crumb="Portfolio Stress-Tester"
      title="ASX portfolio stress test"
      lead="See how much of what you hold is a crowded short on ASIC’s figures, and what a fast move in those stocks would do."
      meta={{
        keywords: ["ASX portfolio short exposure", "portfolio stress test"],
        dataSource: "ASIC",
        lastUpdated: asOf ?? undefined,
      }}
    >
      {/* The address is read in the browser. Until then, the calculator with its own start. */}
      <Suspense fallback={<StressTool {...data} />}>
        <StressCalculator {...data} />
      </Suspense>
    </CalculatorPage>
  );
}
