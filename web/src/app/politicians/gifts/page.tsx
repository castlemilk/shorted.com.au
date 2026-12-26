import type { Metadata } from "next";
import Link from "next/link";

import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { LLMMeta } from "@/components/seo/llm-meta";
import { JsonLd } from "~/@/components/seo/json-ld";
import { CaveatNote, SourceLine } from "@/components/politicians/compliance";
import { AboutThisData } from "@/components/politicians/explorer/about-this-data";
import { PoliticiansSectionNav } from "@/components/politicians/explorer/section-nav";
import { GiftsRegistryExplorer } from "@/components/politicians/gifts-registry-explorer";
import { loadPoliticianGifts } from "~/app/actions/politicianGifts";
import { listPoliticians } from "~/app/actions/getPoliticians";
import { bailOnEmptyRender } from "~/app/actions/config";
import { partyLabel } from "@/lib/politics/party-palette";
import {
  DESCRIPTION,
  GIFTS_JSON_LD,
  GIFTS_URL as URL,
  REGISTER_LICENCE,
  REGISTER_SOURCE_URL,
  REPORT_ERROR_HREF,
  TITLE,
  parseIsoDate,
} from "@/lib/politics/gifts-page";
import { pageTitle, eyebrow, lede } from "@/lib/typography";

export const revalidate = 21600;

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  keywords: [
    "parliamentary gift registry australia",
    "MP gifts register",
    "politician sponsored travel australia",
    "register of members interests gifts",
    "qantas chairmans lounge MPs",
    "australian parliament hospitality register",
  ],
  alternates: { canonical: URL },
  openGraph: {
    type: "website",
    url: URL,
    title: TITLE,
    description: DESCRIPTION,
    siteName: "Shorted",
    locale: "en_AU",
  },
  twitter: { card: "summary_large_image", creator: "@shorted___" },
};

export default async function PoliticianGiftsPage() {
  const [initialData, roll] = await Promise.all([
    loadPoliticianGifts({ currentOnly: true, limit: 50, offset: 0 }),
    listPoliticians("", "", "", "", 500, 0),
  ]);

  if (!initialData.ok && initialData.entries.length === 0) {
    await bailOnEmptyRender();
  }

  const partyOptions = [
    ...new Set(
      (roll?.politicians ?? []).map((p) => p.partyAb).filter(Boolean),
    ),
  ].sort((a, b) => partyLabel(a).localeCompare(partyLabel(b)));

  const asAt = parseIsoDate(initialData.summary.asAt);

  return (
    <>
      <JsonLd data={GIFTS_JSON_LD} />
      <LLMMeta
        title={TITLE}
        description={DESCRIPTION}
        url={URL}
        dataSource="Registers of Members' and Senators' Interests, Parliament of Australia (Items 11 & 12)"
        dataFrequency="continuous during sitting periods"
        keywords={[
          "parliamentary gift registry",
          "sponsored travel",
          "register of interests",
        ]}
      />
      <DashboardLayout fullWidth>
        <div
          className="mx-auto w-full max-w-[100rem] space-y-8"
          data-public-document={initialData.ok || initialData.entries.length > 0 ? "politicians-gifts-v1" : undefined}
        >
          <header className="space-y-4">
            <div className="space-y-2">
              <p className={eyebrow}>
                <Link href="/politicians" className="hover:underline">
                  Parliament&rsquo;s Portfolio
                </Link>
              </p>
              <h1 className={pageTitle}>
                Gifts &amp; sponsored travel registry
              </h1>
              <p className={lede}>
                Gifts (Item 11) and sponsored travel or hospitality (Item 12)
                declared in the Registers of Members&rsquo; and Senators&rsquo;
                Interests, in each member&rsquo;s own words. The registers
                record <strong>what</strong> was declared and for whom — they do
                not record monetary value.
              </p>
            </div>
            <PoliticiansSectionNav active="gifts" />
          </header>

          <GiftsRegistryExplorer
            initialData={initialData}
            loadPage={loadPoliticianGifts}
            partyOptions={partyOptions}
          />

          <footer className="space-y-6 border-t pt-6">
            <p className="max-w-prose text-[11px] leading-relaxed text-muted-foreground">
              Method: entries are drawn verbatim from Items 11 (Gifts) and 12
              (Sponsored travel or hospitality) of published parliamentary
              registers. Topic chips apply descriptive keyword matching over
              declared text so readers can browse common categories; every row
              links directly to its source APH PDF. Counts reflect register
              extraction coverage as much as lodgement frequency.
            </p>
            <SourceLine
              surface="gifts and sponsored travel registry"
              asAt={asAt}
            />
            <AboutThisData
              sourceHref={REGISTER_SOURCE_URL}
              licence={REGISTER_LICENCE}
              asAt={initialData.summary.asAt}
              updateCadence="Re-extracted as new register statements and alterations are published."
              methodologyHref="#method-and-caveats"
              reportErrorHref={REPORT_ERROR_HREF}
            />
            <div id="method-and-caveats" className="scroll-mt-24">
              <CaveatNote />
            </div>
          </footer>
        </div>
      </DashboardLayout>
    </>
  );
}
