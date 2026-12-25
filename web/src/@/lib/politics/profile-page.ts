import type { getPoliticianFunding } from "~/app/actions/getPoliticianFunding";
import type {
  ProfileHolderCount,
  ProfileItemCount,
} from "@/components/politicians/profile/aggregates";
import { HOLDER_FILTER } from "@/components/politicians/profile/declaration-rows";
import { buildProfileKeyFacts } from "@/components/politicians/profile/key-facts";
import type { PoliticsIconName } from "@/components/politicians/politics-icons.generated";
import { partyLabel } from "@/lib/politics/party-palette";
import { HOLDER_ICON, registerItemIcon } from "@/lib/politics/register-item-icons";
import { toDate } from "@/lib/politics/timestamp";
import {
  RegisterChangeKind,
  RegisterHolder,
  type RegisterChangeEvent,
} from "~/gen/shorts/v1alpha1/politicians_pb";

/**
 * What a member's page works out from its reads, for both looks of the page
 * (app/politicians/[slug]/page.tsx and app/uplift). A server module.
 */

/** The register's own item numbers, for the tiles that name one. */
const REAL_ESTATE_ITEM = 3;
const LIABILITY_ITEM = 6;
const GIFT_TRAVEL_ITEMS = [11, 12];

/**
 * Holder order, fixed so every profile reads the same way.
 *
 * Typed as plain numbers: the aggregates these are matched against are
 * proto-free by design (profile/aggregates.ts is pure and testable without the
 * protobuf runtime), so the comparison is between numbers on both sides.
 */
const HOLDER_ORDER: number[] = [
  RegisterHolder.SELF,
  RegisterHolder.SPOUSE_PARTNER,
  RegisterHolder.DEPENDENT_CHILDREN,
  RegisterHolder.UNSPECIFIED,
];

/**
 * The holder donut's icons. UNSPECIFIED is deliberately absent — "Holder not
 * stated" is the absence of a fact and the set holds no glyph for one, for the
 * same reason HolderBadge draws none.
 */
const HOLDER_SEGMENT_ICON: Partial<Record<number, PoliticsIconName>> = {
  [RegisterHolder.SELF]: HOLDER_ICON.self,
  [RegisterHolder.SPOUSE_PARTNER]: HOLDER_ICON.spouse,
  [RegisterHolder.DEPENDENT_CHILDREN]: HOLDER_ICON.dependent,
};

export function shortDate(date?: Date): string {
  return date
    ? date.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })
    : "";
}

/**
 * `2025-04-17` -> `17 Apr 2025`, or "" when the AEC return omitted the date.
 *
 * Formatted in UTC on purpose: `new Date("2025-04-17")` is UTC midnight, and
 * formatting that in a timezone behind UTC prints the previous day — a donation
 * dated one day off its return is a wrong fact, not a cosmetic one.
 */
export function isoDayLabel(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function sumItems(counts: ProfileItemCount[], itemNos: number[]): number {
  return counts
    .filter((count) => itemNos.includes(count.itemNo))
    .reduce((sum, count) => sum + count.currentCount, 0);
}

/** The counts at the top of the page, over the entries declared as current. */
export function profileFigures(
  itemCounts: ProfileItemCount[],
  interests: { currentlyDeclared: boolean; stockCode: string }[],
) {
  const currentEntryCount = itemCounts.reduce((sum, count) => sum + count.currentCount, 0);
  // Distinct ASX codes among the entries declared as current. A count of
  // COMPANIES NAMED, which is all the register supports.
  const currentCompanyCount = new Set(
    interests.filter((i) => i.currentlyDeclared && i.stockCode).map((i) => i.stockCode),
  ).size;
  const realEstateCount = sumItems(itemCounts, [REAL_ESTATE_ITEM]);
  const liabilityCount = sumItems(itemCounts, [LIABILITY_ITEM]);
  const giftTravelCount = sumItems(itemCounts, GIFT_TRAVEL_ITEMS);
  return { currentEntryCount, currentCompanyCount, realEstateCount, liabilityCount, giftTravelCount };
}

/** The member's dated additions and removals. */
export function profileChanges(recentChanges: RegisterChangeEvent[]) {
  return recentChanges
    .map((change, index) => ({
      id: `${change.stockCode || change.declaredText}-${index}`,
      added: change.kind === RegisterChangeKind.ADDED,
      date: shortDate(toDate(change.changedOn)),
      declaredText: change.declaredText,
      itemLabel: change.itemLabel,
      sourceUrl: change.sourceUrl,
      changedOn: toDate(change.changedOn),
    }))
    // Newest first, undated last. An event with no date cannot be placed on the
    // timeline and must not be presented as the most recent one.
    .sort(
      (a, b) =>
        (b.changedOn?.getTime() ?? Number.NEGATIVE_INFINITY) -
        (a.changedOn?.getTime() ?? Number.NEGATIVE_INFINITY),
    );
}

export function profileKeyFacts({
  itemCounts,
  holderCounts,
  industryCounts,
  undatedCount,
  latestChange,
}: {
  itemCounts: ProfileItemCount[];
  holderCounts: ProfileHolderCount[];
  industryCounts: { industry: string; companyCount: number }[];
  undatedCount: number;
  latestChange?: { date: string; sourceUrl: string };
}) {
  return buildProfileKeyFacts({
    itemCounts,
    holderCounts: holderCounts.map((count) => ({
      key: (HOLDER_FILTER[count.holder] ?? HOLDER_FILTER[RegisterHolder.UNSPECIFIED]!).key,
      currentCount: count.currentCount,
    })),
    industryCounts,
    undatedCount,
    latestChange: latestChange
      ? { date: latestChange.date, href: latestChange.sourceUrl || undefined }
      : undefined,
  });
}

/** What the entries are, and who each is declared for. */
export function profileSegments(itemCounts: ProfileItemCount[], holderCounts: ProfileHolderCount[]) {
  const categorySegments = [...itemCounts]
    .filter((count) => count.currentCount > 0)
    .sort((a, b) => b.currentCount - a.currentCount || a.itemNo - b.itemNo)
    .map((count) => ({
      label: count.label,
      count: count.currentCount,
      // The register category's own icon, so the donut legend, the category
      // tabs beneath it and every declaration row agree on what a category
      // looks like.
      icon: registerItemIcon(count.itemNo),
    }));
  const holderSegments = HOLDER_ORDER.map((holder) => ({
    label: (HOLDER_FILTER[holder] ?? HOLDER_FILTER[RegisterHolder.UNSPECIFIED]!).label,
    count: holderCounts.find((count) => count.holder === holder)?.currentCount ?? 0,
    // Only the three holder kinds have a figure; "Holder not stated" is the
    // absence of one and the set holds no glyph for it, deliberately — see
    // HolderBadge. That segment renders its label alone.
    icon: HOLDER_SEGMENT_ICON[holder],
  })).filter((segment) => segment.count > 0);
  return { categorySegments, holderSegments };
}

/** The AEC returns as the funding section takes them: plain numbers and formatted dates. */
export function fundingReturnRows(funding: Awaited<ReturnType<typeof getPoliticianFunding>>) {
  return {
    annualReturns: (funding?.annualReturns ?? []).map((row) => ({
      financialYear: row.financialYear,
      financialYearEnd: row.financialYearEnd,
      returnType: row.returnType,
      chamber: row.chamber,
      memberName: row.memberName,
      totalDonationsCents: Number(row.totalDonationsCents),
      donorCount: row.donorCount,
      sourceUrl: row.sourceUrl,
    })),
    candidateReturns: (funding?.candidateReturns ?? []).map((row) => ({
      event: row.event,
      eventYear: row.eventYear,
      returnType: row.returnType,
      candidateName: row.candidateName,
      partyName: row.partyName,
      electorateName: row.electorateName,
      electorateState: row.electorateState,
      nilReturn: row.nilReturn,
      amendmentNo: row.amendmentNo,
      totalGiftCents: Number(row.totalGiftCents),
      donorCount: row.donorCount,
      expenditureCents: Number(row.expenditureCents),
      discretionaryCents: Number(row.discretionaryCents),
      donations: (row.donations ?? []).map((donation) => ({
        donorName: donation.donorName,
        // Formatted server-side so the server and hydrated renders
        // cannot differ.
        dateLabel: isoDayLabel(donation.donationDate),
        amountCents: Number(donation.amountCents),
      })),
      eventReturnCount: row.eventReturnCount,
      eventItemisedReturnCount: row.eventItemisedReturnCount,
      sourceUrl: row.sourceUrl,
    })),
  };
}

export function profileJsonLd(p: { displayName: string; partyAb: string }, role: string, url: string) {
  return {
    "@context": "https://schema.org",
    "@type": "Person",
    name: p.displayName,
    jobTitle: role,
    url,
    memberOf: {
      "@type": "Organization",
      name: "Parliament of Australia",
      url: "https://www.aph.gov.au",
    },
    ...(p.partyAb ? { affiliation: { "@type": "Organization", name: partyLabel(p.partyAb) } } : {}),
  };
}
