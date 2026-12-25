import { siteConfig } from "~/@/config/site";
import type { DirectorExplorerRow } from "~/@/components/ownership/director-trades-explorer";
import {
  normalizeDirectorTrades,
  type RawDirectorTrade,
} from "~/@/lib/ownership/director-holder-events";
import {
  ASX_CODE,
  directorHref,
  isNamedDirectorTrade,
} from "~/@/lib/ownership/traders";
import { getDirectorTrades } from "~/app/actions/getDirectorTrades";
import { getStockOrNotFound } from "~/app/actions/getStock";
import { NotFoundError } from "~/app/actions/withRetry";
import { type GetDirectorTradesResponse } from "~/gen/shorts/v1alpha1/stock_pb";
import { type Stock } from "~/gen/stocks/v1alpha1/stocks_pb";

/** What /insider-trading/[stockCode] reads and states, for both looks of the page. A server module. */

/**
 * The codes GetStock and GetDirectorTrades accept (validateStockCode in
 * services/shorts: three or four alphanumerics). Any other is a 404 before a
 * read: the API answers it InvalidArgument, which the reads below would take
 * for a failed read, failing the render on every request.
 */
export const INSIDER_CODE_PATTERN = /^[A-Z0-9]{3,4}$/;

/**
 * The stock the page names, split by cause (loadStockOrFail's rule).
 * GetStock is backed by short-position history. A confirmed missing stock
 * can still have reviewed filings. A transient stock read throws to preserve
 * the last good cached page.
 */
export async function readInsiderStock(code: string): Promise<Stock | undefined> {
  let stock: Stock | undefined;
  try {
    stock = await getStockOrNotFound(code);
  } catch (err) {
    if (err instanceof NotFoundError) return undefined;
    throw err;
  }
  if (!stock) {
    throw new Error(
      `stock data transiently unavailable for ${code}; failing the ISR render instead of caching a degraded page`,
    );
  }
  return stock;
}

/**
 * The page's trades. GetDirectorTrades never answers NotFound (a code with no
 * trades is an empty list), so undefined is always a failed read, and it
 * THROWS: cached, it would read "No director trades recorded" with zero
 * totals for the hour.
 */
export async function readTrades(code: string): Promise<GetDirectorTradesResponse> {
  const response = await getDirectorTrades(code, 100);
  if (!response) {
    throw new Error(
      `director trades transiently unavailable for ${code}; failing the ISR render instead of caching an empty list`,
    );
  }
  return response;
}

export function hasReviewedFilings(response: GetDirectorTradesResponse): boolean {
  return response.trades.some((trade) => trade.filingId && trade.formPage > 0);
}

interface ApiTrade {
  id: string;
  stockCode: string;
  directorName: string;
  tradeType: string;
  sharesTraded?: bigint | number;
  pricePerShare?: number;
  totalValue?: number;
  tradeDate: string;
  announcementUrl?: string;
  securityClass?: string;
  changeDescription?: string;
  filingId?: string;
  formPage?: number;
}

/** A trade date as the API sends it (trade_date is a DATE): YYYY-MM-DD. */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const toNumber = (v: bigint | number | undefined): number => {
  if (v === undefined) return 0;
  if (typeof v === "bigint") return Number(v);
  return v;
};

function serializeTrade(t: ApiTrade): RawDirectorTrade {
  return {
    id: t.id,
    stockCode: t.stockCode,
    directorName: t.directorName,
    tradeType: t.tradeType,
    sharesTraded: toNumber(t.sharesTraded),
    pricePerShare: t.pricePerShare,
    totalValue: t.totalValue,
    tradeDate: t.tradeDate,
    announcementUrl: t.announcementUrl,
    securityClass: t.securityClass,
    changeDescription: t.changeDescription,
    filingId: t.filingId,
    formPage: t.formPage,
  };
}

/** The page's rows, each with a link to its director's profile where one can be made. */
export function insiderRows(response: GetDirectorTradesResponse): DirectorExplorerRow[] {
  const trades: ApiTrade[] = response.trades as unknown as ApiTrade[];
  return normalizeDirectorTrades(
    trades.map(serializeTrade),
  ).map((event) => ({
    ...event,
    actorHref:
      ASX_CODE.test(event.stockCode) &&
      isNamedDirectorTrade({
        directorName: event.actorName,
        ...(event.units !== null ? { sharesTraded: event.units } : {}),
      })
        ? directorHref(event.stockCode, event.actorName)
        : null,
  }));
}

export function insiderJsonLd({
  code,
  companyName,
  companyLabel,
  response,
}: {
  code: string;
  companyName: string;
  companyLabel: string;
  response: GetDirectorTradesResponse;
}) {
  const trades: ApiTrade[] = response.trades as unknown as ApiTrade[];
  // The Article's dates are its trades' own: the oldest and newest trade
  // shown. They used to be `new Date()`, which under ISR told Google every
  // regeneration was a new article. A page with no dated trade states neither.
  const tradeDates = trades
    .map((t) => t.tradeDate)
    .filter((d) => ISO_DATE.test(d))
    .sort();
  const firstTrade = tradeDates[0];
  const lastTrade = tradeDates[tradeDates.length - 1];

  const article = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: `${companyLabel} Director Trades & Insider Activity`,
    description: `Recent director trades for ${companyName} on the ASX.`,
    url: `${siteConfig.url}/insider-trading/${code}`,
    ...(firstTrade && lastTrade ? { datePublished: firstTrade, dateModified: lastTrade } : {}),
    author: {
      "@type": "Organization",
      name: "Shorted",
      url: siteConfig.url,
    },
    publisher: {
      "@type": "Organization",
      name: "Shorted",
      url: siteConfig.url,
      logo: {
        "@type": "ImageObject",
        url: siteConfig.logo.url,
        width: siteConfig.logo.width,
        height: siteConfig.logo.height,
      },
    },
    about: {
      "@type": "Corporation",
      name: companyName,
      tickerSymbol: code,
      identifier: `ASX:${code}`,
    },
  };

  const itemList = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: `${code} Director Trades`,
    numberOfItems: trades.length,
    itemListElement: trades.slice(0, 30).map((t, i) => ({
      "@type": "ListItem",
      position: i + 1,
      item: {
        "@type": "TradeAction",
        agent: { "@type": "Person", name: t.directorName },
        actionStatus: "https://schema.org/CompletedActionStatus",
        startTime: t.tradeDate,
        price: t.pricePerShare,
        priceCurrency: "AUD",
      },
    })),
  };

  return { article, itemList };
}
