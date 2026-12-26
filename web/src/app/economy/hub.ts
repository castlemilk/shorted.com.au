import { getEconomicSeries } from "~/app/actions/getEconomy";
import type { GetEconomicSeriesResponse } from "~/gen/shorts/v1alpha1/economy_pb";
import type { EconomyIconName } from "@/components/economy/economy-icon";
import type { EconomySeriesDisplayFormat } from "@/lib/economy/map-metrics";

/** What `/economy` says and reads, for the current page and the uplift's. */

export const URL = "https://shorted.com.au/economy";
export const TITLE = "Australian Economy Snapshot";
export const DESCRIPTION =
  "Live snapshot of the Australian economy with an interactive state map: colour Australia by unemployment, trade or state final demand, then drill into any state — plus the RBA cash rate, inflation and petroleum refining, and the world prices and US rates that drive them: iron ore, coal, gold, LNG, crude, the US Treasury curve and the major currency pairs. ABS, RBA, DCCEEW, World Bank and FRED open data.";

// One RPC call feeds every headline tile. Keys are verified against the
// economic_series catalog — see docs/superpowers/plans/2026-07-21-economy-data-platform.md.
const HEADLINE_KEYS = [
  "rates.cash_rate_target.aus",
  "cpi.annual_change.all_groups.aus",
  "labour.unemployment_rate.total.aus.seasadj",
  "trade.export_value.total.aus",
  "trade.import_value.total.aus",
  "rates.aud_usd.aus",
  "petroleum.sales.diesel_oil_total.aus",
  "commodities.spot_price.gold.world",
  "commodities.crude_oil.brent.eur",
  "rates.treasury_yield.10y.usa",
];

// The tiles read only the newest observation of each series. Uncapped, the
// API sends up to 600 per series: 2,942 observations (153 KB) for these ten
// keys, measured 2026-10-21.
const LATEST_ONLY = 1;

function latest(
  response: GetEconomicSeriesResponse | undefined,
  key: string,
): number | undefined {
  const s = response?.series.find((d) => d.info?.seriesKey === key);
  const obs = s?.observations;
  return obs?.length ? obs[obs.length - 1]!.value : undefined;
}

function latestPeriod(
  response: GetEconomicSeriesResponse | undefined,
  key: string,
): string {
  const s = response?.series.find((d) => d.info?.seriesKey === key);
  const obs = s?.observations;
  const seconds = obs?.length ? obs[obs.length - 1]!.period?.seconds : undefined;
  if (!seconds) return "";
  return new Date(Number(seconds) * 1000).toLocaleDateString("en-AU", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export interface EconomyTile {
  label: string;
  icon: EconomyIconName;
  value: string;
  sub: string;
}

/** The newest reading of each headline series. A series with none is left out. */
export async function loadEconomyTiles(): Promise<EconomyTile[]> {
  const headline = await getEconomicSeries(HEADLINE_KEYS, LATEST_ONLY).catch(
    () => undefined,
  );

  const cashRate = latest(headline, "rates.cash_rate_target.aus");
  const cpiYoy = latest(headline, "cpi.annual_change.all_groups.aus");
  const unemployment = latest(headline, "labour.unemployment_rate.total.aus.seasadj");
  const exportsAud = latest(headline, "trade.export_value.total.aus");
  const importsAud = latest(headline, "trade.import_value.total.aus");
  const audUsd = latest(headline, "rates.aud_usd.aus");
  const dieselSales = latest(headline, "petroleum.sales.diesel_oil_total.aus");
  const gold = latest(headline, "commodities.spot_price.gold.world");
  const brent = latest(headline, "commodities.crude_oil.brent.eur");
  const usTenYear = latest(headline, "rates.treasury_yield.10y.usa");

  const tradeBalance =
    exportsAud !== undefined && importsAud !== undefined
      ? exportsAud - importsAud
      : undefined;

  const tiles: (EconomyTile | false)[] = [
    cashRate !== undefined && {
      label: "RBA cash rate target (monthly average)",
      icon: "cash-rate",
      value: `${cashRate.toFixed(2)}%`,
      sub: `RBA · ${latestPeriod(headline, "rates.cash_rate_target.aus")}`,
    },
    cpiYoy !== undefined && {
      label: "CPI annual change",
      icon: "cpi",
      value: `${cpiYoy.toFixed(1)}%`,
      sub: `ABS monthly CPI indicator · ${latestPeriod(headline, "cpi.annual_change.all_groups.aus")}`,
    },
    unemployment !== undefined && {
      label: "Unemployment rate",
      icon: "unemployment",
      value: `${unemployment.toFixed(1)}%`,
      sub: `ABS, seasonally adjusted · ${latestPeriod(headline, "labour.unemployment_rate.total.aus.seasadj")}`,
    },
    tradeBalance !== undefined && {
      label: "Goods trade balance",
      icon: "trade-balance",
      value: `${tradeBalance >= 0 ? "+" : "−"}$${Math.abs(tradeBalance / 1_000_000_000).toFixed(1)}B`,
      sub: `Exports − imports · ABS · ${latestPeriod(headline, "trade.export_value.total.aus")}`,
    },
    audUsd !== undefined && {
      label: "AUD / USD",
      icon: "aud-usd",
      value: audUsd.toFixed(4),
      sub: `RBA · ${latestPeriod(headline, "rates.aud_usd.aus")}`,
    },
    dieselSales !== undefined && {
      label: "National diesel sales",
      icon: "diesel",
      value: `${(dieselSales / 1_000).toFixed(1)}GL`,
      sub: `DCCEEW Australian Petroleum Statistics · ${latestPeriod(headline, "petroleum.sales.diesel_oil_total.aus")}`,
    },
    gold !== undefined && {
      label: "Gold",
      icon: "crude-materials",
      value: `US$${Math.round(gold).toLocaleString("en-US")}/oz`,
      sub: `World Bank Pink Sheet · ${latestPeriod(headline, "commodities.spot_price.gold.world")}`,
    },
    brent !== undefined && {
      label: "Brent crude",
      icon: "mineral-fuels",
      value: `US$${brent.toFixed(2)}/bbl`,
      sub: `EIA via FRED · ${latestPeriod(headline, "commodities.crude_oil.brent.eur")}`,
    },
    usTenYear !== undefined && {
      label: "US 10-year Treasury",
      icon: "cash-rate",
      value: `${usTenYear.toFixed(2)}%`,
      sub: `Federal Reserve H.15 via FRED · ${latestPeriod(headline, "rates.treasury_yield.10y.usa")}`,
    },
  ];
  return tiles.filter((tile): tile is EconomyTile => tile !== false);
}

export interface EconomyChart {
  title: string;
  subtitle: string;
  source: string;
  icon: EconomyIconName;
  key: string;
  format: EconomySeriesDisplayFormat;
  ariaLabel: string;
}

/** The Australian charts, by section. World prices are in lib/economy/global-series.ts. */
export const ECONOMY_CHART_SECTIONS: {
  title: string;
  blurb: string;
  charts: EconomyChart[];
}[] = [
  {
    title: "Macro",
    blurb: "Monetary policy, consumer prices and the labour market.",
    charts: [
      {
        title: "RBA cash rate target",
        subtitle: "Monthly average · per cent",
        source: "Reserve Bank of Australia, F1.1",
        icon: "cash-rate",
        key: "rates.cash_rate_target.aus",
        format: "percent",
        ariaLabel: "Monthly average RBA cash rate target over time",
      },
      {
        title: "Consumer price index",
        subtitle: "All groups, quarterly · index",
        source: "Australian Bureau of Statistics, Consumer Price Index",
        icon: "cpi",
        key: "cpi.index.all_groups.aus",
        format: "index",
        ariaLabel: "Consumer price index, all groups",
      },
      {
        title: "Unemployment rate — Australia",
        subtitle: "Monthly, seasonally adjusted · per cent",
        source: "Australian Bureau of Statistics, Labour Force",
        icon: "unemployment",
        key: "labour.unemployment_rate.total.aus.seasadj",
        format: "percent",
        ariaLabel: "National unemployment rate",
      },
      {
        title: "AUD/USD exchange rate",
        subtitle: "Daily · US dollars per AUD",
        source: "Reserve Bank of Australia, F11",
        icon: "aud-usd",
        key: "rates.aud_usd.aus",
        format: "usd",
        ariaLabel: "AUD to USD exchange rate",
      },
    ],
  },
  {
    title: "Trade",
    blurb: "National goods exports and imports — per-state trade lives in the map above.",
    charts: [
      {
        title: "National goods exports",
        subtitle: "Monthly · A$",
        source: "Australian Bureau of Statistics, International Trade in Goods",
        icon: "exports",
        key: "trade.export_value.total.aus",
        format: "aud",
        ariaLabel: "National goods exports",
      },
      {
        title: "National goods imports",
        subtitle: "Monthly · A$",
        source: "Australian Bureau of Statistics, International Trade in Goods",
        icon: "imports",
        key: "trade.import_value.total.aus",
        format: "aud",
        ariaLabel: "National goods imports",
      },
    ],
  },
  {
    title: "Energy & petroleum",
    blurb: "Refinery output, fuel imports and national fuel sales, in megalitres.",
    charts: [
      {
        title: "Refinery output — diesel",
        subtitle: "Monthly · megalitres",
        source: "DCCEEW, Australian Petroleum Statistics",
        icon: "refinery",
        key: "petroleum.refinery_output.diesel_oil.aus",
        format: "megalitres",
        ariaLabel: "Australian refinery diesel output",
      },
      {
        title: "Refinery output — petrol",
        subtitle: "Automotive gasoline, monthly · megalitres",
        source: "DCCEEW, Australian Petroleum Statistics",
        icon: "refinery",
        key: "petroleum.refinery_output.automotive_gasoline.aus",
        format: "megalitres",
        ariaLabel: "Australian refinery petrol output",
      },
      {
        title: "Refinery output — jet fuel",
        subtitle: "Aviation turbine fuel, monthly · megalitres",
        source: "DCCEEW, Australian Petroleum Statistics",
        icon: "refinery",
        key: "petroleum.refinery_output.aviation_turbine_fuel.aus",
        format: "megalitres",
        ariaLabel: "Australian refinery jet fuel output",
      },
      {
        title: "Diesel imports",
        subtitle: "Monthly · megalitres — Australia imports most of its diesel",
        source: "DCCEEW, Australian Petroleum Statistics",
        icon: "diesel",
        key: "petroleum.imports.diesel_oil.aus",
        format: "megalitres",
        ariaLabel: "Australian diesel imports",
      },
      {
        title: "National diesel sales",
        subtitle: "Monthly · megalitres",
        source: "DCCEEW, Australian Petroleum Statistics",
        icon: "diesel",
        key: "petroleum.sales.diesel_oil_total.aus",
        format: "megalitres",
        ariaLabel: "National diesel sales",
      },
      {
        title: "Refinery input",
        subtitle: "Total refinery intake, monthly · megalitres",
        source: "DCCEEW, Australian Petroleum Statistics",
        icon: "refinery",
        key: "petroleum.refinery_input.total.aus",
        format: "megalitres",
        ariaLabel: "Total Australian refinery input",
      },
    ],
  },
];

export const ECONOMY_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "Dataset",
  name: "Australian Economy Snapshot",
  description: DESCRIPTION,
  creator: { "@type": "Organization", name: "Shorted", url: "https://shorted.com.au" },
  isAccessibleForFree: true,
  // The Australian and World Bank halves are CC BY 4.0; the FRED half is US
  // government output in the public domain. schema.org takes one license, so
  // this names the more restrictive of the two rather than over-claiming
  // public domain for series that are not.
  license: "https://creativecommons.org/licenses/by/4.0/",
  spatialCoverage: "Australia",
  sourceOrganization: [
    { "@type": "GovernmentOrganization", name: "Australian Bureau of Statistics", url: "https://abs.gov.au" },
    { "@type": "Organization", name: "Reserve Bank of Australia", url: "https://rba.gov.au" },
    { "@type": "GovernmentOrganization", name: "Department of Climate Change, Energy, the Environment and Water", url: "https://www.energy.gov.au" },
    { "@type": "Organization", name: "World Bank", url: "https://www.worldbank.org/en/research/commodity-markets" },
    { "@type": "Organization", name: "Federal Reserve Bank of St. Louis (FRED)", url: "https://fred.stlouisfed.org/" },
    { "@type": "Organization", name: "OECD", url: "https://data-explorer.oecd.org/" },
  ],
};
