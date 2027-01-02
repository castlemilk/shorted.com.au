import { bailOnEmptyRender } from "~/app/actions/config";
import { loadInspector, loadOwnershipMap, loadStockPanel } from "~/app/actions/ownershipDesk";
import { FUND_METHOD, NOTICE_METHOD_AFTER, NOTICE_METHOD_BEFORE } from "~/app/ownership/map/map-copy";
import { OwnershipMap } from "~/@/components/ownership/desk/ownership-map";
import { trimMapForClient } from "~/@/components/ownership/desk/trim-desk-payload";
import { Inspector } from "~/@/components/ownership/workspace/inspector";
import { MethodDisclosure } from "~/@/components/ownership/workspace/method-disclosure";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Bench } from "~/@/components/uplift/people/bench";
import { MapLead } from "~/@/components/uplift/people/map-lead";
import { ShellMark } from "~/@/components/uplift/people/shell-mark";
import { TextLink } from "~/@/components/uplift/primitives";

/** `/ownership/map` in the uplift. The current one is app/ownership/map/page.tsx. */
export { metadata } from "~/app/ownership/map/page";

// As app/ownership/map/page.tsx.
export const revalidate = 21600;

export default async function OwnershipMapPage() {
  const map = await loadOwnershipMap({});
  // A failed read is an outage, never an empty market: the page is not kept with it.
  if (!map.ok) await bailOnEmptyRender();
  return (
    <main id="content" className="sh-page sh-page--flat">
      <PageHead kicker="Ownership" title="Map the market" lead={<MapLead />} />
      <ShellMark when={!map.ok} />
      <Bench inspector={<Inspector resolve={loadInspector} emptyText="Select a company to inspect its holding." />}>
        <OwnershipMap
          initial={trimMapForClient(map)}
          loadMap={loadOwnershipMap}
          loadPanel={loadStockPanel}
          basePath="/ownership/map"
          variant="full"
        />
      </Bench>
      <div className="sh-kept">
        <MethodDisclosure
          extra={[
            <p key="fund">{FUND_METHOD}</p>,
            <p key="notice">
              {NOTICE_METHOD_BEFORE}
              <TextLink href="/ownership/activity">sector heatmap on Activity</TextLink>
              {NOTICE_METHOD_AFTER}
            </p>,
          ]}
        />
      </div>
    </main>
  );
}
