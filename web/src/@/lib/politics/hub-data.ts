import { bailOnEmptyRender } from "~/app/actions/config";
import {
  getParliamentOverview,
  getPoliticianAnalytics,
  getRegisterExplorer,
  listPoliticianStocks,
  listPoliticians,
  listRegisterChanges,
} from "~/app/actions/getPoliticians";
import { loadPoliticianTable } from "~/app/actions/politicianTable";
// A type: no picture or component comes with it.
import type { PoliticsIconName } from "@/components/politicians/politics-icons.generated";
import { industryLabel } from "@/lib/industry-placeholder";
import { partyLabel } from "@/lib/politics/party-palette";
import { registerItemIcon } from "@/lib/politics/register-item-icons";
import { REGISTER_ITEMS } from "@/lib/politics/register-items";
import { toDate } from "@/lib/politics/timestamp";
import { REPORT_ERROR_EMAIL } from "@/lib/report-error";

/**
 * What the /politicians hub reads and states, worked out once for both looks of the page
 * (app/politicians/page.tsx and app/uplift). A server module.
 */

export const HUB_URL = "https://shorted.com.au/politicians";
export const TITLE = "Parliament's Portfolio — What Federal MPs and Senators Declare";
export const DESCRIPTION =
  "What Australian federal parliamentarians declare in the Registers of Members' and Senators' Interests: ASX-listed companies, real estate by suburb, and how those declarations change over time. The registers record what is held, never quantity or value.";

/**
 * The APH landing page for the House register.
 *
 * The Senate tables its volumes on a different page, so ONE link cannot serve
 * both registers; this is the entry point APH itself publishes, and every
 * individual row on a profile deep-links the exact document it came from
 * (SourceDocLink). We link, never rehost — §3.1's posture publishes extracted
 * facts, not the source artefacts.
 */
export const REGISTER_SOURCE_URL =
  "https://www.aph.gov.au/Senators_and_Members/Members/Register";

/**
 * The licence the API states for this corpus (registerLicence, politicians.go).
 * The fallback is the same claim in the same words the CaveatNote uses, so the
 * band never renders a blank licence line when the rpc is unavailable.
 */
export const REGISTER_LICENCE_FALLBACK =
  "Parliamentary material; © Commonwealth of Australia";

export const REPORT_ERROR_HREF = `mailto:${REPORT_ERROR_EMAIL}?subject=${encodeURIComponent(
  "Register of Interests data — politicians hub",
)}`;

/**
 * Rows in the first page of the register table.
 *
 * Well inside the handler's clamp (default 50, max 200) and deliberately below
 * its default: this page prerenders the first page into the HTML, and 25 rows
 * of portraits and sparklines is the point where the payload stops paying for
 * itself. Everything past it is fetched on demand.
 */
export const HUB_TABLE_PAGE_SIZE = 25;

export function plural(count: number, singular: string, plural_: string): string {
  return count === 1 ? singular : plural_;
}

/** A movement, stated as a signed count. No colour, no arrow, no verdict. */
export function signed(value: number): string {
  return value < 0 ? `−${Math.abs(value)}` : `+${value}`;
}

/**
 * The first value that is actually a count.
 *
 * Not `??`: a ZERO from the first source has to fall through to the second one.
 * The overview and the explorer answer the same question from different views,
 * and either can be cold while the other is healthy.
 */
export function firstPositive(...values: (number | undefined)[]): number {
  for (const value of values) {
    if (typeof value === "number" && value > 0) return value;
  }
  return 0;
}

export function shortDate(date?: Date): string {
  return date
    ? date.toLocaleDateString("en-AU", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "";
}

export async function politiciansHub() {
  const [
    overview,
    explorer,
    mostHeld,
    people,
    senators,
    analytics,
    table,
    changes,
  ] = await Promise.all([
    getParliamentOverview(),
    getRegisterExplorer(),
    // 200 IS THE RPC'S OWN CLAMP CEILING, and the whole ranked head is wanted:
    // the most-declared section renders the full list inside a fixed-height
    // scroller (top ~10 visible, the rest reached by scrolling), so the fetch
    // size is a completeness question, not a layout one. The request has no
    // offset, so this is the deepest the list can go without a proto change.
    listPoliticianStocks(200, true),
    // 500, NOT 400. The identity layer minted 171 senators (495 rows against
    // the 324 this list was sized for), and a roll that silently stops at 400
    // drops 95 named people out of the only server-rendered index of them.
    // 500 is the handler's own clamp ceiling.
    listPoliticians("", "", "", "", 500, 0),
    // ONE ROW, FOR ITS TOTAL. The chamber split is a coverage fact the hub has
    // to state — the Senate volumes are unread — and stating it needs a count
    // that comes from the data rather than a number typed into the copy.
    listPoliticians("senate", "", "", "", 1, 0),
    getPoliticianAnalytics(14, false),
    loadPoliticianTable({ limit: HUB_TABLE_PAGE_SIZE }),
    listRegisterChanges(8, 0),
  ]);

  // The overview rpc predates the explorer rollups and does not depend on
  // migration 000104, so it stays the liveness gate: if the explorer view is
  // missing or cold the hub still renders everything it had before, rather than
  // bailing the whole page.
  const politicianCount = firstPositive(
    overview?.politicianCount,
    explorer?.politicianCount,
  );
  if (politicianCount === 0) await bailOnEmptyRender();

  // THE OVERVIEW'S AS-AT FIRST, and it is not interchangeable with the
  // explorer's. `overview.as_at` is the newest LODGEMENT date in the corpus —
  // the pinned semantics the SourceLine and the "About this data" band both
  // publish ("Register of Members' and Senators' Interests, as at DATE"). The
  // explorer aggregates a materialized view, so its as-at has read as the
  // refresh clock, and preferring it printed the day of the last rebuild as the
  // day parliament last filed something. It stays as the fallback for a cold
  // overview, never as the first choice.
  const asAt = toDate(overview?.asAt ?? explorer?.asAt);
  const asAtIso = asAt ? asAt.toISOString().slice(0, 10) : "";
  const statedLicence = explorer?.sourceLicence?.trim() ?? "";
  const licence =
    statedLicence.length > 0 ? statedLicence : REGISTER_LICENCE_FALLBACK;

  // The explorer aggregates are only rendered when they carry a category total.
  // A zeroed response (kill switch, cold materialised view, un-applied
  // migration) would otherwise publish "0 declared entries" — an absence claim
  // about every member of parliament at once.
  const itemCounts = explorer?.itemCounts ?? [];
  const hasExplorer = itemCounts.some((item) => item.currentCount > 0);

  const maxCount = Math.max(
    1,
    ...(mostHeld?.stocks ?? []).map((s) => s.politicianCount),
  );
  const mostHeldCount = mostHeld?.stocks?.length ?? 0;
  // The corpus total for the most-declared count line. firstPositive, not `??`:
  // either aggregate source can be cold while the list itself is healthy, and a
  // zero total would misprint the window as the whole register. Falls back to
  // the list's own length, which turns the line into the honest "all N" form.
  const declaredCompanyTotal = firstPositive(
    explorer?.distinctCompanyCount,
    overview?.resolvedListedCount,
    mostHeldCount,
  );
  const maxStatePeople = Math.max(
    1,
    ...(analytics?.states ?? []).map((s) => s.people),
  );

  // THE 30-DAY FIGURE IS UNSIGNED, AND THAT IS THE WHOLE POINT. A change is an
  // entry appearing in or leaving the register; the two directions are counted
  // together and neither is the good half of a pair. Writing it as "+34" would
  // state net growth in holdings, which is not something the register records —
  // and it is not what this number is.
  const changes30d = explorer?.changes30d ?? 0;

  const tiles: {
    count: number;
    label: string;
    icon: PoliticsIconName;
    meta?: string;
    href?: string;
  }[] = hasExplorer
    ? [
        {
          count: politicianCount,
          label: "parliamentarians",
          icon: "parliament",
        },
        {
          count: explorer?.currentDeclaredCount ?? 0,
          label: "entries currently declared",
          icon: "other-interests",
          // Only when there is movement to state. A "0 changes" line under the
          // corpus-scale tile reads as a claim that the registers have stopped,
          // when it usually means we are between crawls.
          meta: changes30d > 0 ? `${changes30d} changes · 30 days` : undefined,
          href: "/politicians/changes",
        },
        {
          count: explorer?.distinctCompanyCount ?? 0,
          label: "ASX-listed companies declared",
          icon: "shareholdings",
          href: "#most-declared",
        },
        // LABELLING: item-3 register ENTRIES, never "properties". Roughly a
        // third of item-3 rows merge two or more addresses into one entry, so
        // this is a floor on what was declared.
        {
          count: explorer?.propertyCount ?? 0,
          label: "declared real-estate entries",
          icon: "real-estate",
        },
        {
          count: explorer?.giftsTravelCount ?? 0,
          label: "gifts & sponsored travel entries",
          icon: "gifts",
          href: "/politicians/gifts",
        },
        {
          count: explorer?.liabilityCount ?? 0,
          label: "declared liabilities entries",
          icon: "liabilities",
        },
      ]
    : [
        {
          count: politicianCount,
          label: "parliamentarians",
          icon: "parliament",
        },
        {
          count: overview?.declaredRowCount ?? 0,
          label: "declared entries",
          icon: "other-interests",
        },
        {
          count: overview?.resolvedListedCount ?? 0,
          label: "ASX-listed companies",
          icon: "shareholdings",
        },
        {
          count: overview?.resolvedSuburbCount ?? 0,
          label: "suburbs with declared property",
          icon: "real-estate",
        },
      ];

  const extracted = explorer?.extractedParliaments ?? [];
  const partial = explorer?.partialParliaments ?? [];
  const pending = explorer?.pendingParliaments ?? [];
  // Funds and trusts the ASX has not classified share "Not Applic" or "Class
  // Pend"; neither is an industry that moves.
  const industryTrends = (explorer?.industryTrends ?? []).filter((t) =>
    industryLabel(t.industry),
  );
  const maxIndustryCount = Math.max(
    1,
    ...industryTrends.map((t) => t.currentCount),
  );

  const donutSegments = itemCounts
    .map((item) => ({
      // The register's own taxonomy, short form. registerItem() carries the
      // form's legal wording as a tooltip elsewhere; a donut legend needs the
      // short label.
      label: REGISTER_ITEMS[item.itemNo]?.label ?? item.itemLabel,
      count: item.currentCount,
      // The category's own icon, so the legend reads the same way the
      // declaration rows and the activity feed do. `undefined` for an item
      // number the taxonomy does not hold — the legend then shows the label
      // alone rather than a stand-in glyph for a category we cannot name.
      icon: registerItemIcon(item.itemNo),
    }))
    .filter((segment) => segment.count > 0)
    .sort((a, b) => b.count - a.count);

  // The Senate half of the roll, from the rpc's own total rather than counted
  // over `roll` — the roll is one page, and a count taken from it would shrink
  // the moment the page size changed.
  const senatorCount = senators?.total ?? 0;

  const roll = people?.politicians ?? [];
  const stateOptions = [
    ...new Set(roll.map((p) => p.stateCode).filter(Boolean)),
  ].sort();
  const partyOptions = [
    ...new Set(roll.map((p) => p.partyAb).filter(Boolean)),
  ].sort((a, b) => partyLabel(a).localeCompare(partyLabel(b)));

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: TITLE,
    description: DESCRIPTION,
    url: HUB_URL,
    isAccessibleForFree: true,
    creator: {
      "@type": "Organization",
      name: "Shorted",
      url: "https://shorted.com.au",
    },
    spatialCoverage: "Australia",
    // NO `license` HERE, DELIBERATELY.
    //
    // This block declares `creator: Shorted`, so a `license` on it is a
    // machine-readable claim about OUR terms for OUR dataset. It used to point
    // at aph.gov.au's copyright page — which is CC BY-NC-ND 4.0. That asserted
    // a NonCommercial-NoDerivs grant we have no standing to make, on a paid
    // product, and it contradicts the posture the subsystem is actually built
    // on: §3.1 publishes extracted FACTS with attribution, and facts carry no
    // licence to grant.
    //
    // The source relationship belongs in `sourceOrganization` (below) and in
    // the visible SourceLine, both of which say where the data came from
    // without claiming terms over it.
    sourceOrganization: [
      {
        "@type": "GovernmentOrganization",
        name: "Parliament of Australia",
        url: "https://www.aph.gov.au",
      },
    ],
    variableMeasured: [
      {
        "@type": "PropertyValue",
        name: "Members declaring an interest in a listed company",
      },
      {
        "@type": "PropertyValue",
        name: "Members declaring real estate in a suburb",
      },
      {
        "@type": "PropertyValue",
        name: "Register entries currently declared, by category",
      },
    ],
  };

  return {
    overview,
    changes,
    people,
    analytics,
    table,
    mostHeld,
    explorer,
    asAt,
    asAtIso,
    licence,
    itemCounts,
    hasExplorer,
    maxCount,
    mostHeldCount,
    declaredCompanyTotal,
    maxStatePeople,
    tiles,
    extracted,
    partial,
    pending,
    industryTrends,
    maxIndustryCount,
    donutSegments,
    senatorCount,
    roll,
    stateOptions,
    partyOptions,
    jsonLd,
  };
}
