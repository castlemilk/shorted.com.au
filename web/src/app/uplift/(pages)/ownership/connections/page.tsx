import { bailOnEmptyRender } from "~/app/actions/config";
import { loadInspector, loadOwnershipFlows } from "~/app/actions/ownershipDesk";
import { OwnershipFlows } from "~/@/components/ownership/desk/ownership-flows";
import { trimFlowsForClient } from "~/@/components/ownership/desk/trim-desk-payload";
import { Inspector } from "~/@/components/ownership/workspace/inspector";
import { MethodDisclosure } from "~/@/components/ownership/workspace/method-disclosure";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Bench } from "~/@/components/uplift/people/bench";
import { OwnershipFlowPanel } from "~/@/components/uplift/people/ownership-flow-panel";
import { ShellMark } from "~/@/components/uplift/people/shell-mark";
import { ButtonLink, Section, TextLink } from "~/@/components/uplift/primitives";
import { GRAPH_PATH } from "~/@/lib/ownership/graph-links";

/** `/ownership/connections` in the uplift. The current one is app/ownership/connections/page.tsx. */
export { metadata } from "~/app/ownership/connections/page";

// As app/ownership/connections/page.tsx.
export const revalidate = 21600;

export default async function OwnershipConnectionsPage() {
  const flows = await loadOwnershipFlows({});
  // A failed read is an outage, never an empty chart: the page is not kept with it.
  if (!flows.ok) await bailOnEmptyRender();
  const drawn = flows.ok && (flows.positions.length > 0 || flows.changes.length > 0);
  return (
    <main
      id="content"
      className="sh-page sh-page--flat"
      data-public-document={drawn ? "ownership-connections-v1" : undefined}
    >
      <PageHead
        kicker="Ownership"
        title="Follow the ownership connections"
        lead="Disclosed interests by holder type and sector"
        actions={
          <ButtonLink href={GRAPH_PATH} iconRight="arrow-right">
            Company and investor graph
          </ButtonLink>
        }
      />
      <ShellMark when={!flows.ok} />
      <OwnershipFlowPanel />
      <Section
        id="every-holder"
        title="Every holder, by type and industry"
        sub="All the current notices, or what changed in them over a window."
      >
        <Bench inspector={<Inspector resolve={loadInspector} emptyText="Select a connection to inspect its holders." />}>
          <OwnershipFlows
            initial={trimFlowsForClient(flows)}
            loadFlows={loadOwnershipFlows}
            basePath="/ownership/connections"
            variant="full"
          />
        </Bench>
      </Section>
      <p>
        <TextLink href="/ownership/notices">All substantial notices</TextLink>
      </p>
      <div className="sh-kept">
        <MethodDisclosure />
      </div>
    </main>
  );
}
