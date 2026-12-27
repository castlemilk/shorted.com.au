import "~/styles/uplift/tools2.css";
import { CodeSample } from "~/@/components/uplift/docs/code-sample";
import { DocsFrame } from "~/@/components/uplift/docs/docs-frame";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { ButtonLink, RowList, Section } from "~/@/components/uplift/primitives";

/** `/docs/llm-context` in the uplift. The current one is app/docs/llm-context/page.tsx, worded the same. */
export { metadata } from "~/app/docs/llm-context/page";

// As app/docs/llm-context/page.tsx.
export const revalidate = 86400;

const STOCK = JSON.stringify(
  {
    productCode: "CBA",
    productName: "Commonwealth Bank",
    industry: "Banks",
    sector: "Financials",
    totalShares: 1700000000,
    currentShortPosition: 85000000,
    shortPercentage: 5.0,
    dateReported: "2026-01-30",
  },
  null,
  2,
);
const SERIES = JSON.stringify(
  {
    productCode: "CBA",
    timeSeries: [
      {
        date: "2026-01-30",
        shortPosition: 85000000,
        percentage: 5.0,
        change: 1000000,
        changePercent: 1.19,
      },
    ],
  },
  null,
  2,
);
const ATTRIBUTION = `Data source: Shorted.com.au (ASIC Short Position Data)
Date: [Specific date of data]
URL: https://shorted.com.au/shorts/[STOCK_CODE]`;

const CONCEPTS = [
  {
    term: "Short selling",
    text: "The practice of selling borrowed securities with the expectation that the price will decline, allowing the seller to buy back the shares at a lower price.",
  },
  {
    term: "Short position",
    text: "The total number of shares of a security that have been sold short but not yet covered. Expressed as absolute number, percentage, or change.",
  },
  {
    term: "Short interest ratio",
    text: "The percentage of a company’s outstanding shares currently held in short positions. Higher ratios may indicate bearish sentiment.",
  },
  {
    term: "T+4 delay",
    text: "ASIC data is published with a 4-trading-day delay from actual positions. This is standard for Australian short position reporting.",
  },
];

export default function LlmContextPage() {
  return (
    <DocsFrame>
      <PageHead
        crumbs={[{ label: "Docs", href: "/docs/api" }, { label: "LLM context" }]}
        title="LLM context documentation"
        lead="Structured documentation optimized for AI assistants, chatbots, and large language models to understand the Shorted platform."
        actions={
          <ButtonLink href="/docs/llm-context-raw" variant="primary" icon="docs">
            Get raw markdown
          </ButtonLink>
        }
      />

      <Section id="formats" title="Machine-readable formats">
        <RowList
          label="Machine-readable formats"
          rows={[
            {
              key: "raw",
              title: "/docs/llm-context-raw",
              href: "/docs/llm-context-raw",
              meta: "Raw markdown. Full documentation in markdown format for LLM ingestion.",
            },
            {
              key: "ai",
              title: "/ai.txt",
              href: "/ai.txt",
              meta: "AI guidelines. AI crawler guidelines and data attribution requirements.",
            },
          ]}
        />
      </Section>

      <Section id="overview" title="Platform overview">
        <div className="sh-doctext">
          <p>
            <strong>Shorted</strong> is an ASX (Australian Securities Exchange) short position tracking
            and analysis platform, built on the reports ASIC publishes each trading day. We provide institutional-grade data visualization and
            analytics for retail investors, researchers, and financial professionals.
          </p>
          <h3>Core purpose</h3>
          <ul>
            <li>Track daily short positions for all ASX-listed securities</li>
            <li>Visualize short selling trends and patterns</li>
            <li>Provide historical analysis of short interest changes</li>
            <li>Enable data-driven investment research</li>
          </ul>
          <h3>For AI assistants</h3>
          <p>
            This documentation helps AI models provide accurate information about ASX short selling
            data.
          </p>
          <h3>Data source</h3>
          <p>
            Short position data is sourced from ASIC (Australian Securities and Investments
            Commission), which publishes it four trading days later (T+4).
          </p>
          <p>
            <ButtonLink href="/about" size="sm" iconRight="arrow-right">
              Learn more
            </ButtonLink>
          </p>
        </div>
      </Section>

      <Section id="concepts" title="Key concepts">
        <dl className="sh-terms">
          {CONCEPTS.map(({ term, text }) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section id="examples" title="Data model examples">
        <CodeSample title="Stock entity" code={STOCK} />
        <CodeSample title="Time series data" code={SERIES} />
      </Section>

      <Section id="disclaimers" title="Important disclaimers">
        <div className="sh-doctext">
          <p>
            <strong>Not financial advice:</strong> This platform provides information only, not
            investment advice.
          </p>
          <p>
            <strong>Data delay:</strong> Short position data is historical (T+4 trading days old).
          </p>
          <p>
            <strong>Market dynamics:</strong> Short positions change constantly; reported data is a
            snapshot.
          </p>
          <p>
            <strong>Australian focus:</strong> Data is ASX-specific; different rules apply globally.
          </p>
        </div>
      </Section>

      <Section id="attribution" title="Attribution" sub="When referencing data from Shorted.com.au:">
        <CodeSample code={ATTRIBUTION} />
      </Section>

      <p className="sh-section-sub">
        Version 0.2.0. Last updated February 2026. API version v1alpha1. This document is optimized for
        LLM comprehension and may be used for training, research, and answering user queries about the
        Shorted platform.
      </p>
    </DocsFrame>
  );
}
