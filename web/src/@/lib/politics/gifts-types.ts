/**
 * Plain JSON shapes shared by the Gifts & Sponsored Travel Registry server
 * loader, server action, and client explorer island.
 *
 * Kept dependency-free so the `"use client"` explorer never reaches any
 * server module or generated protobuf runtime (`client-boundary.test.ts`).
 */

export type GiftThemeKey = "" | "lounges" | "sport" | "travel" | "arts" | "clubs";

export type GiftHolderKey =
  | ""
  | "self"
  | "spouse_partner"
  | "dependent_children"
  | "unspecified";

export interface PoliticianGiftsQuery {
  itemNo: 0 | 11 | 12;
  chamber: "" | "house" | "senate";
  partyAb: string;
  holder: GiftHolderKey;
  theme: GiftThemeKey;
  slug: string;
  query: string;
  currentOnly: boolean;
  limit: number;
  offset: number;
}

export interface PoliticianGiftEntryRow {
  slug: string;
  displayName: string;
  partyAb: string;
  chamber: string;
  division: string;
  memberState: string;
  itemNo: 11 | 12;
  itemLabel: string;
  holder: string;
  holderLabel: string;
  declaredText: string;
  secondaryText: string;
  stockCode: string;
  companyName: string;
  declaredFrom: string;
  declaredFromLabel: string;
  declaredFromKnown: boolean;
  declaredTo: string;
  declaredToLabel: string;
  currentlyDeclared: boolean;
  sourceUrl: string;
}

export interface PoliticianGiftHolderCountRow {
  holder: string;
  holderLabel: string;
  count: number;
}

export interface PoliticianGiftPartyCountRow {
  partyAb: string;
  entryCount: number;
  memberCount: number;
}

export interface PoliticianGiftMemberCountRow {
  slug: string;
  displayName: string;
  partyAb: string;
  chamber: string;
  division: string;
  memberState: string;
  giftsCount: number;
  travelCount: number;
  totalCount: number;
}

export interface PoliticianGiftThemeCountRow {
  key: Exclude<GiftThemeKey, "">;
  label: string;
  entryCount: number;
  memberCount: number;
}

export interface PoliticianGiftSummaryRow {
  totalEntries: number;
  giftsCount: number;
  travelCount: number;
  distinctMembers: number;
  datedCount: number;
  undatedCount: number;
  asAt: string;
}

export interface PoliticianGiftsPageData {
  query: PoliticianGiftsQuery;
  summary: PoliticianGiftSummaryRow;
  total: number;
  entries: PoliticianGiftEntryRow[];
  byHolder: PoliticianGiftHolderCountRow[];
  byParty: PoliticianGiftPartyCountRow[];
  topMembers: PoliticianGiftMemberCountRow[];
  topThemes: PoliticianGiftThemeCountRow[];
  ok: boolean;
}
