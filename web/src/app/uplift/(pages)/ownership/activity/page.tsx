import { bailOnEmptyRender } from "~/app/actions/config";
import { loadInspector, loadOwnershipActivity } from "~/app/actions/ownershipDesk";
import { formatFlowPp } from "~/@/components/ownership/desk/lens-legend";
import { MovementHeatmap } from "~/@/components/ownership/desk/movement-heatmap";
import { trimActivityForClient } from "~/@/components/ownership/desk/trim-desk-payload";
import { Inspector } from "~/@/components/ownership/workspace/inspector";
import { MethodDisclosure } from "~/@/components/ownership/workspace/method-disclosure";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Bench } from "~/@/components/uplift/people/bench";
import { ShellMark } from "~/@/components/uplift/people/shell-mark";
import { ButtonLink } from "~/@/components/uplift/primitives";
import { inclusiveDays, largestMoveLines } from "~/@/lib/ownership/largest-moves";
import { safeExternalHref } from "~/@/lib/safe-external-href";

/** `/ownership/activity` in the uplift. The current one is app/ownership/activity/page.tsx. */
export { metadata } from "~/app/ownership/activity/page";

// As app/ownership/activity/page.tsx.
export const revalidate = 21600;

export default async function OwnershipActivityPage() {
  const activity = await loadOwnershipActivity({});
  // A failed read is an outage, never an empty grid: the page is not kept with it.
  if (!activity.ok) await bailOnEmptyRender();
  // Before a cell is chosen the rail lists the window's largest moves, as the server ranks them.
  const largestMoves = activity.ok
    ? {
        windowDays: inclusiveDays(activity.fromWeek, activity.asOf),
        from: activity.fromWeek,
        to: activity.asOf,
        lines: largestMoveLines(activity.largestMoves, formatFlowPp, safeExternalHref),
      }
    : null;
  return (
    <main id="content" className="sh-page sh-page--flat">
      <PageHead
        kicker="Ownership"
        title="Where ownership activity is changing"
        lead="Explore notices across sectors and time"
        actions={
          <ButtonLink href="/ownership/notices" iconRight="arrow-right">
            View the notices feed
          </ButtonLink>
        }
      />
      <ShellMark when={!activity.ok} />
      <Bench
        inspector={
          <Inspector
            resolve={loadInspector}
            emptyText="Select a cell to inspect the notices behind it."
            largestMoves={largestMoves}
          />
        }
      >
        <MovementHeatmap
          initial={trimActivityForClient(activity)}
          loadActivity={loadOwnershipActivity}
          basePath="/ownership/activity"
          variant="full"
        />
      </Bench>
      <div className="sh-kept">
        <MethodDisclosure />
      </div>
    </main>
  );
}
