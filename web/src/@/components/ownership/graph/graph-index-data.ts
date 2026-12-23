import { graphHref } from "~/@/lib/ownership/graph-links";
import {
  graphRecords,
  graphSearchItems,
} from "~/server/traders/ownership-graph";
import { listInstitutions } from "~/app/actions/getOwnership";

/** What the ownership graph's first page lists, for both looks of the page. A server module. */

export const STARTING_POINTS = [
  ["KGN", "david-shafer", "shafer-corporation"],
  ["WCN", "gina-rinehart", "hancock-prospecting"],
  ["FMG", "andrew-and-nicola-forrest", "tattarang"],
] as const;

export async function graphIndex() {
  const directory = await listInstitutions("", "", 200, 0);
  const search = new Map(graphSearchItems.map((i) => [i.href, i]));
  for (const institution of directory?.institutions ?? []) {
    const href = graphHref("institution", institution.slug);
    search.set(href, { name: institution.name, detail: "Institution", href });
  }
  const issuers = [...new Set(graphRecords.map((r) => r.company.id))].sort();
  return {
    searchItems: [...search.values()],
    issuers,
    peopleCount: new Set(graphRecords.map((r) => r.person.id)).size,
  };
}
