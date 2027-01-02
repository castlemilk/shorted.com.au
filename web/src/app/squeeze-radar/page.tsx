import type { Metadata } from "next";
import Link from "next/link";

import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "@/components/seo/llm-meta";
import { siteConfig } from "~/@/config/site";
import { SqueezeRadarExplorer } from "@/components/squeeze-radar/squeeze-radar-explorer";
import { bailOnEmptyRender } from "~/app/actions/config";
import { fetchSqueezeRadarFeed } from "~/server/radars";
import { eyebrow, lede, pageTitle } from "@/lib/typography";

const URL = "https://shorted.com.au/squeeze-radar";
const TITLE = "ASX Short Squeeze & Days-to-Cover Radar";
const DESCRIPTION =
  "Live ASX short squeeze screen combining ASIC T+4 short interest, 20-day Days-to-Cover, Appendix 3Y insider buying, T+1 gross short flow, and Appendix 4C/5B cash runway.";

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

export default async function SqueezeRadarPage() {
  const feed = await fetchSqueezeRadarFeed({ minShortPct: 2, limit: 200 });
  if (!feed.ok) {
    await bailOnEmptyRender();
  }

  return (
    <>
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Squeeze Radar", url: URL },
        ]}
      />
      <LLMMeta
        title={TITLE}
        description={DESCRIPTION}
        url={URL}
        keywords={[
          "ASX short squeeze",
          "days to cover ASX",
          "short squeeze radar Australia",
          "ASIC short interest",
          "insider buying shorted stocks",
        ]}
        dataSource="ASIC (Aggregate Short Positions), ASX (Volume, T+1 Gross Shorts, Appendix 3Y & 4C/5B)"
        dataFrequency="daily"
      />
      <DashboardLayout>
        <div className="mx-auto max-w-5xl space-y-8 px-4 py-8">
          <header className="space-y-3">
            <p className={eyebrow}>Short Squeeze &amp; Liquidity Stress</p>
            <h1 className={pageTitle}>ASX Days-to-Cover &amp; Squeeze Radar</h1>
            <p className={lede}>
              Heavily shorted ASX stocks ranked by Days-to-Cover (ASIC reported
              short shares divided by 20-trading-day average volume), alongside
              trailing 90-day Appendix 3Y director buying and quarterly cash runway.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
              <Link href="/short-flow" prefetch={false} className="text-primary hover:underline">
                T+1 Gross Short Flow →
              </Link>
              <Link href="/capital-raisings" prefetch={false} className="text-primary hover:underline">
                Capital Raisings &amp; Dilution Radar →
              </Link>
              <Link href="/cash-runway" prefetch={false} className="text-primary hover:underline">
                Appendix 4C/5B Cash Runway →
              </Link>
            </div>
          </header>

          <SqueezeRadarExplorer
            items={feed.items}
            methodology={feed.methodology}
            failed={!feed.ok}
          />
        </div>
      </DashboardLayout>
    </>
  );
}
