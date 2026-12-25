import type { PlateItem } from "~/@/components/ownership/ownership-plate";
import type { SourceLine } from "~/@/components/ownership/ownership-provenance";
import { bailOnEmptyRender } from "~/app/actions/config";
import { listInstitutions } from "~/app/actions/getOwnership";
import { loadNoticeFeed } from "~/app/actions/ownershipExplorer";

/** What /ownership/notices reads and states, for both looks of the page. A server module. */

export const URL = "https://shorted.com.au/ownership/notices";
export const TITLE = "ASX substantial holding notices, newest first";
// feed.lede (section 7 of the explorer spec): the page's lede and its description.
export const LEDE =
  "Substantial holding notices we could read, newest release first: who became substantial, whose holding changed by a percentage point or more, and who ceased. A fall is reported as a fall, not as a disposal: share counts change too.";
export const NOTICE_SOURCE = "ASX substantial holding notices (Corporations Act s671B, Forms 603, 604 and 605)";
export const REPORT_SUBJECT = "Ownership data: notices feed";

export async function noticesPage() {
  const [feed, directory] = await Promise.all([loadNoticeFeed({}), listInstitutions("", "", 200, 0)]);
  // A read that did not answer is a shell: the page bails, the build marks it for
  // the post-deploy re-prime, and the island asks the server again on mount when the
  // feed itself failed. The holder select is part of the default view's HTML, so a
  // registry that did not answer would bake an empty select in for the hour: it is a
  // shell too. An answered empty window bails for a minute, not an hour, and is not
  // marked: the marker is for a read that failed.
  const failed = !feed.ok || !feed.activityOk || directory === undefined;
  if (failed || feed.rows.length === 0) await bailOnEmptyRender();

  // The registry the island's holder select reads, and only the whole directory: a partial
  // list would print a select that looks complete and is not. Without one the select lists
  // no holder, and a link's holder still goes to the API, which checks it against the whole
  // registry.
  const holders =
    directory !== undefined && directory.total <= directory.institutions.length
      ? directory.institutions.map((inst) => ({ slug: inst.slug, name: inst.name }))
      : [];
  const asOf = feed.asOf;
  const plate: PlateItem[] = [{ text: asOf ? `Notices read to ${asOf}` : "", dateTime: asOf || undefined }];
  const sourceLines: SourceLine[] = [
    {
      text: `${NOTICE_SOURCE}, read from the notice PDF${asOf ? `; read to ${asOf}` : ""}.`,
      asAt: asOf,
    },
  ];

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: TITLE,
    description: LEDE,
    url: URL,
    creator: { "@type": "Organization", name: "Shorted", url: "https://shorted.com.au" },
    isBasedOn: [NOTICE_SOURCE],
    ...(asOf ? { dateModified: asOf } : {}),
  };

  return { feed, holders, asOf, plate, sourceLines, jsonLd, failed };
}
