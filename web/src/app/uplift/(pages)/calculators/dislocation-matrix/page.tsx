import "~/styles/uplift/tools.css";
import { loadCalculatorData } from "~/app/calculators/calculator-data";
import { CalculatorPage } from "~/@/components/uplift/tools/calculator-page";
import { DislocationTool } from "~/@/components/uplift/tools/dislocation-tool";
import { asicDate } from "~/@/lib/uplift/asic-date";

/** `/calculators/dislocation-matrix` in the uplift. The current one is app/calculators/dislocation-matrix/page.tsx. */
export { metadata } from "~/app/calculators/dislocation-matrix/page";

// As app/calculators/dislocation-matrix/page.tsx.
export const revalidate = 86400;

export default async function DislocationMatrixPage() {
  const { dislocationStocks, portfolioAsOf } = await loadCalculatorData();
  const asOf = asicDate(portfolioAsOf);
  return (
    <CalculatorPage
      slug="dislocation-matrix"
      crumb="Dislocation Matrix"
      title="ASX dislocation matrix"
      lead="Four weeks of change in short interest against one month of share price, for the stocks where short sellers are most active."
      action={{ href: "/pulse/divergence", label: "Register divergence feed" }}
      meta={{
        keywords: ["ASX short dislocation matrix", "short vs price divergence"],
        dataSource: "ASIC",
        lastUpdated: asOf ?? undefined,
      }}
    >
      <DislocationTool stocks={dislocationStocks} asOf={asOf} />
    </CalculatorPage>
  );
}
