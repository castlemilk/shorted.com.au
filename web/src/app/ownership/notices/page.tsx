import type { Metadata } from "next";

import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { LLMMeta } from "@/components/seo/llm-meta";
import { BreadcrumbStructuredData, Breadcrumbs } from "~/@/components/seo/breadcrumbs";
import { JsonLd } from "~/@/components/seo/json-ld";
import { ExternalLinkSymbol } from "~/@/components/ownership/external-link-glyph";
import { NoticeFeedExplorer } from "~/@/components/ownership/notice-feed-explorer";
import { OwnershipMethodology } from "~/@/components/ownership/ownership-parts";
import { OwnershipPlate } from "~/@/components/ownership/ownership-plate";
import { OwnershipReportError, OwnershipSourceLines } from "~/@/components/ownership/ownership-provenance";
import { lede, pageTitle, sectionTitle } from "@/lib/typography";
import { loadNoticeFeed } from "~/app/actions/ownershipExplorer";
import { LEDE, NOTICE_SOURCE, REPORT_SUBJECT, TITLE, URL, noticesPage } from "./notices-data";

const BASE_PATH = "/ownership/notices";
const CRUMBS = [
  { label: "Ownership", href: "/ownership" },
  { label: "Notices", href: "/ownership/notices" },
];
// scroll-mt-20 clears the sticky site header, so an anchor lands on its heading.
const SECTION_HEADING = `${sectionTitle} scroll-mt-20`;

export const revalidate = 21600;

export const metadata: Metadata = {
  title: TITLE,
  description: LEDE,
  alternates: { canonical: URL },
  // No `images` on either: this route ships its own opengraph-image.tsx, and an
  // explicit `images` here would shadow it. `twitter` replaces the root layout's
  // object wholesale, so it repeats site and creator.
  openGraph: { type: "website", url: URL, title: TITLE, description: LEDE, siteName: "Shorted", locale: "en_AU" },
  twitter: { card: "summary_large_image", site: "@shorted___", creator: "@shorted___" },
};

/**
 * The notice feed's default view: the last 30 days, newest release first, with
 * the window's weekly counts on the first page.
 *
 * A SERVER PAGE THAT READS NO SEARCH PARAMS. This is a static ISR route, and a
 * read of the query string here turns it dynamic and throws the cache away. The
 * island under it reads the link itself and asks the server action for any other
 * view, so a reader without JavaScript still gets this first page.
 */
export default async function NoticesPage() {
  const { feed, holders, asOf, plate, sourceLines, jsonLd, failed } = await noticesPage();

  return (
    <>
      <JsonLd data={jsonLd} />
      <LLMMeta
        title={TITLE}
        description={LEDE}
        url={URL}
        dataSource={NOTICE_SOURCE}
        dataFrequency="daily"
        keywords={["substantial holding notices", "substantial holders", "ASX ownership"]}
        lastUpdated={asOf || undefined}
      />
      <DashboardLayout fullWidth>
        <BreadcrumbStructuredData items={CRUMBS} />
        <div
          className="mx-auto w-full max-w-[100rem] space-y-10"
          data-public-document={!failed && feed.rows.length > 0 ? "ownership-notices-v1" : undefined}
        >
          {/* The feed's ASX links point at it. */}
          <ExternalLinkSymbol />
          <Breadcrumbs items={CRUMBS} prefetch={false} />
          <header className="space-y-1.5">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <h1 className={pageTitle}>Substantial holding notices</h1>
            </div>
            <p className={lede}>{LEDE}</p>
          </header>
          <OwnershipPlate items={plate} />
          {failed ? <span hidden data-isr-shell="empty" /> : null}
          <NoticeFeedExplorer initial={feed} loadPage={loadNoticeFeed} holders={holders} basePath={BASE_PATH} />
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
