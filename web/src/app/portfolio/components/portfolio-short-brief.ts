/**
 * Pure calculations and dossier formatters for the Personalised Portfolio
 * Short-Exposure & Smart-Money Risk Brief.
 *
 * Invariant: missing ASIC short interest stays `null` and is NEVER coerced to 0.
 */

export interface HoldingShortExposure {
  symbol: string;
  shares: number;
  marketValue: number | null;
  shortPct: number | null;
  change30dPp: number | null;
  asOfDate: string | null;
}

/**
 * A dated parliamentary register addition or removal matching a portfolio
 * holding. Strictly factual — registers disclose what is declared, never
 * quantity, holding size, or monetary amounts.
 */
export interface PortfolioRegisterActivityItem {
  stockCode: string;
  politicianName: string;
  politicianSlug: string;
  partyAb: string;
  eventKind: "added" | "removed";
  eventDate: string;
  sourceUrl?: string;
}

/** Mandatory Editorial Rule 5 caveat whenever register events appear in a brief or email. */
export const REGISTER_ACTIVITY_CAVEAT =
  "Register additions/removals only — registers disclose what is declared, never quantity, value, or transactions. Source: Parliament of Australia.";

export interface PortfolioShortSummary {
  /** Market-value weighted short % across holdings with both marketValue > 0 and finite shortPct. */
  weightedShortPct: number | null;
  /** Number of holdings with an available ASIC short reading. */
  coveredCount: number;
  totalCount: number;
  /** Holdings with 30-day short interest rising by >= 0.25 percentage points. */
  risingShortHoldings: HoldingShortExposure[];
  /** Highest-shorted holding by current short %. */
  mostShorted: HoldingShortExposure | null;
  /** Newest ASIC report date across covered holdings. */
  latestAsOfDate: string | null;
  /** Optional recent parliamentary register additions/removals matching holdings. */
  registerActivity?: readonly PortfolioRegisterActivityItem[];
}

export interface PortfolioShortBrief {
  holdings: readonly HoldingShortExposure[];
  summary: PortfolioShortSummary;
  registerActivity?: readonly PortfolioRegisterActivityItem[];
}

/** Says which short figures did not load. A figure that is missing is not a stock with none. */
export function shortsNotLoaded(symbols: readonly string[]): string {
  const shown = symbols.slice(0, 5).join(", ");
  const more = symbols.length > 5 ? ` and ${symbols.length - 5} more` : "";
  return `The short figures for ${shown}${more} did not load. Reload the page to try again.`;
}

export function summarizePortfolioShortExposure(
  holdings: readonly HoldingShortExposure[],
  registerActivity?: readonly PortfolioRegisterActivityItem[],
): PortfolioShortSummary {
  let weightedSum = 0;
  let weightDenom = 0;
  let coveredCount = 0;
  let mostShorted: HoldingShortExposure | null = null;
  let latestAsOfDate: string | null = null;
  const risingShortHoldings: HoldingShortExposure[] = [];

  for (const h of holdings) {
    if (h.shortPct !== null && Number.isFinite(h.shortPct)) {
      coveredCount++;
      if (!mostShorted || h.shortPct > (mostShorted.shortPct ?? -Infinity)) {
        mostShorted = h;
      }
      if (h.marketValue !== null && Number.isFinite(h.marketValue) && h.marketValue > 0) {
        weightedSum += h.marketValue * h.shortPct;
        weightDenom += h.marketValue;
      }
    }
    if (h.change30dPp !== null && Number.isFinite(h.change30dPp) && h.change30dPp >= 0.25) {
      risingShortHoldings.push(h);
    }
    if (h.asOfDate && (!latestAsOfDate || h.asOfDate > latestAsOfDate)) {
      latestAsOfDate = h.asOfDate;
    }
  }

  risingShortHoldings.sort(
    (a, b) => (b.change30dPp ?? -Infinity) - (a.change30dPp ?? -Infinity),
  );

  return {
    weightedShortPct: weightDenom > 0 ? weightedSum / weightDenom : null,
    coveredCount,
    totalCount: holdings.length,
    risingShortHoldings,
    mostShorted,
    latestAsOfDate,
    ...(registerActivity && registerActivity.length > 0 ? { registerActivity } : {}),
  };
}

/** Build a structured AI research prompt grounded in the user's exact holdings. */
export function buildPortfolioAiBriefPrompt(
  holdings: readonly HoldingShortExposure[],
  summary: PortfolioShortSummary,
): string {
  const rows = holdings
    .slice(0, 12)
    .map((h) => {
      const pct = h.shortPct !== null ? `${h.shortPct.toFixed(2)}% short` : "short data unavailable";
      const delta =
        h.change30dPp !== null
          ? ` (${h.change30dPp >= 0 ? "+" : ""}${h.change30dPp.toFixed(2)}pp 30d)`
          : "";
      return `${h.symbol}: ${pct}${delta}`;
    })
    .join("; ");

  const weighted =
    summary.weightedShortPct !== null
      ? `Value-weighted portfolio short exposure is ${summary.weightedShortPct.toFixed(2)}%. `
      : "";

  return `Produce a concise ASX Portfolio Short-Exposure & Smart-Money Risk Brief for my holdings (${rows}). ${weighted}Highlight which positions face rising institutional short pressure, recent director (Appendix 3Y) or substantial holder (Form 604) divergences, and concrete monitoring thresholds.`;
}

/** Build a dated Markdown portfolio short-risk dossier for export. */
export function buildPortfolioRiskMarkdown(
  holdings: readonly HoldingShortExposure[],
  summary: PortfolioShortSummary,
  registerActivity?: readonly PortfolioRegisterActivityItem[],
): string {
  const activity = registerActivity ?? summary.registerActivity ?? [];
  const activityLines =
    activity.length > 0
      ? [
          ``,
          `## Parliamentary Register Activity`,
          ...activity.map((item) => {
            const actionLabel =
              item.eventKind === "added" ? "Added to register" : "Removed from register";
            const party = item.partyAb ? ` (${item.partyAb})` : "";
            const source = item.sourceUrl ? ` — [Source PDF](${item.sourceUrl})` : "";
            return `- **${item.stockCode}** — ${actionLabel}: ${item.politicianName}${party} on ${item.eventDate}${source}`;
          }),
          ``,
          `> ${REGISTER_ACTIVITY_CAVEAT}`,
        ]
      : [];

  const lines = [
    `# Shorted — Personalised Portfolio Short-Exposure Brief`,
    ``,
    `- **Latest ASIC Report Date (T+4):** ${summary.latestAsOfDate ?? "Unavailable"}`,
    `- **Holdings Covered:** ${summary.coveredCount} of ${summary.totalCount}`,
    `- **Value-Weighted Short Exposure:** ${
      summary.weightedShortPct !== null ? `${summary.weightedShortPct.toFixed(2)}%` : "Unavailable"
    }`,
    `- **Highest-Shorted Position:** ${
      summary.mostShorted?.shortPct != null
        ? `${summary.mostShorted.symbol} (${summary.mostShorted.shortPct.toFixed(2)}%)`
        : "Unavailable"
    }`,
    `- **Holdings with Rising Shorts (>= +0.25pp / 30d):** ${summary.risingShortHoldings.length}`,
    ``,
    `## Position Breakdown`,
    `| Ticker | Shares | Short % | 30d Change | Research Link |`,
    `| --- | ---: | ---: | ---: | --- |`,
    ...holdings.map((h) => {
      const shortStr = h.shortPct !== null ? `${h.shortPct.toFixed(2)}%` : "Unavailable";
      const deltaStr =
        h.change30dPp !== null
          ? `${h.change30dPp >= 0 ? "+" : ""}${h.change30dPp.toFixed(2)}pp`
          : "Unavailable";
      return `| ${h.symbol} | ${h.shares.toLocaleString("en-AU")} | ${shortStr} | ${deltaStr} | https://shorted.com.au/shorts/${h.symbol} |`;
    }),
    ...activityLines,
    ``,
    `---`,
    `Data sourced from ASIC Daily Short Position Reports (T+4 delay). Informational research only; not financial advice.`,
  ];

  return lines.join("\n");
}
