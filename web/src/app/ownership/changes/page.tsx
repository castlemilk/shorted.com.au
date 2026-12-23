import type { Metadata } from "next";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { Breadcrumbs } from "~/@/components/seo/breadcrumbs";
import { NoticeFeedExplorer } from "~/@/components/ownership/notice-feed-explorer";
import { ChangesInspector } from "~/@/components/ownership/funds/changes-inspector";
import { FundChangesTable } from "~/@/components/ownership/funds/fund-changes-table";
import { UrlTabs } from "~/@/components/ownership/funds/url-tabs";
import { CHANGES_TAB_LABELS } from "~/@/components/ownership/funds/fund-model";
import { WorkspacePage } from "~/@/components/workspace/workspace-page";
import { MethodDisclosure } from "~/@/components/ownership/workspace/method-disclosure";
import { lede, pageTitle } from "@/lib/typography";
import { loadNoticeFeed } from "~/app/actions/ownershipExplorer";
import { compareFundSnapshots, loadFundPortfolio, resolveChangeSelection } from "~/app/actions/ownershipFunds";
import { NOTICE_FEED_PARAMS, changesPage } from "./changes-data";

// Static ISR: the Changes page reads no search parameter. Its tab, its fund and its
// two dates are read by the islands from the URL in the browser (spec 14.3).
export const revalidate = 21600;

const URL = "https://shorted.com.au/ownership/changes";
const TITLE = "What changed in ASX ownership";
const DESCRIPTION =
  "Compare two reported snapshots of an index fund's ASX holdings, and read the substantial holding notices released as they change.";
const BASE_PATH = "/ownership/changes";
export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: URL },
  openGraph: { type: "website", url: URL, title: TITLE, description: DESCRIPTION, siteName: "Shorted", locale: "en_AU" },
  twitter: { card: "summary_large_image", site: "@shorted___", creator: "@shorted___" },
};

const CRUMBS = [
  { label: "Ownership", href: "/ownership" },
  { label: "Changes", href: BASE_PATH },
];

export default async function ChangesPage() {
  const { options, defaults, defaultDates, comparison, feed, holders, failed } = await changesPage();

  return (
    <DashboardLayout fullWidth>
      <WorkspacePage inspector={<ChangesInspector resolve={resolveChangeSelection} defaults={defaults} />}>
        <div
          className="space-y-6"
          data-public-document={!failed ? "ownership-changes-v1" : undefined}
        >
          <Breadcrumbs items={CRUMBS} />
          <header>
            <h1 className={pageTitle}>What changed?</h1>
            <p className={lede}>Compare reported snapshots or inspect new disclosures.</p>
          </header>
          {failed ? <span hidden data-isr-shell="empty" /> : null}
          <UrlTabs
            label="Changes"
            defaultTab="funds"
            inferFrom={{ tab: "notices", when: NOTICE_FEED_PARAMS }}
            tabs={[
              {
                id: "funds",
                label: CHANGES_TAB_LABELS.funds,
                panel: (
                  <FundChangesTable
                    funds={options}
                    defaults={defaults}
                    defaultDates={defaultDates}
                    initial={comparison}
                    loadPortfolio={loadFundPortfolio}
                    compare={compareFundSnapshots}
                  />
                ),
              },
              {
                id: "notices",
                label: CHANGES_TAB_LABELS.notices,
                panel: <NoticeFeedExplorer initial={feed} loadPage={loadNoticeFeed} holders={holders} basePath={BASE_PATH} />,
              },
            ]}
          />
          <MethodDisclosure />
        </div>
      </WorkspacePage>
    </DashboardLayout>
  );
}
