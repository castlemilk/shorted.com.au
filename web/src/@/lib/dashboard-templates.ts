import {
  type DashboardVariables,
  type WidgetConfig,
  WidgetType,
} from "~/@/types/dashboard";

export interface DashboardTemplate {
  id: string;
  name: string;
  tagline: string;
  description: string;
  category: "Market" | "Deep Dive" | "Sector" | "Macro";
  defaultVariables?: DashboardVariables;
  widgets: WidgetConfig[];
}

/**
 * Curated starter dashboards using only public read widgets (safe for anonymous
 * visitors on `/templates` and 1-click cloning into `/dashboards?template=<id>`).
 */
export const STARTER_DASHBOARD_TEMPLATES: readonly DashboardTemplate[] = [
  {
    id: "asx-market-overview",
    name: "ASX Short Market Overview",
    tagline: "Top shorted rankings, sector treemap & multi-stock trend monitor",
    description:
      "Start every trading week with the most shorted ASX stocks alongside industry concentration and a synchronised trend chart.",
    category: "Market",
    defaultVariables: { period: "3m" },
    widgets: [
      {
        id: "tpl-overview-top",
        type: WidgetType.TOP_SHORTS,
        title: "Top Shorted ASX Stocks ($period)",
        dataSource: { endpoint: "/api/shorts/top", refreshInterval: 300 },
        layout: { x: 0, y: 0, w: 5, h: 12, minW: 4, minH: 6 },
        settings: { period: "3m", limit: 15 },
      },
      {
        id: "tpl-overview-treemap",
        type: WidgetType.INDUSTRY_TREEMAP,
        title: "Industry Short Positions ($period)",
        dataSource: {
          endpoint: "/api/shorts/industry-treemap",
          refreshInterval: 300,
        },
        layout: { x: 5, y: 0, w: 7, h: 12, minW: 4, minH: 6 },
        settings: {
          period: "3m",
          viewMode: "CURRENT_CHANGE",
          showSectorGrouping: true,
        },
      },
      {
        id: "tpl-overview-series",
        type: WidgetType.TIME_SERIES_ANALYSIS,
        title: "Crowded Names Short Trend ($period)",
        dataSource: { endpoint: "/api/shorts/timeseries", refreshInterval: 300 },
        layout: { x: 0, y: 12, w: 12, h: 10, minW: 6, minH: 6 },
        settings: {
          stocks: ["BOE", "PLS", "DRO", "PDN"],
          analysisType: "comparison",
          period: "3m",
        },
      },
    ],
  },
  {
    id: "single-stock-deep-dive",
    name: "Single-Stock Deep Dive",
    tagline: "Variable-driven $ticker desk: price vs shorts, trend & peers",
    description:
      "Switch the global $ticker variable once to update the dual-axis chart, short-interest trajectory, and correlation panel simultaneously.",
    category: "Deep Dive",
    defaultVariables: { ticker: "PLS", period: "6m" },
    widgets: [
      {
        id: "tpl-deep-chart",
        type: WidgetType.STOCK_CHART,
        title: "$ticker Price & Short Interest ($period)",
        dataSource: { endpoint: "/api/shorts/timeseries", refreshInterval: 300 },
        layout: { x: 0, y: 0, w: 8, h: 11, minW: 5, minH: 6 },
        settings: {
          stocks: ["$ticker"],
          period: "6m",
          viewMode: "absolute",
          dataTypes: ["shorts", "market"],
          indicators: [],
          stockShortsVisibility: {},
          followDashboardTicker: true,
        },
      },
      {
        id: "tpl-deep-top",
        type: WidgetType.TOP_SHORTS,
        title: "Market Short Leaders ($period)",
        dataSource: { endpoint: "/api/shorts/top", refreshInterval: 300 },
        layout: { x: 8, y: 0, w: 4, h: 11, minW: 4, minH: 6 },
        settings: { period: "6m", limit: 10 },
      },
      {
        id: "tpl-deep-series",
        type: WidgetType.TIME_SERIES_ANALYSIS,
        title: "$ticker vs Major ASX Benchmarks ($period)",
        dataSource: { endpoint: "/api/shorts/timeseries", refreshInterval: 300 },
        layout: { x: 0, y: 11, w: 12, h: 10, minW: 6, minH: 6 },
        settings: {
          stocks: ["$ticker", "BHP", "CBA"],
          analysisType: "comparison",
          period: "6m",
        },
      },
    ],
  },
  {
    id: "resources-squeeze-desk",
    name: "Lithium & Uranium Squeeze Desk",
    tagline: "Track Australia's most crowded commodity short trades",
    description:
      "Monitor lithium and uranium short positions side by side with synchronized crosshairs across charts and sector correlation.",
    category: "Sector",
    defaultVariables: { period: "6m" },
    widgets: [
      {
        id: "tpl-res-lithium",
        type: WidgetType.STOCK_CHART,
        title: "Lithium Producers Short Interest ($period)",
        dataSource: { endpoint: "/api/shorts/timeseries", refreshInterval: 300 },
        layout: { x: 0, y: 0, w: 6, h: 11, minW: 4, minH: 6 },
        settings: {
          stocks: ["PLS", "MIN", "LTR", "IGO"],
          period: "6m",
          viewMode: "absolute",
          dataTypes: ["shorts"],
          indicators: [],
          stockShortsVisibility: {},
        },
      },
      {
        id: "tpl-res-uranium",
        type: WidgetType.STOCK_CHART,
        title: "Uranium Restarts Short Interest ($period)",
        dataSource: { endpoint: "/api/shorts/timeseries", refreshInterval: 300 },
        layout: { x: 6, y: 0, w: 6, h: 11, minW: 4, minH: 6 },
        settings: {
          stocks: ["BOE", "PDN", "DYL", "LOT"],
          period: "6m",
          viewMode: "absolute",
          dataTypes: ["shorts"],
          indicators: [],
          stockShortsVisibility: {},
        },
      },
      {
        id: "tpl-res-corr",
        type: WidgetType.CORRELATION_MATRIX,
        title: "Battery & Uranium Short Correlation ($period)",
        dataSource: { endpoint: "/api/shorts/correlation", refreshInterval: 600 },
        layout: { x: 0, y: 11, w: 12, h: 10, minW: 5, minH: 6 },
        settings: {
          stocks: ["PLS", "MIN", "LTR", "BOE", "PDN", "LOT"],
          period: "6m",
        },
      },
    ],
  },
  {
    id: "big-four-banks-monitor",
    name: "Big 4 Banks Short & Macro Desk",
    tagline: "CBA, NAB, Westpac & ANZ short positioning with sector context",
    description:
      "Track institutional positioning across Australia's major lenders alongside regional banks and market-wide sector performance.",
    category: "Macro",
    defaultVariables: { period: "1y" },
    widgets: [
      {
        id: "tpl-banks-chart",
        type: WidgetType.STOCK_CHART,
        title: "Big 4 Banks Short Interest ($period)",
        dataSource: { endpoint: "/api/shorts/timeseries", refreshInterval: 300 },
        layout: { x: 0, y: 0, w: 7, h: 11, minW: 5, minH: 6 },
        settings: {
          stocks: ["CBA", "NAB", "WBC", "ANZ"],
          period: "1y",
          viewMode: "absolute",
          dataTypes: ["shorts"],
          indicators: [],
          stockShortsVisibility: {},
        },
      },
      {
        id: "tpl-banks-sector",
        type: WidgetType.SECTOR_PERFORMANCE,
        title: "ASX Sector Short Breakdown",
        dataSource: { endpoint: "/api/shorts/sector", refreshInterval: 600 },
        layout: { x: 7, y: 0, w: 5, h: 11, minW: 4, minH: 6 },
        settings: { period: "3m", displayType: "bar" },
      },
      {
        id: "tpl-banks-regionals",
        type: WidgetType.TIME_SERIES_ANALYSIS,
        title: "Regional Lenders Short Trend ($period)",
        dataSource: { endpoint: "/api/shorts/timeseries", refreshInterval: 300 },
        layout: { x: 0, y: 11, w: 12, h: 9, minW: 6, minH: 6 },
        settings: {
          stocks: ["BOQ", "BEN", "JDO"],
          analysisType: "comparison",
          period: "1y",
        },
      },
    ],
  },
  {
    id: "asx-retail-rba-desk",
    name: "ASX Retail & RBA Sensitivity Desk",
    tagline: "Discretionary retail short crowding (JBH, HVN, SUL, DMP, FLT)",
    description:
      "Monitor hedge-fund positioning across consumer discretionary names most exposed to RBA rate expectations and household spending data.",
    category: "Sector",
    defaultVariables: { period: "6m" },
    widgets: [
      {
        id: "tpl-retail-chart",
        type: WidgetType.STOCK_CHART,
        title: "ASX Retail Short Positioning ($period)",
        dataSource: { endpoint: "/api/shorts/timeseries", refreshInterval: 300 },
        layout: { x: 0, y: 0, w: 7, h: 11, minW: 5, minH: 6 },
        settings: {
          stocks: ["JBH", "HVN", "SUL", "DMP", "FLT"],
          period: "6m",
          viewMode: "absolute",
          dataTypes: ["shorts"],
          indicators: [],
          stockShortsVisibility: {},
        },
      },
      {
        id: "tpl-retail-treemap",
        type: WidgetType.INDUSTRY_TREEMAP,
        title: "Consumer & Sector Crowding ($period)",
        dataSource: {
          endpoint: "/api/shorts/industry-treemap",
          refreshInterval: 300,
        },
        layout: { x: 7, y: 0, w: 5, h: 11, minW: 4, minH: 6 },
        settings: {
          period: "6m",
          viewMode: "CURRENT_CHANGE",
          showSectorGrouping: true,
        },
      },
    ],
  },
  {
    id: "asx-uranium-energy-desk",
    name: "Uranium & Energy Crowding Monitor",
    tagline: "PDN, BOE, DYL & LOT short-interest buildup and unwind tracking",
    description:
      "Follow high-beta ASX uranium producers and developers where elevated short interest frequently collides with spot-price catalysts.",
    category: "Sector",
    defaultVariables: { period: "6m" },
    widgets: [
      {
        id: "tpl-uranium-chart",
        type: WidgetType.STOCK_CHART,
        title: "ASX Uranium Short Interest ($period)",
        dataSource: { endpoint: "/api/shorts/timeseries", refreshInterval: 300 },
        layout: { x: 0, y: 0, w: 7, h: 11, minW: 5, minH: 6 },
        settings: {
          stocks: ["PDN", "BOE", "DYL", "LOT"],
          period: "6m",
          viewMode: "absolute",
          dataTypes: ["shorts"],
          indicators: [],
          stockShortsVisibility: {},
        },
      },
      {
        id: "tpl-uranium-top",
        type: WidgetType.TOP_SHORTS,
        title: "Top Shorted ASX Names ($period)",
        dataSource: { endpoint: "/api/shorts/top", refreshInterval: 300 },
        layout: { x: 7, y: 0, w: 5, h: 11, minW: 4, minH: 6 },
        settings: { period: "6m", limit: 12 },
      },
    ],
  },
  {
    id: "asx-squeeze-watch-desk",
    name: "Short-Squeeze & Days-to-Cover Desk",
    tagline: "High Days-to-Cover names with elevated short crowding & insider buys",
    description:
      "Track heavily shorted ASX stocks where thin trading volume stretches Days-to-Cover alongside short-interest trend velocity and market leaders.",
    category: "Market",
    defaultVariables: { period: "6m" },
    widgets: [
      {
        id: "tpl-squeeze-chart",
        type: WidgetType.STOCK_CHART,
        title: "High Days-to-Cover Leaders ($period)",
        dataSource: { endpoint: "/api/shorts/timeseries", refreshInterval: 300 },
        layout: { x: 0, y: 0, w: 8, h: 11, minW: 5, minH: 6 },
        settings: {
          stocks: ["LIC", "MSB", "EDV", "PLS"],
          period: "6m",
          viewMode: "absolute",
          dataTypes: ["shorts", "market"],
          indicators: [],
          stockShortsVisibility: {},
        },
      },
      {
        id: "tpl-squeeze-top",
        type: WidgetType.TOP_SHORTS,
        title: "Most Shorted ASX Stocks ($period)",
        dataSource: { endpoint: "/api/shorts/top", refreshInterval: 300 },
        layout: { x: 8, y: 0, w: 4, h: 11, minW: 4, minH: 6 },
        settings: { period: "6m", limit: 15 },
      },
      {
        id: "tpl-squeeze-treemap",
        type: WidgetType.INDUSTRY_TREEMAP,
        title: "Sector Crowding Heatmap ($period)",
        dataSource: {
          endpoint: "/api/shorts/industry-treemap",
          refreshInterval: 300,
        },
        layout: { x: 0, y: 11, w: 12, h: 10, minW: 6, minH: 6 },
        settings: {
          period: "6m",
          viewMode: "CURRENT_CHANGE",
          showSectorGrouping: true,
        },
      },
    ],
  },
  {
    id: "small-cap-dilution-watch",
    name: "Small-Cap Dilution & Cash Runway Watch",
    tagline: "Monitor heavily shorted explorers & biotechs around capital raisings",
    description:
      "Pair short-interest trajectories with price-sensitive capital raising cycles across small-cap resources and biotech names.",
    category: "Sector",
    defaultVariables: { period: "6m" },
    widgets: [
      {
        id: "tpl-dilution-series",
        type: WidgetType.TIME_SERIES_ANALYSIS,
        title: "Shorted Explorers & Biotechs ($period)",
        dataSource: { endpoint: "/api/shorts/timeseries", refreshInterval: 300 },
        layout: { x: 0, y: 0, w: 8, h: 11, minW: 5, minH: 6 },
        settings: {
          stocks: ["SX2", "MSB", "BOE", "LTR"],
          analysisType: "comparison",
          period: "6m",
        },
      },
      {
        id: "tpl-dilution-top",
        type: WidgetType.TOP_SHORTS,
        title: "Crowded Short Leaders ($period)",
        dataSource: { endpoint: "/api/shorts/top", refreshInterval: 300 },
        layout: { x: 8, y: 0, w: 4, h: 11, minW: 4, minH: 6 },
        settings: { period: "6m", limit: 15 },
      },
    ],
  },
  {
    id: "asx-macro-sector-regime",
    name: "Macro & Sector Rotation Regime",
    tagline: "Cross-sector short concentration across banks, retail, REITs & resources",
    description:
      "Compare short positioning across rate-sensitive ASX sectors alongside a full industry treemap to spot macro regime shifts early.",
    category: "Macro",
    defaultVariables: { period: "1y" },
    widgets: [
      {
        id: "tpl-macro-treemap",
        type: WidgetType.INDUSTRY_TREEMAP,
        title: "ASX Sector Short Concentration ($period)",
        dataSource: {
          endpoint: "/api/shorts/industry-treemap",
          refreshInterval: 300,
        },
        layout: { x: 0, y: 0, w: 7, h: 11, minW: 5, minH: 6 },
        settings: {
          period: "1y",
          viewMode: "CURRENT_CHANGE",
          showSectorGrouping: true,
        },
      },
      {
        id: "tpl-macro-top",
        type: WidgetType.TOP_SHORTS,
        title: "Top Shorted Leaders ($period)",
        dataSource: { endpoint: "/api/shorts/top", refreshInterval: 300 },
        layout: { x: 7, y: 0, w: 5, h: 11, minW: 4, minH: 6 },
        settings: { period: "1y", limit: 15 },
      },
      {
        id: "tpl-macro-series",
        type: WidgetType.TIME_SERIES_ANALYSIS,
        title: "Rate-Sensitive Benchmark Comparison ($period)",
        dataSource: { endpoint: "/api/shorts/timeseries", refreshInterval: 300 },
        layout: { x: 0, y: 11, w: 12, h: 10, minW: 6, minH: 6 },
        settings: {
          stocks: ["CBA", "JBH", "GMG", "BHP", "PLS"],
          analysisType: "comparison",
          period: "1y",
        },
      },
    ],
  },
];

export function getDashboardTemplate(id: string | null | undefined): DashboardTemplate | undefined {
  if (!id) return undefined;
  return STARTER_DASHBOARD_TEMPLATES.find((t) => t.id === id);
}
