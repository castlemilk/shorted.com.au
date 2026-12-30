import type { Metadata } from "next";
import Link from "next/link";

import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { CashRunwayExplorer } from "@/components/cash-runway/cash-runway-explorer";
import { LLMMeta } from "@/components/seo/llm-meta";
import { eyebrow, lede, pageTitle, sectionTitle } from "@/lib/typography";
import { bailOnEmptyRender } from "~/app/actions/config";
import { fetchCashRunwayFeed } from "~/server/cash-runway";

const URL = "https://shorted.com.au/cash-runway";
const TITLE = "ASX Cash Runway Tracker — Appendix 4C & 5B Filings vs Short Interest";
const DESCRIPTION =
  "Quarterly cash runway extracted directly from ASX Appendix 4C (tech & industrial) and Appendix 5B (mining & resources) filings, shown alongside ASIC T+4 aggregate short interest.";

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

export default async function CashRunwayPage() {
  const feed = await fetchCashRunwayFeed({ limit: 250 });
  if (!feed.ok) {
    await bailOnEmptyRender();
  }

  return (
    <>
      <LLMMeta
        title={TITLE}
        description={DESCRIPTION}
        url={URL}
        dataSource="ASX Appendix 4C & Appendix 5B Quarterly Cash Flow Reports; ASIC T+4 Daily Short Position Reports"
        dataFrequency="quarterly cash flow filings; daily T+4 short interest"
      />
      <DashboardLayout>
        <div className="mx-auto max-w-6xl space-y-8 px-4 py-8">
          <header className="space-y-3">
            <p className={eyebrow}>
              <Link href="/shorts" className="hover:underline">
                ASX Short Interest
              </Link>{" "}
              / Quarterly Liquidity
            </p>
            <h1 className={pageTitle}>
              ASX Appendix 4C &amp; 5B Cash Runway Tracker
            </h1>
            <p className={lede}>
              Estimated quarters of funding extracted deterministically from official ASX
              Appendix 4C and Appendix 5B quarterly cash flow reports, juxtaposed with ASIC
              T+4 aggregate short interest.
            </p>
          </header>

          <CashRunwayExplorer rows={feed.items} failed={!feed.ok} />

          <section
            aria-labelledby="methodology-heading"
            className="space-y-4 border-t border-border/80 pt-6"
          >
            <h2 id="methodology-heading" className={sectionTitle}>
              Methodology &amp; Data Sources
            </h2>
            <div className="grid gap-4 text-xs leading-relaxed text-muted-foreground sm:grid-cols-2">
              <div className="space-y-2 rounded-lg border border-border/70 bg-card/50 p-4">
                <p className="font-medium text-foreground">
                  Appendix 4C vs Appendix 5B
                </p>
                <p>
                  <strong className="text-foreground">Appendix 4C</strong> is lodged quarterly
                  under ASX Listing Rule 4.7B by early-stage technology, biotech, and
                  industrial entities.{" "}
                  <strong className="text-foreground">Appendix 5B</strong> is lodged under
                  Listing Rule 5.3 by mining and oil &amp; gas exploration entities. Each row
                  shows the latest lodged quarter per ASX code with a direct link to the source
                  PDF.
                </p>
              </div>
              <div className="space-y-2 rounded-lg border border-border/70 bg-card/50 p-4">
                <p className="font-medium text-foreground">
                  Item 8.5 / 8.7 / 8.8 Quarters &amp; ASIC T+4 Short Interest
                </p>
                <p>
                  Estimated quarters of funding reflects the entity&rsquo;s own Item 8.5 (4C)
                  or Item 8.7 / 8.8 (5B) disclosure. When operating cash flow is above
                  zero, or the filing answers <code className="font-mono">N/A</code>, the row
                  is labelled <strong className="text-foreground">Cash-flow +</strong> rather
                  than zero. A figure that the filing&rsquo;s own cash and spending rule out was
                  misread, and is left out. Unstated figures and absent ASIC T+4 short positions remain{" "}
                  <code className="font-mono">—</code>. Monetary amounts are displayed in the
                  filing&rsquo;s reported currency (e.g. A$ or US$).
                </p>
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Sources: {feed.source}. Informational data only — not financial advice. Always
              verify capital-raising disclosures, undrawn facilities, and subsequent
              announcements directly in the linked ASX filing.
            </p>
          </section>
        </div>
      </DashboardLayout>
    </>
  );
}
