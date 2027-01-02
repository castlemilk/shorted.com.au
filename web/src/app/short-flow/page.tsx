import type { Metadata } from "next";
import Link from "next/link";

import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "@/components/seo/llm-meta";
import { siteConfig } from "~/@/config/site";
import { GrossShortFlowExplorer } from "@/components/short-flow/gross-short-flow-explorer";
import { bailOnEmptyRender } from "~/app/actions/config";
import { fetchLatestGrossShortSales } from "~/server/gross-short-sales";
import { eyebrow, lede, pageTitle } from "@/lib/typography";

const URL = "https://shorted.com.au/short-flow";
const TITLE = "ASX T+1 Daily Gross Short Sales (Early Short-Flow)";
const DESCRIPTION =
  "Daily ASX T+1 gross short sales turnover compared side-by-side with ASIC T+4 aggregate net short interest across ASX-listed securities.";

export const revalidate = 21600;

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: URL },
  openGraph: {
    type: "website",
    url: URL,
    title: TITLE,
    description: DESCRIPTION,
    siteName: "Shorted",
    locale: "en_AU",
  },
  twitter: {
    card: "summary_large_image",
    creator: "@shorted___",
  },
};

export default async function ShortFlowPage() {
  const snapshot = await fetchLatestGrossShortSales({ limit: 250 });
  if (!snapshot.ok) {
    await bailOnEmptyRender();
  }

  return (
    <>
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Short Flow", url: URL },
        ]}
      />
      <LLMMeta
        title={TITLE}
        description={DESCRIPTION}
        url={URL}
        keywords={[
          "ASX gross short sales",
          "T+1 short flow",
          "ASX short selling",
          "ASIC short interest",
          "Australian stock market shorts",
        ]}
        dataSource="ASX (Daily Gross Short Sales), ASIC (Aggregate Short Positions)"
        dataFrequency="daily (ASX T+1 gross short sales; ASIC T+4 net aggregate positions)"
        lastUpdated={snapshot.reportDate ?? undefined}
      />
      <DashboardLayout>
        <div className="mx-auto max-w-5xl space-y-8 px-4 py-8">
          <header className="space-y-3">
            <p className={eyebrow}>ASX T+1 Early Short-Flow</p>
            <h1 className={pageTitle}>Daily Gross Short Sales</h1>
            <p className={lede}>
              ASX&rsquo;s T+1 daily gross short sales report, shown alongside each
              security&rsquo;s latest ASIC T+4 aggregate net short interest.
            </p>
            {snapshot.reportDate ? (
              <p className="text-xs text-muted-foreground">
                Latest ASX T+1 trading date:{" "}
                <span className="tabular-nums font-medium text-foreground">
                  {snapshot.reportDate}
                </span>{" "}
                ·{" "}
                <span className="tabular-nums font-medium text-foreground">
                  {snapshot.count}
                </span>{" "}
                reported {snapshot.count === 1 ? "security" : "securities"}
              </p>
            ) : null}
          </header>

          <aside
            aria-label="Methodology distinction between T+1 gross short sales and T+4 net short positions"
            className="rounded-lg border border-border/80 bg-muted/20 p-4 text-xs leading-relaxed text-muted-foreground"
          >
            <p className="font-medium text-foreground">
              T+1 Gross Turnover vs. T+4 Net Short Positions
            </p>
            <p className="mt-1">
              <strong className="font-medium text-foreground">
                ASX T+1 Gross Short Sales
              </strong>{" "}
              record the total volume of shares sold short during a single trading
              day before intraday covering, market-making offsets, or netting.{" "}
              <strong className="font-medium text-foreground">
                ASIC T+4 Aggregate Short Interest
              </strong>{" "}
              reports total open net short positions four trading days later. High
              daily gross short turnover can reflect intraday hedging or liquidity
              provision without necessarily increasing net short interest. Missing
              figures are displayed as{" "}
              <span className="font-mono text-foreground">—</span>, never coerced
              to zero.
            </p>
          </aside>

          <GrossShortFlowExplorer
            rows={snapshot.items}
            reportDate={snapshot.reportDate}
          />

          <footer className="space-y-2 border-t pt-6 text-xs text-muted-foreground">
            <p>
              Sources: ASX Daily Gross Short Sales report (
              <a
                href="https://www.asx.com.au/data/shortsell.txt"
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-dotted underline-offset-2 hover:text-foreground"
              >
                asx.com.au/data/shortsell.txt
              </a>
              , T+1) and ASIC Daily Aggregate Short Position reports (T+4).
            </p>
            <p>
              Informational market data only — not financial advice.{" "}
              <Link
                href="/shorts"
                prefetch={false}
                className="underline decoration-dotted underline-offset-2 hover:text-foreground"
              >
                View full ASIC T+4 rankings →
              </Link>
            </p>
          </footer>
        </div>
      </DashboardLayout>
    </>
  );
}
