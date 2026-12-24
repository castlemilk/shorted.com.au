import type { StrategyCardProps } from "~/@/components/picks/strategy-card";
import type { StrategyDef } from "~/@/lib/strategies/types";

/** Shorted's own strategy, which leads the page. */
export const OWN_STRATEGY = "crowded-short-breakout";

/** A strategy on `/strategies` in the uplift: the current page's row, and how it trades. */
export interface StrategyTile extends StrategyCardProps {
  /** `Days to weeks`. Empty when the API gave none. */
  hold: string;
  /** 0 when the rules could not be read. */
  rules: number;
}

/** The page's own strategy first and apart, the others in the registry's order. */
export function strategyTiles(
  cards: readonly StrategyCardProps[],
  definitions: readonly (StrategyDef | null | undefined)[],
): { own: StrategyTile | undefined; others: StrategyTile[] } {
  const bySlug = new Map(definitions.flatMap((def) => (def ? [[def.id, def] as const] : [])));
  const tiles = cards.map((card) => {
    const def = bySlug.get(card.slug);
    return {
      ...card,
      hold: def?.metadata?.holdingPeriod ?? "",
      rules: def?.rules.length ?? 0,
    };
  });
  return {
    own: tiles.find(({ slug }) => slug === OWN_STRATEGY),
    others: tiles.filter(({ slug }) => slug !== OWN_STRATEGY),
  };
}

/** `Hold for days to weeks. 6 rules.`, with only what is known. */
export function strategyTerms({ hold, rules }: Pick<StrategyTile, "hold" | "rules">): string {
  return [
    hold && `Hold for ${hold.toLowerCase()}.`,
    rules > 0 && `${rules} ${rules === 1 ? "rule" : "rules"}.`,
  ]
    .filter(Boolean)
    .join(" ");
}
