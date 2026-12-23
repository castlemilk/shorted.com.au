// What a strategy's Overview draws, from its two reads. Pure, so both drawings of
// /strategies/[strategy] (the current one and the uplift's) follow one set of rules.
import type { PicksFilterViewProps } from "~/@/components/picks/picks-filter-view";
import type { RuleColumn } from "~/@/components/picks/picks-table";
import { siteConfig } from "~/@/config/site";
import { fundamentalsHeld } from "./coverage";
import { firstNonEmpty, formatPrice } from "./format";
import type { StrategyEvidenceListView, StrategyEvidenceView } from "./map-backtest";
import type { StrategySeo } from "./registry";
import { STATUS_LABELS, shortlistRows, statusCountsOf } from "./shortlist";
import { strategyTabHref } from "./strategy-tabs";
import type { StrategyDef, StrategyPicksResult } from "./types";

export interface StrategyProfile {
  strategy: StrategyDef | null;
  strategyName: string;
  evidence: StrategyEvidenceView | null;
  rules: RuleColumn[];
  /** The props of the ranked picks, whose rows are the shortlist only. */
  filterProps: Omit<PicksFilterViewProps, "status"> &
    Required<Pick<PicksFilterViewProps, "counts">>;
  /** The structured data's list: the same rows. */
  listed: { name: string; url: string; description: string }[];
}

export function strategyProfile(
  seo: StrategySeo,
  data: StrategyPicksResult | null,
  evidenceList: StrategyEvidenceListView | null,
): StrategyProfile {
  const strategy = data?.strategy ?? null;
  const rows = data?.picks ?? [];
  const rules: RuleColumn[] = (strategy?.rules ?? []).map((rule) => ({
    id: rule.id,
    title: rule.title,
    core: rule.core,
  }));
  const strategyName = firstNonEmpty(strategy?.name, seo.label);
  // The shortlist is what the HTML and the island's props carry, so it is
  // bounded (SHORTLIST_MAX_ROWS) and the island gets the status counts over
  // every ranked row instead of the rows themselves. The ItemList names the
  // same rows, so it is the shortlist too.
  const shortlist = shortlistRows(rows);
  const counts = statusCountsOf({
    picks: rows,
    totalCount: data?.totalCount ?? 0,
    statusCounts: data?.statusCounts,
  });
  return {
    strategy,
    strategyName,
    evidence: evidenceList?.strategies.find((s) => s.strategyId === seo.slug) ?? null,
    rules,
    filterProps: {
      rows: shortlist,
      counts,
      totalCount: data?.totalCount ?? 0,
      rules,
      basePath: `/strategies/${seo.slug}`,
      signalsHref: strategyTabHref(seo.slug, "signals"),
      caption: `${seo.h1}: ranked ASX picks`,
      showFundamentals: data
        ? fundamentalsHeld(data.fundamentalsRowsCount, data.fundamentalsCoverageCount)
        : false,
    },
    listed: shortlist.map((row) => ({
      name: `${row.code} - ${row.name || row.code}`,
      url: `${siteConfig.url}/shorts/${row.code}`,
      description: [
        `${STATUS_LABELS[row.status]} under ${strategyName}`,
        `score ${Math.round(row.score)} of 100`,
        row.close !== null ? `close ${formatPrice(row.close)}` : null,
      ]
        .filter(Boolean)
        .join(", "),
    })),
  };
}
