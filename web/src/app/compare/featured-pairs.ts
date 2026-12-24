import { industryLabel } from "~/@/lib/industry-placeholder";
import { siteConfig } from "~/@/config/site";
import { getTopShortsData } from "~/app/actions/getTopShorts";

export interface FeaturedPair {
  slug: string;
  a: string;
  b: string;
  industry: string;
}

/**
 * Generate the featured pair list deterministically from the top-shorted
 * stocks. We intersect the top-20 by short interest % and pick pairs
 * from the same industry where possible, then pad with cross-industry
 * pairs from the same top-20. This produces a stable, non-thin set of
 * comparison links for crawlers.
 */
export async function buildFeaturedPairs(): Promise<FeaturedPair[]> {
  try {
    const data = await getTopShortsData("1m", 30, 0);
    const top = (data?.timeSeries ?? [])
      .map((ts) => ({
        code: ts.productCode,
        industry: industryLabel((ts as { industry?: string }).industry),
      }))
      .filter((s) => !!s.code);

    const pairs: FeaturedPair[] = [];
    const seen = new Set<string>();

    // Same-industry pairs first (naturally comparable).
    for (let i = 0; i < top.length; i++) {
      for (let j = i + 1; j < top.length; j++) {
        const a = top[i]!;
        const b = top[j]!;
        if (!a.industry || a.industry !== b.industry) continue;
        const [lo, hi] = a.code < b.code ? [a.code, b.code] : [b.code, a.code];
        const slug = `${lo}-vs-${hi}`;
        if (seen.has(slug)) continue;
        seen.add(slug);
        pairs.push({ slug, a: lo, b: hi, industry: a.industry });
        if (pairs.length >= 30) return pairs;
      }
    }

    // Pad with cross-industry pairs from top of list.
    for (let i = 0; i < top.length && pairs.length < 30; i++) {
      for (let j = i + 1; j < top.length && pairs.length < 30; j++) {
        const a = top[i]!;
        const b = top[j]!;
        const [lo, hi] = a.code < b.code ? [a.code, b.code] : [b.code, a.code];
        const slug = `${lo}-vs-${hi}`;
        if (seen.has(slug)) continue;
        seen.add(slug);
        pairs.push({ slug, a: lo, b: hi, industry: "" });
      }
    }
    return pairs;
  } catch {
    return [];
  }
}

export function pairCollection(pairs: readonly FeaturedPair[]) {
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "ASX Stock Short Interest Comparisons",
    url: `${siteConfig.url}/compare`,
    description:
      "Side-by-side short interest comparisons for ASX-listed stocks, built from ASIC short position reports.",
    isPartOf: {
      "@type": "WebSite",
      name: siteConfig.name,
      url: siteConfig.url,
    },
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: pairs.length,
      itemListElement: pairs.slice(0, 30).map((p, i) => ({
        "@type": "ListItem",
        position: i + 1,
        url: `${siteConfig.url}/compare/${p.slug}`,
        name: `${p.a} vs ${p.b}`,
      })),
    },
  };
}
