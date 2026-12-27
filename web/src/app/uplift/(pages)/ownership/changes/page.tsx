import { loadNoticeFeed } from "~/app/actions/ownershipExplorer";
import {
  compareFundSnapshots,
  loadFundPortfolio,
  resolveChangeSelection,
} from "~/app/actions/ownershipFunds";
import { NOTICE_FEED_PARAMS, changesPage } from "~/app/ownership/changes/changes-data";
import { ChangesInspector } from "~/@/components/ownership/funds/changes-inspector";
import { FundChangesTable } from "~/@/components/ownership/funds/fund-changes-table";
import { CHANGES_TAB_LABELS } from "~/@/components/ownership/funds/fund-model";
import { UrlTabs } from "~/@/components/ownership/funds/url-tabs";
import { NoticeFeedExplorer } from "~/@/components/ownership/notice-feed-explorer";
import { MethodDisclosure } from "~/@/components/ownership/workspace/method-disclosure";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Bench } from "~/@/components/uplift/people/bench";
import { ShellMark } from "~/@/components/uplift/people/shell-mark";

/** `/ownership/changes` in the uplift. The current one is app/ownership/changes/page.tsx. */
export { metadata } from "~/app/ownership/changes/page";

// As app/ownership/changes/page.tsx.
export const revalidate = 21600;

const PATH = "/ownership/changes";

export default async function ChangesPage() {
  const { options, defaults, defaultDates, comparison, feed, holders, failed } = await changesPage();
  return (
    <main
      id="content"
      className="sh-page sh-page--flat"
      data-public-document={failed ? undefined : "ownership-changes-v1"}
    >
      <PageHead
        crumbs={[{ label: "Ownership", href: "/ownership" }, { label: "Changes" }]}
        kicker="Ownership"
        title="What changed?"
        lead="Compare reported snapshots or inspect new disclosures."
      />
      <ShellMark when={failed} />
      <Bench inspector={<ChangesInspector resolve={resolveChangeSelection} defaults={defaults} />}>
        <UrlTabs
          label="Changes"
          defaultTab="funds"
          inferFrom={{ tab: "notices", when: NOTICE_FEED_PARAMS }}
          tabs={[
            {
              id: "funds",
              label: CHANGES_TAB_LABELS.funds,
              panel:
                options.length === 0 ? (
                  <p className="sh-dnote" role="status">
                    The funds could not be read just now. Nothing here is missing from the register: this is
                    our end.
                  </p>
                ) : (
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
              panel: (
                <NoticeFeedExplorer
                  initial={feed}
                  loadPage={loadNoticeFeed}
                  holders={holders}
                  basePath={PATH}
                />
              ),
            },
          ]}
        />
      </Bench>
      <div className="sh-kept">
        <MethodDisclosure />
      </div>
    </main>
  );
}
