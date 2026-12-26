import type { PlateItem } from "~/@/components/ownership/ownership-plate";
import type { SourceLine } from "~/@/components/ownership/ownership-provenance";
import { weekList, weekTotals } from "~/@/components/ownership/desk/movement-heatmap-static";
import { WITHHOLDING_OUTCOMES, asAtRange } from "~/@/lib/ownership/kinds";
import { TRADERS, TRADERS_PATH } from "~/@/lib/ownership/traders";
import type { getOwnershipOverview, listInstitutions } from "~/app/actions/getOwnership";
import type { loadOwnershipActivity, loadOwnershipMap } from "~/app/actions/ownershipDesk";

/** What the hub states, worked out once for both looks of the page (page.tsx and app/uplift). */

export const HUB_URL = "https://shorted.com.au/ownership";
export const TITLE = "Who Owns the ASX: Super Funds, Index Funds and Hedge Funds";
export const DESCRIPTION =
  "Which super funds, index funds, hedge funds, banks and other institutions hold ASX stocks: substantial holding notices read from their PDFs, the ASX holdings in the latest files of the index funds and super fund options tracked, and where crowded registers meet high short interest.";
export const LLM_SOURCE =
  "ASX substantial holding notices; APRA fund-level statistics; ASX Investment Products report; the holdings files index funds and super fund options publish";
export const REPORT_SUBJECT = "Ownership data: hub";

export function count(value: number): string {
  return value.toLocaleString("en-AU");
}

/**
 * A record's label on the Records row: its name, and its count when the page holds a count above
 * zero. A count the page does not have is left out, never printed as 0.
 */
export function recordLabel(name: string, value: number | undefined): string {
  return value !== undefined && value > 0 ? `${name} · ${count(value)}` : name;
}

interface HubReads {
  overview: Awaited<ReturnType<typeof getOwnershipOverview>>;
  directory: Awaited<ReturnType<typeof listInstitutions>>;
  map: Awaited<ReturnType<typeof loadOwnershipMap>>;
  activity: Awaited<ReturnType<typeof loadOwnershipActivity>>;
}

export function ownershipHub({ overview, directory, map, activity }: HubReads) {
  const institutions = directory?.institutions ?? [];
  const asOf = overview?.asOf ?? "";
  const etfs = overview?.etfs ?? 0;
  // The universe the tracked funds are measured against: ASX's Australian-equity ETFs when the
  // API states the count, every ETF on the report otherwise (an older API).
  const etfsAustralianEquity = overview?.etfsAustralianEquity ?? 0;
  const lics = overview?.lics ?? 0;
  const superFunds = overview?.superFunds ?? 0;

  // A source the API leaves out holds no files: its count is a real zero, and
  // only its date range is unknown.
  const sources = overview?.sources ?? [];
  const indexSource = sources.find((s) => s.source === "etf");
  const superSource = sources.find((s) => s.source === "super_phd");
  const indexFiles = indexSource?.funds ?? 0;
  const superOptions = superSource?.funds ?? 0;
  const indexRange = asAtRange(indexSource?.asAtFrom ?? "", indexSource?.asAt ?? "");
  const superRange = asAtRange(superSource?.asAtFrom ?? "", superSource?.asAt ?? "");
  // A date the API does not hold drops its clause from the band, rather than printing "as at n/a".
  const dated = (...dates: (string | undefined)[]) => dates.some((date) => date !== undefined && date !== "");
  const indexDates = dated(indexSource?.asAt, indexSource?.asAtFrom) ? indexRange : "";
  const superDates = dated(superSource?.asAt, superSource?.asAtFrom) ? superRange : "";

  // The tile counts the six withholding outcomes. The two that are not withheld
  // are named apart in the breakdown, never counted here.
  const outcomes = overview?.withheldByOutcome ?? [];
  const attempted = overview?.documentsAttempted ?? 0;
  const withheld =
    outcomes.length > 0
      ? outcomes.filter((o) => WITHHOLDING_OUTCOMES.includes(o.outcome)).reduce((n, o) => n + o.count, 0)
      : (overview?.noticesWithheld ?? 0);
  // The two outcomes that are not withheld notices (a document that was never a form, a download still
  // to retry) are "set aside" in the sentence, so read + withheld + set aside = attempted and the band
  // reconciles; the breakdown names them.
  const setAside = outcomes.filter((o) => !WITHHOLDING_OUTCOMES.includes(o.outcome)).reduce((n, o) => n + o.count, 0);

  // The newest week of the activity the page loads, over every sector: "released this week" in the
  // band. Dropped when the read names no week, never printed as 0.
  const newestWeek = activity.ok ? weekList(activity.fromWeek, activity.toWeek).at(-1) : undefined;
  const thisWeek: number | undefined = newestWeek === undefined ? undefined : weekTotals(activity.rows, [newestWeek])[0];

  // The plate carries the dates the page's figures are read to, each with its own.
  const plate: PlateItem[] = [
    { text: asOf ? `Notices read to ${asOf}` : "", dateTime: asOf || undefined },
    { text: `index fund files ${indexRange}` },
    { text: `super option files ${superRange}` },
    { text: "ASIC shorts T+4" },
  ];

  // The records behind each row, counted from what the page already holds. The registers are the stocks
  // with a disclosed holding; the directory's total is the institutions on the map.
  const records: { href: string; name: string; count: number | undefined }[] = [
    { href: "/ownership/stocks", name: "Stocks on the map", count: map.ok ? map.stocks.length : undefined },
    // The API caps the holders list at 25, so its length is a list cap, not a count of the record: no count.
    { href: "/ownership/holders", name: "Biggest holders", count: undefined },
    {
      href: "/ownership/stocks",
      name: "Registers",
      count: map.ok ? map.stocks.filter((stock) => stock.disclosedPct > 0).length : undefined,
    },
    { href: "/ownership/notices", name: "Latest notices", count: overview?.noticesParsed },
    { href: "/ownership/holders", name: "Institutions on the map", count: directory?.total },
    { href: TRADERS_PATH, name: "Manager profiles", count: TRADERS.length },
  ];

  // The notices the parser withheld and a model read (read_by = model), named on the notices' source line.
  const readByModel = overview?.noticesReadByModel ?? 0;
  const sourceLines: SourceLine[] = [
    ...sources.map((s) => ({
      text: `${s.description}: ${s.records.toLocaleString("en-AU")} records${
        s.source === "substantial_notices" && readByModel > 0
          ? `, ${readByModel.toLocaleString("en-AU")} read by model`
          : ""
      }, ${asAtRange(s.asAtFrom, s.asAt)}`,
    })),
    {
      text: `ASX Investment Products report and APRA fund-level statistics: ${etfs.toLocaleString("en-AU")} exchange-traded products, ${lics.toLocaleString("en-AU")} listed investment companies and trusts, ${superFunds.toLocaleString("en-AU")} APRA-regulated super funds.`,
    },
  ];

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: TITLE,
    description: DESCRIPTION,
    url: HUB_URL,
    creator: { "@type": "Organization", name: "Shorted", url: "https://shorted.com.au" },
    isBasedOn: [
      "ASX substantial holding notices (Corporations Act s671B)",
      "APRA annual fund-level superannuation statistics",
      "ASX Investment Products monthly report",
      "Index fund holdings files (iShares, Vanguard, SPDR, Betashares)",
      "Super fund portfolio holdings disclosures",
    ],
    ...(asOf ? { dateModified: asOf } : {}),
  };

  return {
    institutions,
    asOf,
    etfs,
    etfsAustralianEquity,
    superFunds,
    indexFiles,
    superOptions,
    indexDates,
    superDates,
    outcomes,
    attempted,
    withheld,
    setAside,
    thisWeek,
    plate,
    records,
    sourceLines,
    jsonLd,
  };
}
