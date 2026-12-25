import type { PlateItem } from "~/@/components/ownership/ownership-plate";
import type { SourceLine } from "~/@/components/ownership/ownership-provenance";
import { formatPct, formatShares } from "~/@/lib/fundamentals/format";
import { asAtRange, registerHref } from "~/@/lib/ownership/kinds";
import { NOTICE_WINDOW_ALL, defaultNoticeQuery, serialiseNoticeParams } from "~/@/lib/ownership/query";
import { count, type IndexFiles, type RegisterResponse } from "./register-data";

/** The register page's sentences and dated sources, for both looks of the page. */

/** The three sources a register is built from, for the Dataset's isBasedOn. */
export const SOURCES = [
  "ASX substantial holding notices (Corporations Act s671B, Forms 603, 604 and 605)",
  "Index fund holdings files (iShares, Vanguard, SPDR, Betashares)",
  "Super fund portfolio holdings disclosures (one investment option each)",
];

export function canonicalOf(code: string): string {
  return `https://shorted.com.au${registerHref(code)}`;
}

/** The register.withheld copy, with its noun and verb for one notice. */
export function withheldSentence(n: number, code: string): string {
  const verb = n === 1 ? "was" : "were";
  return `${count(n, "notice")} listed under ${code} ${verb} withheld: not read or not reconcilable, never estimated.`;
}

/**
 * The register.ceased copy. The count is the notices read for the stock (the
 * history total, which the Company tab states too), not the lines drawn: a holder
 * with a 603 and a 605 is one line and two notices. "Has since ceased" is said of
 * each holding, not of the notices: a trail that opens with a 603 does not end in
 * a cessation, but every holding it disclosed has.
 */
export function ceasedSentence(code: string, notices: number): string {
  return `No current substantial holder read for ${code}: each holding in the ${count(notices, "notice")} read for it has since ceased (Form 605, under 5%). The lines below are what was read.`;
}

/** The nameplate's facts. Each one is in only when the register holds its data. */
export function plateItems(
  data: RegisterResponse,
  indexFiles: IndexFiles,
  superSpan: { from: string; to: string },
): PlateItem[] {
  const { summary } = data;
  const items: PlateItem[] = [];
  if (data.asOf) items.push({ text: `Notices read to ${data.asOf}`, dateTime: data.asOf });
  if (summary.hasShortPct) {
    const shares = data.hasSharesOnIssue ? ` of ${formatShares(data.sharesOnIssue)} shares on issue` : "";
    // A report date the API does not hold is left out, never "as of n/a".
    const asOf = summary.shortAsOf ? `, as of ${summary.shortAsOf}` : "";
    items.push({
      text: `short interest ${formatPct(summary.shortPct, { digits: 2 })}${shares}${asOf} (ASIC, T+4)`,
      dateTime: summary.shortAsOf || undefined,
    });
  }
  if (indexFiles.files > 0) {
    items.push({ text: `index fund files ${asAtRange(indexFiles.from, indexFiles.to)}` });
  }
  if (summary.superOptions > 0) {
    items.push({ text: `super options ${asAtRange(superSpan.from, superSpan.to)}` });
  }
  return items;
}

/** Each source with its own date. A source the stock does not appear in is not listed. */
export function sourceLines(
  code: string,
  data: RegisterResponse,
  superSpan: { from: string; to: string },
  indexFiles: IndexFiles,
): SourceLine[] {
  const { summary } = data;
  const lines: SourceLine[] = [
    {
      text: `ASX substantial holding notices (Corporations Act s671B, Forms 603, 604 and 605), read from the notice PDF${data.asOf ? `; read to ${data.asOf}` : ""}.`,
      asAt: data.asOf,
    },
  ];
  if (indexFiles.files > 0) {
    lines.push({
      text: `Index fund holdings files: ${count(indexFiles.files, "file")} holding ${code}, ${asAtRange(indexFiles.from, indexFiles.to)}.`,
    });
  }
  if (summary.superOptions > 0) {
    lines.push({
      text: `Super fund portfolio holdings disclosures, one option per fund: ${count(summary.superOptions, "option")} holding ${code}, ${asAtRange(superSpan.from, superSpan.to)}.`,
    });
  }
  if (summary.hasShortPct) {
    lines.push({
      text: `ASIC short position report${summary.shortAsOf ? `, as of ${summary.shortAsOf}` : ""}, published T+4.`,
      asAt: summary.shortAsOf,
    });
  }
  return lines;
}

/**
 * The feed's whole-register view of this stock. Its default window is the last 30
 * days, and this link promises every notice read for the stock. Each filtered view
 * repeats the feed's default HTML under another canonical, so the link is nofollow.
 */
export function allNoticesHref(code: string): string {
  return `/ownership/notices?${serialiseNoticeParams({
    ...defaultNoticeQuery(),
    windowDays: NOTICE_WINDOW_ALL,
    stockCode: code,
  }).toString()}`;
}

export function registerJsonLd(code: string, company: string, description: string, asOf: string) {
  return {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: `${company} (${code}) substantial holders`,
    description,
    url: canonicalOf(code),
    creator: { "@type": "Organization", name: "Shorted", url: "https://shorted.com.au" },
    isBasedOn: SOURCES,
    ...(asOf ? { dateModified: asOf } : {}),
  };
}
