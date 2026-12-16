/**
 * Typed director transaction, substantial-holder notice, and fund-holding
 * event model, neutral filter engine, and spreadsheet-safe CSV exporter (#962).
 *
 * Design invariants:
 * - Separate statutory measures (relevant/voting interests, deemed economic
 *   interests, disclosed offsetting positions) are never summed or netted.
 * - Missing numeric disclosures stay null (never coerced to 0).
 * - Channel classification ("on_market", "off_market", "options_or_grant",
 *   "not_stated") never fabricates on-market execution when undisclosed.
 * - No motive, conviction, or short-seller participant attribution is implied.
 */

export type DisclosedEventKind =
  | "director_transaction"
  | "substantial_holder_notice"
  | "fund_holding_disclosure";

export type DirectorActionType = "buy" | "sell" | "exercise_options" | "other";

export type SubstantialNoticeForm = "form_603" | "form_604" | "form_605";

export type MarketChannel =
  | "on_market"
  | "off_market"
  | "options_or_grant"
  | "not_stated";

export type InterestMeasureKind =
  | "relevant_voting_interest"
  | "deemed_economic_interest"
  | "disclosed_offsetting_position"
  | "director_notifiable_interest"
  | "published_fund_holding";

export type DisclosureCoverageStatus = "available" | "empty" | "unavailable";

export type UncertaintyFlag =
  | "missing_consideration"
  | "missing_units"
  | "non_ordinary_instrument"
  | "unverified_channel"
  | "unlinked_filing";

export interface MeasureDefinition {
  kind: InterestMeasureKind;
  label: string;
  statutorySource: string;
  definition: string;
  comparableWith: readonly InterestMeasureKind[];
}

/**
 * Explicit statutory measure definitions (#962): kept separate so voting
 * interests, deemed economic interests, offsetting positions, and Appendix 3Y
 * director interests are never silently summed or substituted for one another.
 */
export const INTEREST_MEASURE_DEFINITIONS: Record<
  InterestMeasureKind,
  MeasureDefinition
> = {
  director_notifiable_interest: {
    kind: "director_notifiable_interest",
    label: "Director notifiable interest (Appendix 3Y)",
    statutorySource: "Corporations Act s205G / ASX Listing Rule 3.19A.2",
    definition:
      "Change in a director's direct or indirect relevant interest in securities, options, or rights of the listed entity, lodged within 5 business days (statutory cap 14 days).",
    comparableWith: ["director_notifiable_interest"],
  },
  relevant_voting_interest: {
    kind: "relevant_voting_interest",
    label: "Substantial holder voting power (Forms 603/604/605)",
    statutorySource: "Corporations Act s671B",
    definition:
      "Disclosed voting power at or above 5% (or a 1 percentage-point change). Percentage changes can reflect share issuance or dilution as well as buying or selling.",
    comparableWith: ["relevant_voting_interest"],
  },
  deemed_economic_interest: {
    kind: "deemed_economic_interest",
    label: "Deemed economic interest",
    statutorySource: "Substantial-holding derivative / economic-exposure disclosures",
    definition:
      "Economic exposure disclosed under cash-settled or derivative arrangements; reported separately and not added to voting power.",
    comparableWith: ["deemed_economic_interest"],
  },
  disclosed_offsetting_position: {
    kind: "disclosed_offsetting_position",
    label: "Disclosed offsetting position",
    statutorySource: "Substantial-holding annexures where stated",
    definition:
      "Offsetting or hedged leg explicitly noted in a filing; never silently netted against voting power or equated with aggregate ASIC short reports.",
    comparableWith: ["disclosed_offsetting_position"],
  },
  published_fund_holding: {
    kind: "published_fund_holding",
    label: "Published fund / super holding",
    statutorySource: "Periodic ETF basket and APRA/RG 97 super portfolio files",
    definition:
      "Periodic point-in-time portfolio holding file published by an index fund or superannuation option; not a continuous transaction ledger.",
    comparableWith: ["published_fund_holding"],
  },
};

export const SHORT_DISCLOSURE_BOUNDARY_NOTE =
  "Director notices (Appendix 3Y), substantial-holding notices (Forms 603/604/605), and published fund files are separate statutory disclosures from aggregate ASIC short-position reports. A holder or director disclosure does not identify any participant in aggregate ASIC short positions.";

export interface RawDirectorTrade {
  id: string;
  stockCode: string;
  directorName: string;
  tradeType: string;
  sharesTraded?: bigint | number;
  pricePerShare?: number;
  totalValue?: number;
  tradeDate: string;
  announcementUrl?: string;
  securityClass?: string;
  changeDescription?: string;
  filingId?: string;
  formPage?: number;
}

export interface DirectorTransactionEvent {
  kind: "director_transaction";
  measureKind: "director_notifiable_interest";
  id: string;
  stockCode: string;
  actorName: string;
  actionType: DirectorActionType;
  rawTradeType: string;
  marketChannel: MarketChannel;
  /** Disclosed security/instrument class (null when not stated in the filing). */
  securityClass: string | null;
  /** Disclosed share/unit quantity (null when missing or zero). */
  units: number | null;
  /** Disclosed price per security in AUD (null when missing or zero). */
  pricePerUnitAud: number | null;
  /** Disclosed total consideration in AUD (null when missing or zero). */
  considerationAud: number | null;
  /** Trade/change date as reported (YYYY-MM-DD). */
  eventDate: string;
  changeDescription: string | null;
  announcementUrl: string | null;
  filingId: string | null;
  formPage: number | null;
  uncertaintyFlags: readonly UncertaintyFlag[];
}

export interface SubstantialHolderNoticeEvent {
  kind: "substantial_holder_notice";
  measureKind:
    | "relevant_voting_interest"
    | "deemed_economic_interest"
    | "disclosed_offsetting_position";
  id: string;
  stockCode: string;
  actorName: string;
  holderSlug: string | null;
  noticeForm: SubstantialNoticeForm;
  eventDate: string;
  votingPowerPct: number | null;
  previousVotingPowerPct: number | null;
  announcementUrl: string | null;
  uncertaintyFlags: readonly UncertaintyFlag[];
}

export interface FundHoldingDisclosureEvent {
  kind: "fund_holding_disclosure";
  measureKind: "published_fund_holding";
  id: string;
  stockCode: string;
  actorName: string;
  eventDate: string;
  units: number | null;
  weightPct: number | null;
  sourceLabel: string;
  uncertaintyFlags: readonly UncertaintyFlag[];
}

export type DisclosedEvent =
  | DirectorTransactionEvent
  | SubstantialHolderNoticeEvent
  | FundHoldingDisclosureEvent;

export interface DisclosureCoverage {
  status: DisclosureCoverageStatus;
  eventCount: number;
  sourceLabel: string;
  earliestDate: string | null;
  latestDate: string | null;
  note?: string;
}

export type EventDateWindow = "30d" | "90d" | "1y" | "all";

export interface DirectorEventFilters {
  actorQuery: string;
  actionType: DirectorActionType | "all";
  marketChannel: MarketChannel | "all";
  instrumentClass: string;
  dateWindow: EventDateWindow;
}

export const DEFAULT_DIRECTOR_EVENT_FILTERS: DirectorEventFilters = {
  actorQuery: "",
  actionType: "all",
  marketChannel: "all",
  instrumentClass: "all",
  dateWindow: "all",
};

const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const FORMULA_LEAD_RE = /^[\t\r=+\-@]/;

function toPositiveNumber(value: bigint | number | undefined): number | null {
  if (value === undefined) return null;
  const n = typeof value === "bigint" ? Number(value) : value;
  return Number.isFinite(n) && n > 0 ? n : null;
}

function normalizeActionType(raw: string): DirectorActionType {
  switch (raw.trim().toLowerCase()) {
    case "buy":
      return "buy";
    case "sell":
      return "sell";
    case "exercise_options":
      return "exercise_options";
    default:
      return "other";
  }
}

/**
 * Infer execution channel strictly from disclosed Appendix 3Y text without
 * fabricating on-market trades when the filing leaves the channel unstated.
 */
export function classifyMarketChannel(
  tradeType: string,
  changeDescription?: string | null,
  securityClass?: string | null,
): MarketChannel {
  const action = normalizeActionType(tradeType);
  const text = `${changeDescription ?? ""} ${securityClass ?? ""}`.toLowerCase();

  if (/\bon[\s-]?market\b/.test(text)) return "on_market";
  if (
    /\boff[\s-]?market\b|\bdrp\b|\bdividend reinvestment\b|\bplacement\b|\btransfer\b|\bshare purchase plan\b|\bspp\b|\bentitlement\b/.test(
      text,
    )
  ) {
    return "off_market";
  }
  if (
    action === "exercise_options" ||
    /\boption\b|\bperformance right|\bgrant\b|\bvest|\blapse|\bconvert|\ballotment\b|\bemployee share\b|\beip\b/.test(
      text,
    )
  ) {
    return "options_or_grant";
  }
  return "not_stated";
}

export function isOrdinaryInstrument(securityClass: string | null): boolean {
  if (!securityClass) return true;
  return /\bordinary\b|\bfpo\b|\bfully paid\b/i.test(securityClass);
}

/** Normalize raw API director trades into strictly typed DirectorTransactionEvents. */
export function normalizeDirectorTrades(
  trades: readonly RawDirectorTrade[],
): DirectorTransactionEvent[] {
  return trades.map((t) => {
    const actionType = normalizeActionType(t.tradeType);
    const securityClass = t.securityClass?.trim() ? t.securityClass.trim() : null;
    const changeDescription = t.changeDescription?.trim()
      ? t.changeDescription.trim()
      : null;
    const marketChannel = classifyMarketChannel(
      t.tradeType,
      changeDescription,
      securityClass,
    );
    const units = toPositiveNumber(t.sharesTraded);
    const pricePerUnitAud = toPositiveNumber(t.pricePerShare);
    const considerationAud = toPositiveNumber(t.totalValue);
    const announcementUrl = t.announcementUrl?.trim()
      ? t.announcementUrl.trim()
      : null;

    const uncertaintyFlags: UncertaintyFlag[] = [];
    if (considerationAud === null) uncertaintyFlags.push("missing_consideration");
    if (units === null) uncertaintyFlags.push("missing_units");
    if (securityClass && !isOrdinaryInstrument(securityClass)) {
      uncertaintyFlags.push("non_ordinary_instrument");
    }
    if (marketChannel === "not_stated") {
      uncertaintyFlags.push("unverified_channel");
    }
    if (!announcementUrl) uncertaintyFlags.push("unlinked_filing");

    return {
      kind: "director_transaction",
      measureKind: "director_notifiable_interest",
      id: t.id,
      stockCode: t.stockCode.trim().toUpperCase(),
      actorName: t.directorName.trim() || "Undisclosed director",
      actionType,
      rawTradeType: t.tradeType,
      marketChannel,
      securityClass,
      units,
      pricePerUnitAud,
      considerationAud,
      eventDate: t.tradeDate,
      changeDescription,
      announcementUrl,
      filingId: t.filingId?.trim() ? t.filingId.trim() : null,
      formPage:
        typeof t.formPage === "number" && t.formPage > 0 ? t.formPage : null,
      uncertaintyFlags,
    };
  });
}

function windowCutoffIso(anchorIso: string, window: EventDateWindow): string | null {
  if (window === "all" || !ISO_DAY_RE.test(anchorIso)) return null;
  const days = window === "30d" ? 30 : window === "90d" ? 90 : 365;
  const [y, m, d] = anchorIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! - days));
  return dt.toISOString().slice(0, 10);
}

/**
 * Filter normalized director transaction events deterministically.
 * Date windows anchor to `referenceDate` (or the newest dated event) so
 * filtering is deterministic across SSR, hydration, and tests.
 */
export function filterDirectorEvents(
  events: readonly DirectorTransactionEvent[],
  filters: DirectorEventFilters,
  referenceDate?: string,
): DirectorTransactionEvent[] {
  const actorQuery = filters.actorQuery.trim().toLowerCase();
  const dated = events
    .map((e) => e.eventDate)
    .filter((d) => ISO_DAY_RE.test(d))
    .sort();
  const anchorDay = referenceDate ?? dated[dated.length - 1] ?? "";
  const cutoff = windowCutoffIso(anchorDay, filters.dateWindow);

  return events.filter((event) => {
    if (actorQuery && !event.actorName.toLowerCase().includes(actorQuery)) {
      return false;
    }
    if (filters.actionType !== "all" && event.actionType !== filters.actionType) {
      return false;
    }
    if (
      filters.marketChannel !== "all" &&
      event.marketChannel !== filters.marketChannel
    ) {
      return false;
    }
    if (filters.instrumentClass !== "all") {
      const cls = event.securityClass ?? "Unspecified";
      if (cls !== filters.instrumentClass) return false;
    }
    if (cutoff && ISO_DAY_RE.test(event.eventDate) && event.eventDate < cutoff) {
      return false;
    }
    return true;
  });
}

export interface DirectorEventsSummary {
  totalEvents: number;
  buyCount: number;
  sellCount: number;
  exerciseOrOtherCount: number;
  /** Sum of disclosed buy consideration (AUD), or null when no buy disclosed a value. */
  disclosedBuyAud: number | null;
  /** Sum of disclosed sell consideration (AUD), or null when no sell disclosed a value. */
  disclosedSellAud: number | null;
  onMarketCount: number;
  offMarketOrGrantCount: number;
  channelNotStatedCount: number;
  missingConsiderationCount: number;
  instrumentClasses: string[];
  earliestDate: string | null;
  latestDate: string | null;
}

/**
 * Neutral factual summary of filtered director transactions.
 * Keeps buys, sells, channel counts, and missing consideration separate
 * without asserting motive or netting non-comparable instruments.
 */
export function summarizeDirectorEvents(
  events: readonly DirectorTransactionEvent[],
): DirectorEventsSummary {
  let buyCount = 0;
  let sellCount = 0;
  let exerciseOrOtherCount = 0;
  let buySum = 0;
  let buyWithValue = 0;
  let sellSum = 0;
  let sellWithValue = 0;
  let onMarketCount = 0;
  let offMarketOrGrantCount = 0;
  let channelNotStatedCount = 0;
  let missingConsiderationCount = 0;
  const classes = new Set<string>();
  const dates: string[] = [];

  for (const e of events) {
    if (e.actionType === "buy") {
      buyCount += 1;
      if (e.considerationAud !== null) {
        buySum += e.considerationAud;
        buyWithValue += 1;
      }
    } else if (e.actionType === "sell") {
      sellCount += 1;
      if (e.considerationAud !== null) {
        sellSum += e.considerationAud;
        sellWithValue += 1;
      }
    } else {
      exerciseOrOtherCount += 1;
    }

    if (e.marketChannel === "on_market") onMarketCount += 1;
    else if (e.marketChannel === "not_stated") channelNotStatedCount += 1;
    else offMarketOrGrantCount += 1;

    if (e.considerationAud === null) missingConsiderationCount += 1;
    if (e.securityClass) classes.add(e.securityClass);
    if (ISO_DAY_RE.test(e.eventDate)) dates.push(e.eventDate);
  }

  dates.sort();

  return {
    totalEvents: events.length,
    buyCount,
    sellCount,
    exerciseOrOtherCount,
    disclosedBuyAud: buyWithValue > 0 ? buySum : null,
    disclosedSellAud: sellWithValue > 0 ? sellSum : null,
    onMarketCount,
    offMarketOrGrantCount,
    channelNotStatedCount,
    missingConsiderationCount,
    instrumentClasses: Array.from(classes).sort(),
    earliestDate: dates[0] ?? null,
    latestDate: dates[dates.length - 1] ?? null,
  };
}

export function marketChannelLabel(channel: MarketChannel): string {
  switch (channel) {
    case "on_market":
      return "On-market";
    case "off_market":
      return "Off-market";
    case "options_or_grant":
      return "Options / Grant";
    case "not_stated":
      return "Channel not stated";
  }
}

function escapeCsvField(raw: string): string {
  const flat = raw.replace(/\r?\n/g, " ");
  const safe = FORMULA_LEAD_RE.test(flat) ? `'${flat}` : flat;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Build a spreadsheet-safe CSV of director transaction disclosures with
 * explicit provenance headers, empty cells for missing numeric values, and
 * formula-injection neutralization on text fields.
 */
export function buildDirectorEventsCsv(
  stockCode: string,
  events: readonly DirectorTransactionEvent[],
  capturedAt: Date = new Date(),
): string {
  const code = stockCode.trim().toUpperCase();
  const header = [
    `# stock: ASX:${code}`,
    `# disclosure_type: director_transaction (ASX Appendix 3Y, Corporations Act s205G)`,
    `# row_count: ${events.length}`,
    `# captured_at_utc: ${capturedAt.toISOString()}`,
    `# missing_values: empty cell means not disclosed (never zero)`,
    `# boundary: ${SHORT_DISCLOSURE_BOUNDARY_NOTE}`,
    "date,director,action,market_channel,instrument_class,units,price_aud,consideration_aud,description,filing_url,uncertainty_flags",
  ];

  const rows = events.map((e) =>
    [
      escapeCsvField(e.eventDate),
      escapeCsvField(e.actorName),
      escapeCsvField(e.actionType),
      escapeCsvField(e.marketChannel),
      escapeCsvField(e.securityClass ?? ""),
      e.units !== null ? String(e.units) : "",
      e.pricePerUnitAud !== null ? String(e.pricePerUnitAud) : "",
      e.considerationAud !== null ? String(e.considerationAud) : "",
      escapeCsvField(e.changeDescription ?? ""),
      escapeCsvField(e.announcementUrl ?? ""),
      escapeCsvField(e.uncertaintyFlags.join(";")),
    ].join(","),
  );

  return `${[...header, ...rows].join("\n")}\n`;
}
