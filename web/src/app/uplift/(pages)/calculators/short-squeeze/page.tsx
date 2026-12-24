import { Suspense } from "react";
import "~/styles/uplift/tools.css";
import { CalculatorPage } from "~/@/components/uplift/tools/calculator-page";
import { Squeeze, SqueezeCalculator } from "~/@/components/uplift/tools/squeeze-tool";

/** `/calculators/short-squeeze` in the uplift. The current one is app/calculators/short-squeeze/page.tsx. */
export { metadata } from "~/app/calculators/short-squeeze/page";

// As app/calculators/short-squeeze/page.tsx.
export const revalidate = 86400;

export default function ShortSqueezePage() {
  return (
    <CalculatorPage
      slug="short-squeeze"
      crumb="Short Squeeze Simulator"
      title="ASX short squeeze calculator"
      lead="Days to cover for any ASX stock. Set the shares short, the volume and how hard short sellers can buy, and see how long they need to get out."
      action={{ href: "/battlegrounds", label: "Live squeeze radar" }}
      meta={{
        keywords: ["ASX short squeeze calculator", "days to cover calculator"],
        dataSource: "ASIC",
      }}
    >
      {/* The address is read in the browser. Until then, the calculator with its own start. */}
      <Suspense fallback={<Squeeze />}>
        <SqueezeCalculator />
      </Suspense>
    </CalculatorPage>
  );
}
