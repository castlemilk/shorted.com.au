import type {
  OwnershipActivityPage,
  OwnershipFlowsPage,
  OwnershipMapPage,
} from "~/app/actions/ownershipDesk";
import { HEAT_PANE_WEEKS, weekList } from "./movement-heatmap-static";

/**
 * Rounds an SVG coordinate or dimension to 1 decimal place (0.1 viewBox unit),
 * avoiding "-0" and trimming noisy floating-point tails from treemap/sankey layouts.
 */
export function roundSvg(value: number): number {
  if (!Number.isFinite(value)) return value;
  const rounded = Math.round(value * 10) / 10;
  return rounded === 0 ? 0 : rounded;
}

/**
 * Rounds floating-point numbers with 2+ decimal places inside an SVG path `d` string
 * to 1 decimal place (e.g. d3-sankey cubic Bezier coordinates).
 */
export function roundSvgPath(path: string): string {
  return path.replace(/\d+\.\d{2,}/g, (match) => {
    const rounded = roundSvg(Number(match));
    return String(rounded);
  });
}

/**
 * Rounds finite numbers to a fixed decimal precision, stripping IEEE-754 float32
 * representation tails (e.g. `19.433600000000002` -> `19.4336`) without affecting display.
 */
export function roundMetric(value: number, decimals: number): number;
export function roundMetric(value: number | null, decimals: number): number | null;
export function roundMetric(value: number | null, decimals: number): number | null {
  if (value === null || !Number.isFinite(value)) return value;
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;
  return rounded === 0 ? 0 : rounded;
}

/**
 * Prepares an OwnershipMapPage for RSC -> client serialization by trimming noisy float
 * tails on numeric metrics (all UI formatters render at most 2 decimal places).
 */
export function trimMapForClient(page: OwnershipMapPage): OwnershipMapPage {
  if (!page.ok || page.stocks.length === 0) return page;
  return {
    ...page,
    stocks: page.stocks.map((stock) => ({
      ...stock,
      marketCap: stock.marketCap === undefined ? stock.marketCap : roundMetric(stock.marketCap, 2),
      disclosedPct: roundMetric(stock.disclosedPct, 4),
      institutionalPct: roundMetric(stock.institutionalPct, 4),
      hedgePct: roundMetric(stock.hedgePct, 4),
      indexPct: stock.indexPct === undefined ? stock.indexPct : roundMetric(stock.indexPct, 4),
      shortPct: stock.shortPct === undefined ? stock.shortPct : roundMetric(stock.shortPct, 4),
      flowPp: stock.flowPp === undefined ? stock.flowPp : roundMetric(stock.flowPp, 4),
      fundValueAud: stock.fundValueAud === undefined ? stock.fundValueAud : roundMetric(stock.fundValueAud, 2),
      fundFlowAud: stock.fundFlowAud === undefined ? stock.fundFlowAud : roundMetric(stock.fundFlowAud, 2),
      fundChangePct: stock.fundChangePct === undefined ? stock.fundChangePct : roundMetric(stock.fundChangePct, 4),
    })),
  };
}

/**
 * Prepares an OwnershipFlowsPage for the OwnershipFlows client island:
 * - Strips `topHolders` (only read server-side by the sector inspector, never by OwnershipFlows).
 * - Rounds noisy AUD / percentage floats.
 * - When `compact` is true (the /ownership hub pane, which is positions-only), drops `changes`.
 */
export function trimFlowsForClient(
  page: OwnershipFlowsPage,
  { compact = false }: { compact?: boolean } = {},
): OwnershipFlowsPage {
  if (!page.ok) return page;
  return {
    ...page,
    positions: page.positions.map((row) => ({
      ...row,
      exposureAud: row.exposureAud === undefined ? row.exposureAud : roundMetric(row.exposureAud, 2),
      largestPct: row.largestPct === undefined ? row.largestPct : roundMetric(row.largestPct, 4),
      topHolders: [],
    })),
    changes: compact
      ? []
      : page.changes.map((row) => ({
          ...row,
          exposureAud: row.exposureAud === undefined ? row.exposureAud : roundMetric(row.exposureAud, 2),
        })),
  };
}

/**
 * Prepares an OwnershipActivityPage for the MovementHeatmap client island:
 * - Drops all-zero notice rows (both `heatRows` and `weekTotals` ignore them).
 * - Drops `largestMoves` (rendered by the server-side Inspector prop, never by MovementHeatmap).
 * - Rounds `netPp` float tails.
 * - When `compact` is true (/ownership hub pane), retains only the newest `HEAT_PANE_WEEKS` weeks.
 */
export function trimActivityForClient(
  page: OwnershipActivityPage,
  { compact = false }: { compact?: boolean } = {},
): OwnershipActivityPage {
  if (!page.ok) return page;
  let fromWeek = page.fromWeek;
  let keptWeeks: ReadonlySet<string> | null = null;
  if (compact) {
    const allWeeks = weekList(page.fromWeek, page.toWeek);
    if (allWeeks.length > HEAT_PANE_WEEKS) {
      const slice = allWeeks.slice(-HEAT_PANE_WEEKS);
      fromWeek = slice[0]!;
      keptWeeks = new Set(slice);
    }
  }
  const rows = page.rows
    .filter((row) => {
      if (keptWeeks !== null && !keptWeeks.has(row.weekStart)) return false;
      return row.became + row.increased + row.decreased + row.changed + row.ceased + row.nz > 0;
    })
    .map((row) => ({
      ...row,
      netPp: row.netPp === undefined ? row.netPp : roundMetric(row.netPp, 4),
    }));
  return {
    ...page,
    fromWeek,
    rows,
    largestMoves: [],
  };
}
