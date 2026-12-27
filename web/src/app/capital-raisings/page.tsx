import type { Metadata } from "next";
import Link from "next/link";

import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { LLMMeta } from "@/components/seo/llm-meta";
import { CapitalRaisingsExplorer } from "@/components/capital-raisings/capital-raisings-explorer";
import { bailOnEmptyRender } from "~/app/actions/config";
import { fetchCapitalRaisingsFeed } from "~/server/radars";
import { eyebrow, lede, pageTitle } from "@/lib/typography";

const URL = "https://shorted.com.au/capital-raisings";
const TITLE = "ASX Capital Raisings & Dilution Radar";
const DESCRIPTION =
  "Recent price-sensitive ASX placements, Share Purchase Plans, entitlement offers, and Appendix 3B filings joined with ASIC short interest and Appendix 4C/5B cash runway.";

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

export default async function CapitalRaisingsPage() {
  const feed = await fetchCapitalRaisingsFeed({ days: 90, limit: 200 });
  if (!feed.ok) {
    await bailOnEmptyRender();
  }

  return (
    <>
      <LLMMeta
        title={TITLE}
        description={DESCRIPTION}
        url={URL}
        keywords={[
          "ASX capital raisings",
          "ASX placements",
          "Share Purchase Plan ASX",
          "ASX dilution radar",
          "shorted stocks raising capital",
        ]}
        dataSource="ASX Announcements (Placements, SPPs, Entitlement Offers, Appendix 3B), ASIC Short Positions"
        dataFrequency="daily"
      />
      <DashboardLayout>
        <div className="mx-auto max-w-5xl space-y-8 px-4 py-8">
          <header className="space-y-3">
            <p className={eyebrow}>Equity Supply &amp; Dilution Tracker</p>
            <h1 className={pageTitle}>ASX Capital Raisings &amp; Dilution Radar</h1>
            <p className={lede}>
              Price-sensitive placements, Share Purchase Plans, entitlement
              offers, and Appendix 3B proposed issues across the ASX over the
              past 90 days, cross-referenced with ASIC short interest and
              quarterly cash runway.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
              <Link href="/cash-runway" prefetch={false} className="text-primary hover:underline">
                Appendix 4C/5B Cash Runway →
              </Link>
              <Link href="/squeeze-radar" prefetch={false} className="text-primary hover:underline">
                Days-to-Cover Squeeze Radar →
              </Link>
              <Link href="/short-flow" prefetch={false} className="text-primary hover:underline">
                T+1 Gross Short Flow →
              </Link>
            </div>
          </header>

          <CapitalRaisingsExplorer
            items={feed.items}
            methodology={feed.methodology}
            failed={!feed.ok}
          />
        </div>
      </DashboardLayout>
    </>
  );
}
