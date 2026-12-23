import { Suspense } from "react";
import "~/styles/uplift/tools.css";
import { loadCalculatorData } from "~/app/calculators/calculator-data";
import { shortDate } from "~/@/components/uplift/format";
import { CalculatorPage } from "~/@/components/uplift/tools/calculator-page";
import { Dcf, DcfCalculator } from "~/@/components/uplift/tools/dcf-tool";

/** `/calculators/reverse-dcf` in the uplift. The current one is app/calculators/reverse-dcf/page.tsx. */
export { metadata } from "~/app/calculators/reverse-dcf/page";

// As app/calculators/reverse-dcf/page.tsx.
export const revalidate = 86400;

export default async function ReverseDcfPage() {
  const { rbaRatePct, rbaAsOf } = await loadCalculatorData();
  const rate = { rbaRatePct, rbaAsOf };
  return (
    <CalculatorPage
      slug="reverse-dcf"
      crumb="Reverse-DCF Calculator"
      title="ASX reverse DCF calculator"
      lead={
        <>
          Start from the share price and work back to the ten years of cash flow growth it assumes. The
          return starts from the RBA cash rate, {rbaRatePct.toFixed(2)}%
          {rbaAsOf ? ` as of ${shortDate(rbaAsOf, true)}` : ""}.
        </>
      }
      meta={{
        keywords: ["ASX reverse DCF calculator", "implied growth valuation"],
        dataSource: "RBA & ASIC",
      }}
    >
      {/* The address is read in the browser. Until then, the calculator with its own start. */}
      <Suspense fallback={<Dcf {...rate} />}>
        <DcfCalculator {...rate} />
      </Suspense>
    </CalculatorPage>
  );
}
