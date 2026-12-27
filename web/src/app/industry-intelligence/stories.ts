import {
  buildIndustryCrowdingSeries,
  buildIndustryIntelligenceStories,
  type IndustryCrowdingSeries,
  type IndustryEvidenceEntityTotalInput,
  type IndustryEvidenceRecordInput,
  type IndustryEvidenceSourceInput,
  type IndustryEvidenceTimeBucketInput,
  type IndustrySummary,
  type IndustryStockInput,
} from "~/@/lib/industry-intelligence";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { createSlug } from "~/@/lib/industry-slug";
import {
  getIndustryData,
  getIndustryStocks,
} from "~/app/actions/industry/getIndustryData";
import { getVerifiedCompanyLogoUrls } from "~/app/actions/company-logo-availability";
import { getIndustryIntelligenceSnapshot } from "~/app/actions/getIndustryIntelligence";
import { getTopShortsByCodes, getTopShortsSummary } from "~/app/actions/getTopShorts";
import {
  buildApiUrl,
  getServerShortsApiUrl,
  serverFetchWithUserAgent,
} from "~/app/actions/config";

type IndustryEvidenceBundle = {
  sources: IndustryEvidenceSourceInput[];
  records: IndustryEvidenceRecordInput[];
  timeBuckets: IndustryEvidenceTimeBucketInput[];
  entityTotals: IndustryEvidenceEntityTotalInput[];
};

type TopShortsStock = NonNullable<
  Awaited<ReturnType<typeof getTopShortsSummary>>
>["timeSeries"][number];

function industryNameForStock(
  stock: TopShortsStock,
  industryByCode?: Map<string, string>,
): string {
  // Points-mode GetTopShorts responses never carry the industry field, so
  // prefer the summary-mode lookup map when the caller provides one.
  return (
    industryLabel(
      industryByCode?.get(stock.productCode.toUpperCase()) ?? stock.industry,
    ) || "Other"
  );
}

// Fallback industry lookup for when getIndustryData() returns empty: a
// summary-mode GetTopShorts (mv_top_shorts) DOES carry industry per stock.
// Without this map the fallback grouping below put every stock in "Other"
// (the July 2026 /industry-intelligence regression). ISR-safe cache mode is
// required — a no-store POST throws inside this revalidate-cached route.
async function fetchIndustryByCode(): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  try {
    const resp = await serverFetchWithUserAgent(
      buildApiUrl(
        getServerShortsApiUrl(),
        "/shorts.v1alpha1.ShortedStocksService/GetTopShorts",
      ),
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Connect-Protocol-Version": "1",
        },
        body: JSON.stringify({
          period: "1y",
          limit: 1000,
          offset: 0,
          summaryOnly: true,
        }),
        next: { revalidate: 1800 },
      },
    );
    if (resp.ok) {
      const data = (await resp.json()) as {
        timeSeries?: Array<{ productCode?: string; industry?: string }>;
      };
      for (const ts of data.timeSeries ?? []) {
        if (ts.productCode && ts.industry) {
          map.set(ts.productCode.toUpperCase(), ts.industry);
        }
      }
    }
  } catch (error) {
    console.warn("IndustryIntelligencePage: industry lookup failed:", error);
  }
  return map;
}

function buildIndustryDataFromTopShorts(
  stocks: TopShortsStock[],
  industryByCode: Map<string, string>,
): IndustrySummary[] {
  const grouped = new Map<
    string,
    {
      stocks: TopShortsStock[];
      totalShortPercent: number;
    }
  >();

  for (const stock of stocks) {
    const industry = industryNameForStock(stock, industryByCode);
    const group = grouped.get(industry) ?? {
      stocks: [],
      totalShortPercent: 0,
    };
    group.stocks.push(stock);
    group.totalShortPercent += stock.latestShortPosition;
    grouped.set(industry, group);
  }

  return Array.from(grouped.entries())
    .map(([name, group]) => {
      const sortedStocks = [...group.stocks].sort(
        (a, b) => b.latestShortPosition - a.latestShortPosition,
      );
      const topStock = sortedStocks[0];

      return {
        name,
        slug: createSlug(name),
        stockCount: sortedStocks.length,
        avgShortPercent:
          sortedStocks.length > 0
            ? group.totalShortPercent / sortedStocks.length
            : 0,
        totalShortPercent: group.totalShortPercent,
        topStock: topStock
          ? {
              code: topStock.productCode,
              name: topStock.name,
              shortPercent: topStock.latestShortPosition,
            }
          : null,
      };
    })
    .sort((a, b) => b.stockCount - a.stockCount);
}

function buildIndustryStocksFromTopShorts(
  stocks: TopShortsStock[],
  industrySlug: string,
  industryByCode: Map<string, string>,
): IndustryStockInput[] {
  return stocks
    .filter(
      (stock) =>
        createSlug(industryNameForStock(stock, industryByCode)) ===
        industrySlug,
    )
    .sort((a, b) => b.latestShortPosition - a.latestShortPosition)
    .slice(0, 50)
    .map((stock) => ({
      code: stock.productCode,
      name: stock.name,
      shortPercent: stock.latestShortPosition,
    }));
}

/** Each industry's story: short interest, crowding and evidence. Two waves of reads. */
export async function loadStories() {
  // Deep-link params (?industry=&view=) are applied CLIENT-side after
  // hydration (see IndustryIntelligenceClient): awaiting searchParams here
  // would silently opt the whole route out of ISR and re-run this fan-out on
  // every request.
  const [industries, topShorts] = await Promise.all([
    getIndustryData(),
    // summary_only: names + industry + latest short position for the top 1000,
    // WITHOUT time-series points (~102KB vs ~3.19MB for the full 2y×1000 fetch).
    // The crowding points are fetched separately below, scoped to just the
    // charted constituents — this call no longer carries 45k discarded points.
    getTopShortsSummary("2y", 1000).catch((error) => {
      console.warn(
        "IndustryIntelligencePage: top-shorts name enrichment failed:",
        error,
      );
      return null;
    }),
  ]);
  const topShortStocks = topShorts?.timeSeries ?? [];
  const stockNameByCode = new Map(
    topShortStocks
      .map(
        (stock) =>
          [stock.productCode.toUpperCase(), stock.name.trim()] as const,
      )
      .filter(([code, name]) => code.length > 0 && name.length > 0),
  );
  // Fallback path: only consulted when getIndustryData() came back empty.
  // The lookup map is required because points-mode responses lack industry.
  const industryByCode =
    industries.length > 0 ? new Map<string, string>() : await fetchIndustryByCode();
  const industrySource =
    industries.length > 0
      ? industries
      : buildIndustryDataFromTopShorts(topShortStocks, industryByCode);
  const selectedIndustries = industrySource.slice(0, 8);
  // Evidence snapshots only need industry NAMES — start them now, in
  // parallel with the per-industry stock fetches, instead of gating them
  // behind that whole phase (each serialized phase is seconds on a cold
  // backend).
  const intelligencePromise = Promise.all(
    selectedIndustries.map(async (industry) => {
      const result = await getIndustryIntelligenceSnapshot(industry.name, 50);
      return [industry.slug, result] as const;
    }),
  );
  const stockResults = await Promise.all(
    selectedIndustries.map(async (industry) => {
      const result = await getIndustryStocks(industry.slug);
      return [
        industry.slug,
        result.stocks.length > 0
          ? result.stocks
          : buildIndustryStocksFromTopShorts(
              topShortStocks,
              industry.slug,
              industryByCode,
            ),
      ] as const;
    }),
  );
  const storyStockCodes = stockResults.flatMap(([, stocks]) =>
    stocks.slice(0, 10).map((stock) => stock.code.toUpperCase()),
  );
  // Every charted crowding constituent (all industries × their stocks). The
  // points fetch is scoped to just these codes instead of pulling all ~1000
  // top-shorts stocks' series (~1.6MB vs ~3.19MB), and runs in parallel with
  // the logo + evidence fan-out rather than blocking wave 1.
  const constituentCodes = Array.from(
    new Set(
      stockResults.flatMap(([, stocks]) =>
        stocks.map((stock) => stock.code.toUpperCase()),
      ),
    ),
  );
  const [logoUrlByCode, intelligenceResults, crowdingPoints] = await Promise.all([
    getVerifiedCompanyLogoUrls(storyStockCodes),
    intelligencePromise,
    getTopShortsByCodes("2y", constituentCodes).catch((error) => {
      console.warn(
        "IndustryIntelligencePage: crowding points fetch failed:",
        error,
      );
      return null;
    }),
  ]);
  const crowdingStocks = crowdingPoints?.timeSeries ?? [];
  const stocksByIndustry = stockResults.reduce<
    Record<string, IndustryStockInput[]>
  >((acc, [slug, stocks]) => {
    acc[slug] = stocks.map((stock) => {
      const code = stock.code.toUpperCase();
      const enrichedName = stockNameByCode.get(code);

      return {
        ...stock,
        logoUrl: logoUrlByCode.get(code) ?? null,
        name:
          enrichedName && enrichedName.toUpperCase() !== code
            ? enrichedName
            : stock.name,
      };
    });
    return acc;
  }, {});
  const evidenceByIndustry = intelligenceResults.reduce<
    Record<string, IndustryEvidenceBundle>
  >((acc, [slug, snapshot]) => {
    if (!snapshot) return acc;
    acc[slug] = snapshot;
    return acc;
  }, {});
  // Crowding constituents come from the page's own industry->stocks mapping
  // (the treemap join); their per-stock points come from the code-scoped
  // GetTopShorts fetch above (points-mode responses never carry the industry).
  const pointsByCode = new Map(
    crowdingStocks.map((stock) => [
      stock.productCode.toUpperCase(),
      (stock.points ?? [])
        .map((point) => ({
          date: timestampToIsoDate(point.timestamp),
          value: point.shortPosition,
        }))
        .filter((point) => point.date !== ""),
    ]),
  );
  // The newest report among the figures. Never today: ASIC publishes four trading days later.
  const asAt =
    [...pointsByCode.values()]
      .flatMap((points) => points.at(-1)?.date ?? [])
      .sort()
      .at(-1) ?? null;
  for (const stocks of Object.values(stocksByIndustry)) {
    for (const stock of stocks) {
      stock.change = threeMonthChange(pointsByCode.get(stock.code.toUpperCase()), stock.shortPercent);
    }
  }
  const crowdingByIndustry = selectedIndustries.reduce<
    Record<string, IndustryCrowdingSeries | null>
  >((acc, industry) => {
    const stocks = (stocksByIndustry[industry.slug] ?? [])
      .map((stock) => ({
        code: stock.code.toUpperCase(),
        points: pointsByCode.get(stock.code.toUpperCase()) ?? [],
      }))
      .filter((stock) => stock.points.length > 0);
    acc[industry.slug] = buildIndustryCrowdingSeries(stocks);
    return acc;
  }, {});
  return buildIndustryIntelligenceStories({
    industries: selectedIndustries,
    stocksByIndustry,
    asAt,
    evidenceByIndustry,
    crowdingByIndustry,
  });
}

/** The change since the first report of the three months to the newest, or undefined without one. */
export function threeMonthChange(
  points: ReadonlyArray<{ date: string; value: number }> | undefined,
  latest: number,
): number | undefined {
  const newest = points?.at(-1);
  if (!newest) return undefined;
  const from = new Date(newest.date);
  from.setUTCMonth(from.getUTCMonth() - 3);
  const first = points!.find(({ date }) => date >= from.toISOString().slice(0, 10))!;
  return first === newest ? undefined : latest - first.value;
}

/**
 * Time-series points arrive as ISO strings from the edge-read JSON path and as
 * protobuf Timestamp objects from the Connect fallback — normalise both.
 */
function timestampToIsoDate(timestamp: unknown): string {
  if (typeof timestamp === "string") return timestamp.slice(0, 10);
  if (
    timestamp &&
    typeof timestamp === "object" &&
    "seconds" in timestamp &&
    timestamp.seconds != null
  ) {
    const seconds = Number((timestamp as { seconds: unknown }).seconds);
    if (Number.isFinite(seconds) && seconds > 0) {
      return new Date(seconds * 1000).toISOString().slice(0, 10);
    }
  }
  return "";
}
