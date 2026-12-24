import { industryLabel } from "~/@/lib/industry-placeholder";
import { getIndustryData } from "~/app/actions/industry/getIndustryData";

/**
 * Industry names for the builder's datalist. The feed is cached, and a failed
 * read leaves the list empty rather than failing the page: the server checks
 * the industry on save either way.
 */
export async function loadIndustryNames(): Promise<string[]> {
  try {
    const industries = await getIndustryData();
    const names = new Set<string>();
    for (const industry of industries) {
      const name = industryLabel(industry.name);
      if (name) names.add(name);
    }
    return [...names].sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}
