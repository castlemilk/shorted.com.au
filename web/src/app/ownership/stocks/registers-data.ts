import type { PlateItem } from "~/@/components/ownership/ownership-plate";
import type { SourceLine } from "~/@/components/ownership/ownership-provenance";
import { asAtRange } from "~/@/lib/ownership/kinds";
import { bailOnEmptyRender } from "~/app/actions/config";
import { getOwnershipOverview } from "~/app/actions/getOwnership";
import { loadStockRegisters } from "~/app/actions/ownershipExplorer";
import type { OwnershipSource } from "~/gen/shorts/v1alpha1/ownership_pb";

/** What /ownership/stocks reads and states, for both looks of the page. A server module. */

export const URL = "https://shorted.com.au/ownership/stocks";
export const TITLE = "ASX substantial holder registers by stock";
// registers.lede: the page's lede and its description. The index fund and super
// option figures are dated where the page states them: the plate and the sources.
export const LEDE =
  "Every stock with a current substantial holder, ranked by what its notices disclose: each interest counted once, not a share of the company, with the index fund and super option figures beside it.";
export const LLM_SOURCE =
  "ASX substantial holding notices; index fund holdings files; super fund portfolio holdings disclosures; ASIC short position report";
export const REPORT_SUBJECT = "Ownership data: registers";

/**
 * A source's date range, as the hub states it, or "" when the overview does not date
 * the source: it leaves the source out. A figure is never printed as "as at n/a".
 */
function rangeOf(source: OwnershipSource | undefined): string {
  if (!source || (source.asAtFrom === "" && source.asAt === "")) return "";
  return asAtRange(source.asAtFrom, source.asAt);
}

export async function registersPage() {
  // The overview is read beside the list. Its source ranges date the index fund and
  // super option figures the table prints, as the hub dates the same files.
  const [registers, overview] = await Promise.all([loadStockRegisters({}), getOwnershipOverview()]);
  // A read that did not answer is a shell: the page bails, the build marks it for
  // the post-deploy re-prime, and the island asks the server again on mount when the
  // list itself failed. The dates are part of the page, so a missing overview bails
  // too, and the page is kept for a minute rather than an hour without them.
  const shell = !registers.ok || overview === undefined;
  if (shell) await bailOnEmptyRender();

  const asOf = registers.asOf;
  const sources = overview?.sources ?? [];
  const indexSource = sources.find((s) => s.source === "etf");
  const superSource = sources.find((s) => s.source === "super_phd");
  const indexRange = rangeOf(indexSource);
  const superRange = rangeOf(superSource);
  // Each figure carries its own range. A range the overview does not hold drops its
  // plate item (an empty item is never drawn) and its source line.
  const plate: PlateItem[] = [
    { text: asOf ? `Notices read to ${asOf}` : "", dateTime: asOf || undefined },
    { text: indexRange ? `index fund files ${indexRange}` : "" },
    { text: superRange ? `super option files ${superRange}` : "" },
    { text: "ASIC shorts T+4" },
  ];
  const sourceLines: SourceLine[] = [
    {
      text: `ASX substantial holding notices (Corporations Act s671B, Forms 603, 604 and 605), read from the notice PDF${asOf ? `; read to ${asOf}` : ""}.`,
      asAt: asOf,
    },
    ...(indexSource && indexRange
      ? [
          {
            text: `Index fund holdings files (iShares, Vanguard, SPDR, Betashares): ${indexSource.funds.toLocaleString("en-AU")} files, ${indexRange}.`,
          },
        ]
      : []),
    ...(superSource && superRange
      ? [
          {
            text: `Super fund portfolio holdings disclosures (one investment option per fund): ${superSource.funds.toLocaleString("en-AU")} options, ${superRange}.`,
          },
        ]
      : []),
    {
      text: "ASIC short position report, published T+4; each stock's figure is as of its latest report.",
    },
  ];

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: TITLE,
    description: LEDE,
    url: URL,
    creator: { "@type": "Organization", name: "Shorted", url: "https://shorted.com.au" },
    isBasedOn: [
      "ASX substantial holding notices (Corporations Act s671B, Forms 603, 604 and 605)",
      "Index fund holdings files (iShares, Vanguard, SPDR, Betashares)",
      "Super fund portfolio holdings disclosures (one investment option each)",
      "ASIC short position report",
    ],
    ...(asOf ? { dateModified: asOf } : {}),
  };

  return { registers, asOf, plate, sourceLines, jsonLd, shell };
}
