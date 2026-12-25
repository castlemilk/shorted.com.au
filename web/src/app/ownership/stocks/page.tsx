import type { Metadata } from "next";

import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { LLMMeta } from "@/components/seo/llm-meta";
import { BreadcrumbStructuredData, Breadcrumbs } from "~/@/components/seo/breadcrumbs";
import { JsonLd } from "~/@/components/seo/json-ld";
import { OwnershipMethodology } from "~/@/components/ownership/ownership-parts";
import { OwnershipPlate } from "~/@/components/ownership/ownership-plate";
import { OwnershipReportError, OwnershipSourceLines } from "~/@/components/ownership/ownership-provenance";
import { RegistersExplorer } from "~/@/components/ownership/registers-explorer";
import { lede, pageTitle, sectionTitle } from "@/lib/typography";
import { loadStockRegisters } from "~/app/actions/ownershipExplorer";
import { LEDE, LLM_SOURCE, REPORT_SUBJECT, TITLE, URL, registersPage } from "./registers-data";

const BASE_PATH = "/ownership/stocks";
const CRUMBS = [
  { label: "Ownership", href: "/ownership" },
  { label: "Registers", href: "/ownership/stocks" },
];
// scroll-mt-20 clears the sticky site header, so an anchor lands on its heading.
const SECTION_HEADING = `${sectionTitle} scroll-mt-20`;

export const revalidate = 21600;

export const metadata: Metadata = {
  title: TITLE,
  description: LEDE,
  alternates: { canonical: URL },
  // This route has no card of its own, so it names the hub's. An openGraph object
  // without `images` would replace the parent's, and the twitter card has no image.
  openGraph: {
    type: "website",
    url: URL,
    title: TITLE,
    description: LEDE,
    siteName: "Shorted",
    locale: "en_AU",
    images: [{ url: "/ownership/opengraph-image", alt: "Who owns the ASX, on Shorted" }],
  },
  twitter: { card: "summary_large_image", site: "@shorted___", creator: "@shorted___" },
};

/**
 * The registers table on its default view: every stock with a current substantial
 * holder, by what its notices disclose, largest first, on the first page.
 *
 * A SERVER PAGE THAT READS NO SEARCH PARAMS, for the reason the notices page gives:
 * the island under it reads the link, and the default view is what this HTML holds.
 */
export default async function RegistersPage() {
  const { registers, asOf, plate, sourceLines, jsonLd, shell } = await registersPage();

  return (
    <>
      <JsonLd data={jsonLd} />
      <LLMMeta
        title={TITLE}
        description={LEDE}
        url={URL}
        dataSource={LLM_SOURCE}
        dataFrequency="daily"
        keywords={["substantial holders", "substantial holder registers", "ASX ownership"]}
        lastUpdated={asOf || undefined}
      />
      <DashboardLayout fullWidth>
        <BreadcrumbStructuredData items={CRUMBS} />
        <div className="mx-auto w-full max-w-[100rem] space-y-10" data-public-document={!shell ? "ownership-stocks-v1" : undefined}>
          <Breadcrumbs items={CRUMBS} prefetch={false} />
          <header className="space-y-1.5">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <h1 className={pageTitle}>Registers by stock</h1>
            </div>
            <p className={lede}>{LEDE}</p>
          </header>
          <OwnershipPlate items={plate} />
          {shell ? <span hidden data-isr-shell="empty" /> : null}
          <RegistersExplorer initial={registers} loadPage={loadStockRegisters} basePath={BASE_PATH} />
          <section className="space-y-3" aria-labelledby="method">
            <h2 id="method" className={SECTION_HEADING}>
              Sources and method
            </h2>
            <OwnershipSourceLines lines={sourceLines} />
            <OwnershipMethodology className="max-w-[80ch]" />
            <p className="text-xs text-muted-foreground">
              <OwnershipReportError subject={REPORT_SUBJECT} />
            </p>
          </section>
        </div>
      </DashboardLayout>
    </>
  );
}
