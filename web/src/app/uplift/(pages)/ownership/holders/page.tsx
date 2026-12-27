import { bailOnEmptyRender } from "~/app/actions/config";
import { loadHolderConnections, loadHolders, resolveHolderInspector } from "~/app/actions/ownershipHolders";
import { HolderBrowser } from "~/@/components/ownership/holders/holder-browser";
import { HolderConnectionsMap } from "~/@/components/ownership/holders/holder-connections-map";
import {
  holderInspectorContent,
  type HolderConnectionsPage,
} from "~/@/components/ownership/holders/holder-tree";
import { HolderInspector } from "~/@/components/ownership/workspace/inspectors/holder-inspector";
import { MethodDisclosure } from "~/@/components/ownership/workspace/method-disclosure";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Bench } from "~/@/components/uplift/people/bench";
import { ShellMark } from "~/@/components/uplift/people/shell-mark";

/** `/ownership/holders` in the uplift. The current one is app/ownership/holders/page.tsx. */
export { metadata } from "~/app/ownership/holders/page";

// As app/ownership/holders/page.tsx.
export const revalidate = 21600;

/** The page's shape when the directory names no holder to read. */
const UNREAD: HolderConnectionsPage = {
  ok: false,
  error: "",
  holder: null,
  positions: [],
  funds: [],
  capsOk: false,
};

export default async function HoldersPage() {
  const directory = await loadHolders();
  const defaultKey = directory.holders[0]?.key ?? "";
  const initial = defaultKey === "" ? UNREAD : await loadHolderConnections(defaultKey);
  // As the current page: a directory, a holder or market caps that did not load make a page not to keep.
  const shell = !directory.ok || directory.holders.length === 0 || !initial.ok || !initial.capsOk;
  if (shell) await bailOnEmptyRender();
  const inspector =
    initial.ok && initial.holder !== null
      ? holderInspectorContent(
          initial.holder,
          initial.positions,
          null,
          initial.funds,
          initial.weekNotices ?? null,
        )
      : null;

  return (
    <main id="content" className="sh-page sh-page--flat">
      <PageHead
        kicker="Ownership"
        title="Who holds the market?"
        lead="Explore institutions, organisations and people through their disclosed interests."
      />
      <ShellMark when={shell} />
      {directory.holders.length === 0 ? (
        <p className="sh-dnote" role="status">
          The holders could not be read just now. Nothing here is missing from the register: this is our end.
        </p>
      ) : (
        <Bench
          inspector={
            <HolderInspector initial={inspector} defaultKey={defaultKey} resolve={resolveHolderInspector} />
          }
        >
          <HolderBrowser holders={directory.holders} defaultKey={defaultKey}>
            <HolderConnectionsMap
              defaultKey={defaultKey}
              initial={initial}
              loadConnections={loadHolderConnections}
            />
          </HolderBrowser>
        </Bench>
      )}
      <div className="sh-kept">
        <MethodDisclosure />
      </div>
    </main>
  );
}
