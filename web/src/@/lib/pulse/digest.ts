import {
  findCorporateActionForCode,
  isDeferredSettlementCode,
} from "~/@/lib/shorts/corporate-actions";

export interface DigestMover {
  productCode: string;
  name: string;
  latestShortPosition: number;
  change: number;
}

export interface DigestBattleground {
  code: string;
  name: string;
  shortPct: number;
  shortPctChange4w: number;
  daysToCover: number;
  squeezeScore: number;
}

export interface DigestSector {
  name: string;
  avgShortPercent: number;
  stockCount: number;
}

export interface PulseDigestInput {
  asOfIso?: string | null;
  gainers: readonly DigestMover[];
  losers: readonly DigestMover[];
  battlegrounds: readonly DigestBattleground[];
  sectors: readonly DigestSector[];
}

export interface PulseDigest {
  asOfDate: string;
  topBuilders: DigestMover[];
  topCovering: DigestMover[];
  topSqueeze: DigestBattleground[];
  topSectors: DigestSector[];
  markdownSummary: string;
}

export function buildPulseDigest(input: PulseDigestInput): PulseDigest {
  const asOfDate =
    input.asOfIso && input.asOfIso.length >= 10
      ? input.asOfIso.slice(0, 10)
      : new Date().toISOString().slice(0, 10);

  const isComparable = (code: string) =>
    !isDeferredSettlementCode(code) &&
    findCorporateActionForCode(code, asOfDate) === null;

  const topBuilders = input.gainers
    .filter((m) => isComparable(m.productCode))
    .slice(0, 5);
  const topCovering = input.losers
    .filter((m) => isComparable(m.productCode))
    .slice(0, 5);
  const topSqueeze = input.battlegrounds
    .filter((b) => isComparable(b.code))
    .slice(0, 5);
  const topSectors = [...input.sectors]
    .filter((s) => s.stockCount > 0 && s.avgShortPercent > 0)
    .sort((a, b) => b.avgShortPercent - a.avgShortPercent)
    .slice(0, 5);

  const lines: string[] = [
    `# ASX Short-Squeeze & Flow Digest (ASIC T+4 as of ${asOfDate})`,
    "",
    "## Top Short Building",
    ...(topBuilders.length > 0
      ? topBuilders.map(
          (m) =>
            `- **${m.productCode}** (${m.name}): **${m.latestShortPosition.toFixed(2)}%** (+${m.change.toFixed(2)} pp)`,
        )
      : ["- No comparable short builders recorded for this period."]),
    "",
    "## Top Short Covering",
    ...(topCovering.length > 0
      ? topCovering.map(
          (m) =>
            `- **${m.productCode}** (${m.name}): **${m.latestShortPosition.toFixed(2)}%** (${m.change.toFixed(2)} pp)`,
        )
      : ["- No comparable short covering recorded for this period."]),
    "",
    "## Crowded Squeeze Watch",
    ...(topSqueeze.length > 0
      ? topSqueeze.map(
          (b) =>
            `- **${b.code}** (${b.name}): **${b.shortPct.toFixed(2)}%** short · ${b.daysToCover > 0 ? `${b.daysToCover.toFixed(1)}d DTC` : "DTC N/A"} · Squeeze score ${b.squeezeScore.toFixed(0)}`,
        )
      : ["- No crowded squeeze battlegrounds available."]),
    "",
    "## Most Shorted ASX Sectors",
    ...(topSectors.length > 0
      ? topSectors.map(
          (s) =>
            `- **${s.name}**: ${s.avgShortPercent.toFixed(2)}% average short across ${s.stockCount} stocks`,
        )
      : ["- Sector concentration unavailable."]),
    "",
    "Source: Official ASIC daily short-position reports (T+4) via https://shorted.com.au/pulse/digest. General information only; not financial advice.",
  ];

  return {
    asOfDate,
    topBuilders,
    topCovering,
    topSqueeze,
    topSectors,
    markdownSummary: lines.join("\n"),
  };
}
