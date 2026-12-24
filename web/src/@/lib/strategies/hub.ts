// What the strategies hub draws, from its three reads. Pure, so both drawings of
// /strategies (the current one and the uplift's) follow one set of rules.
import type { StrategyCardProps } from "~/@/components/picks/strategy-card";
import { buildExplorerModel, registryStrategy, type ExplorerModel } from "./explorer";
import { firstNonEmpty } from "./format";
import type { StrategyEvidenceListView } from "./map-backtest";
import { STRATEGIES, STRATEGY_SLUGS } from "./registry";
import { statusCountsOf } from "./shortlist";
import type { StrategiesResult, StrategyPicksResult } from "./types";

/** How many names each row previews. */
const LEADERS_PER_CARD = 3;

function cardFor(
  slug: string,
  picks: StrategyPicksResult | null,
  apiStrategy: { name: string; author: string; tagline: string } | undefined,
): StrategyCardProps {
  const seo = STRATEGIES[slug]!;
  const strategy = picks?.strategy ?? apiStrategy;
  const counts = picks ? statusCountsOf(picks) : null;
  return {
    slug,
    name: firstNonEmpty(strategy?.name, seo.label),
    author: strategy?.author ?? "",
    tagline: firstNonEmpty(strategy?.tagline, seo.dek),
    counts,
    // Exact status_counts describe the whole list, so the tape is drawn over
    // the whole list too; rows-only counts describe just the rows served.
    ranked: picks?.statusCounts ? picks.totalCount : (picks?.picks.length ?? 0),
    leaders: (picks?.picks ?? [])
      .filter((row) => row.status === "triggered" || row.status === "setup")
      .slice(0, LEADERS_PER_CARD)
      .map((row) => ({
        code: row.code,
        name: row.name,
        logoUrl: row.logoUrl,
        status: row.status,
      })),
  };
}

export interface StrategyHub {
  cards: StrategyCardProps[];
  /** The first strategy whose picks were read: the source of the provenance line. */
  provenanceSource: StrategyPicksResult | undefined;
  explorer: ExplorerModel;
}

/** `picks` holds one result per slug, in the order of STRATEGY_SLUGS. */
export function buildStrategyHub({
  list,
  evidence,
  picks,
}: {
  list: StrategiesResult | null;
  evidence: StrategyEvidenceListView | null;
  picks: readonly (StrategyPicksResult | null)[];
}): StrategyHub {
  const apiById = new Map((list?.strategies ?? []).map((s) => [s.id, s]));
  const cards = STRATEGY_SLUGS.map((slug, index) =>
    cardFor(slug, picks[index] ?? null, apiById.get(slug)),
  );
  const provenanceSource = picks.find((result): result is StrategyPicksResult =>
    Boolean(result),
  );
  // A render with no list (the build, an outage) still names every strategy: the
  // registry supplies the names, so the table's rows are never missing from the HTML.
  // The rail's counts and session come from the picks the page already holds; the
  // evidence's own counts are the fallback (explorer.ts).
  const today = Object.fromEntries(
    STRATEGY_SLUGS.map((slug, index) => {
      const result = picks[index] ?? null;
      return [slug, result ? { counts: result.statusCounts ?? null, asOf: result.asOf } : undefined];
    }),
  );
  const explorer = buildExplorerModel({
    strategies: list?.strategies ?? STRATEGY_SLUGS.map(registryStrategy),
    evidence,
    today,
  });
  return { cards, provenanceSource, explorer };
}
