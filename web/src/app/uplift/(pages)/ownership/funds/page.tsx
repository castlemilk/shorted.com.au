import { bailOnEmptyRender } from "~/app/actions/config";
import { loadFunds, resolveFundSelection } from "~/app/actions/ownershipFunds";
import { FUND_STATUS_COPY, FundExposureMap } from "~/@/components/ownership/funds/fund-exposure-map";
import { Inspector } from "~/@/components/ownership/workspace/inspector";
import { MethodDisclosure } from "~/@/components/ownership/workspace/method-disclosure";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Bench } from "~/@/components/uplift/people/bench";
import { ShellMark } from "~/@/components/uplift/people/shell-mark";

/** `/ownership/funds` in the uplift. The current one is app/ownership/funds/page.tsx. */
export { metadata } from "~/app/ownership/funds/page";

// As app/ownership/funds/page.tsx.
export const revalidate = 21600;

export default async function FundsPage() {
  const { ok, funds } = await loadFunds();
  // An outage is not an empty list of funds: the page says so, and is not kept.
  if (!ok) await bailOnEmptyRender();
  return (
    <main id="content" className="sh-page sh-page--flat" data-public-document={ok ? "ownership-funds-v1" : undefined}>
      <PageHead
        crumbs={[{ label: "Ownership", href: "/ownership" }, { label: "Funds" }]}
        kicker="Ownership"
        title="Explore fund portfolios"
        lead="Compare the shape of reported portfolios, then open a fund."
      />
      <ShellMark when={!ok} />
      <p className="sh-people-note">{FUND_STATUS_COPY}</p>
      <Bench
        inspector={<Inspector resolve={resolveFundSelection} emptyText="Select a fund to inspect its portfolio." />}
      >
        {ok ? (
          <FundExposureMap funds={funds} />
        ) : (
          <p className="sh-people-note" role="status">
            The funds could not be read just now. Nothing here is missing from the register: this is our end.
          </p>
        )}
      </Bench>
      <div className="sh-kept">
        <MethodDisclosure />
      </div>
    </main>
  );
}
