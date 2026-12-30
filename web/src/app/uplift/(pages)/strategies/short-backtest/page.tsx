import { Suspense } from "react";
import "~/styles/uplift/tools.css";
import { metadata as current } from "~/app/strategies/short-backtest/page";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { JsonLd } from "~/@/components/seo/json-ld";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { ButtonLink, RowList, Section } from "~/@/components/uplift/primitives";
import { BacktestTool } from "~/@/components/uplift/tools/backtest-tool";
import { siteConfig } from "~/@/config/site";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/strategies/short-backtest` in the uplift. The current one is app/strategies/short-backtest/page.tsx. */

export const metadata = withShareImage(current, { alt: "ASX Short-Interest Strategy Backtester" });

// As app/strategies/short-backtest/page.tsx.
export const revalidate = 21600;

const URL = `${siteConfig.url}/strategies/short-backtest`;
const TITLE = "ASX Short-Interest Strategy Backtester";
const DESCRIPTION = current.description ?? "";

export default function ShortBacktestPage() {
  return (
    <main
      id="content"
      className="sh-page sh-page--flat sh-tools"
      data-public-document="short-backtest-v1"
    >
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Strategies", url: `${siteConfig.url}/strategies` },
          { name: "Short-Interest Backtester", url: URL },
        ]}
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebApplication",
          name: TITLE,
          url: URL,
          applicationCategory: "FinanceApplication",
          operatingSystem: "Any",
          description: DESCRIPTION,
          offers: { "@type": "Offer", price: "0", priceCurrency: "AUD" },
        }}
      />
      <LLMMeta
        title={TITLE}
        description={DESCRIPTION}
        url={URL}
        keywords={[
          "ASX short interest backtester",
          "T+4 ASIC lag backtest",
          "short covering strategy",
        ]}
        dataSource="ASIC & ASX"
        dataFrequency="daily"
      />

      <PageHead
        crumbs={[{ label: "Strategies", href: "/strategies" }, { label: "Short interest backtester" }]}
        kicker="Strategy sandbox"
        title="ASX short interest backtester"
        lead="Test a simple rule on one stock and see every trade it would have made. It buys only after ASIC’s report is out, four trading days later, and counts your costs."
        actions={
          <ButtonLink href="/strategies" iconRight="arrow-right">
            All strategies
          </ButtonLink>
        }
      />

      {/* A screen high, as the tool's own wait is: what follows it does not show and then go. */}
      <Suspense
        fallback={<div className="sh-card sh-tools-wait sh-tools-wait--rest" role="status" aria-busy />}
      >
        <BacktestTool />
      </Suspense>

      <Section id="backtest-next" title="Go further">
        <RowList
          label="Go further"
          rows={[
            {
              key: "breakout",
              title: "Crowded short breakout",
              href: "/strategies/crowded-short-breakout/backtest",
              meta: "A short interest rule tested across the whole market, not one stock.",
            },
            {
              key: "divergence",
              title: "Divergence signals",
              href: "/pulse/divergence",
              meta: "Stocks where short sellers and the share register disagree now.",
            },
          ]}
        />
      </Section>
      <div className="sh-kept">
        <DigestSubscribeStrip context="backtest" />
      </div>
    </main>
  );
}
