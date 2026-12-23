/**
 * The industry treemap's groups. Pure.
 */
import { createSlug } from "~/@/lib/industry-slug";
import { isPlaceholderIndustrySlug } from "~/@/lib/industry-placeholder";
import type { ShortPeriod, ShortRow, ShortRowGroup } from "~/@/lib/shorts/rows";
import type { HomeTreemapPeriod } from "./model";

/** `/industry/<slug>` for an industry name, or null when it has no page. */
export function industryHref(name: string): string | null {
  const slug = createSlug(name);
  return isPlaceholderIndustrySlug(slug) ? null : `/industry/${slug}`;
}

/**
 * Rows grouped by industry: groups by their total short interest, largest
 * first (name order on a tie); rows keep the order they came in. A row with no
 * industry is left out and counted in `ungrouped`. Rows carry no series (the
 * treemap draws none).
 */
export function groupByIndustry(rows: readonly ShortRow[]): {
  groups: ShortRowGroup[];
  ungrouped: number;
} {
  const groups = new Map<string, ShortRowGroup>();
  let ungrouped = 0;
  for (const row of rows) {
    const name = row.industry?.trim();
    if (!name) {
      ungrouped += 1;
      continue;
    }
    let group = groups.get(name);
    if (!group) {
      group = { name, href: industryHref(name), rows: [] };
      groups.set(name, group);
    }
    group.rows.push({ ...row, series: null });
  }
  const total = (group: ShortRowGroup) => group.rows.reduce((sum, row) => sum + row.si, 0);
  const ordered = [...groups.values()].sort(
    (a, b) => total(b) - total(a) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  );
  return { groups: ordered, ungrouped };
}

/** One treemap period from rows whose `change` is that period's. */
export function treemapPeriod(
  period: ShortPeriod,
  rows: readonly ShortRow[],
  from: string,
  to: string,
): HomeTreemapPeriod {
  const { groups, ungrouped } = groupByIndustry(rows);
  return {
    period,
    from,
    to,
    groups,
    drawn: rows.length - ungrouped,
    ungrouped,
  };
}
