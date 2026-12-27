import { Suspense } from "react";
import "~/styles/uplift/tools.css";
import { loadCalculatorData } from "~/app/calculators/calculator-data";
import { metadata as current } from "~/app/calculators/page";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { JsonLd } from "~/@/components/seo/json-ld";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { shortDate } from "~/@/components/uplift/format";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { CalculatorLinks } from "~/@/components/uplift/tools/calculator-page";
import { CalculatorTabs } from "~/@/components/uplift/tools/calculator-tabs";
import { siteConfig } from "~/@/config/site";
import { withShareImage } from "~/@/lib/uplift/share-image";
import { asicDate } from "~/@/lib/uplift/asic-date";

/** `/calculators` in the uplift: the four on one page. The current one is app/calculators/page.tsx. */

export const metadata = withShareImage(current, {
  alt: "ASX Short Squeeze, Reverse-DCF & Portfolio Stress Calculators",
});

// As app/calculators/page.tsx.
export const revalidate = 86400;

const URL = `${siteConfig.url}/calculators`;

export default async function CalculatorsPage() {
  const { rbaRatePct, rbaAsOf, portfolioReferences, portfolioAsOf, dislocationStocks } =
    await loadCalculatorData();
  const asOf = asicDate(portfolioAsOf);

  return (
    <main
      id="content"
      className="sh-page sh-page--flat sh-tools"
      data-public-document="calculators-v1"
    >
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Calculators", url: URL },
        ]}
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebApplication",
          name: "Shorted ASX Short Squeeze, Reverse-DCF, Portfolio Stress & Dislocation Calculators",
          url: URL,
          applicationCategory: "FinanceApplication",
          operatingSystem: "Any",
          description:
            "Interactive Australian stock market modelling suite: Short Squeeze Days-to-Cover Simulator, 10-year Reverse-DCF Scenario Modeller, Portfolio Short-Exposure Stress-Tester, and Sector Dislocation Matrix.",
          offers: { "@type": "Offer", price: "0", priceCurrency: "AUD" },
        }}
      />
      <LLMMeta
        title="ASX Short Squeeze & Reverse-DCF Calculators"
        description="Interactive days-to-cover squeeze simulator and 10-year Reverse-DCF calculator for Australian Securities Exchange equities."
        keywords={[
          "ASX short squeeze calculator",
          "days to cover calculator",
          "ASX reverse DCF calculator",
        ]}
        dataSource="ASIC & RBA"
        dataFrequency="daily"
      />

      <PageHead
        kicker="Tools"
        title="ASX short squeeze and valuation calculators"
        lead={
          <>
            Four ways to test a crowded short. See how many days short sellers need to buy back, or the
            growth a share price assumes at the RBA cash rate of {rbaRatePct.toFixed(2)}%
            {rbaAsOf ? `, as of ${shortDate(rbaAsOf, true)}` : ""}.
          </>
        }
      />

      <Suspense fallback={<div className="sh-card sh-tools-wait" aria-busy />}>
        <CalculatorTabs
          rate={{ rbaRatePct, rbaAsOf }}
          stress={{ references: portfolioReferences, asOf }}
          dislocation={{ stocks: dislocationStocks, asOf }}
        />
      </Suspense>

      <CalculatorLinks title="Each on its own page" />
      <div className="sh-kept">
        <DigestSubscribeStrip context="calculators" />
      </div>
    </main>
  );
}
