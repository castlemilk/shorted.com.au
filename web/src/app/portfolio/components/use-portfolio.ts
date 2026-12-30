"use client";

import { holdingProblem, typedHolding } from "~/@/lib/holding";
import { useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import { useToast } from "~/@/hooks/use-toast";
import { portfolioService, type PortfolioHolding } from "~/@/lib/portfolio-service";
import { getMultipleStockQuotes, type StockQuote } from "~/@/lib/stock-data-service";
import { getPortfolioData } from "~/app/actions/getPortfolio";
import type { HoldingShortExposure } from "./portfolio-short-brief";

export interface PortfolioData {
  holdings: PortfolioHolding[];
  totalValue: number;
  totalCost: number;
  totalGainLoss: number;
  totalGainLossPercent: number;
  topPerformer: { symbol: string; gainLoss: number; percent: number } | null;
  worstPerformer: { symbol: string; gainLoss: number; percent: number } | null;
}

export interface ShortSnapshot {
  shortPct: number | null;
  change30dPp: number | null;
  asOfDate: string | null;
  /** The figures could not be loaded, which is not the same as a stock with none. */
  failed?: true;
}

const FAILED: ShortSnapshot = {
  shortPct: null,
  change30dPp: null,
  asOfDate: null,
  failed: true,
};

async function fetchShortSnapshot(symbol: string): Promise<ShortSnapshot> {
  try {
    const res = await fetch(
      "/shorts.v1alpha1.ShortedStocksService/GetStockData",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Connect-Protocol-Version": "1",
        },
        body: JSON.stringify({ productCode: symbol.toUpperCase(), period: "1m" }),
      },
    );
    if (!res.ok) return FAILED;
    const data = (await res.json()) as {
      points?: Array<{ shortPosition?: number; timestamp?: string }>;
    };
    const pts = (data.points ?? []).filter(
      (p) => typeof p.shortPosition === "number" && Number.isFinite(p.shortPosition),
    );
    if (pts.length === 0) {
      return { shortPct: null, change30dPp: null, asOfDate: null };
    }
    const latest = pts[pts.length - 1]!;
    const first = pts[0]!;
    const latestPct = latest.shortPosition ?? null;
    const firstPct = first.shortPosition ?? null;
    const change30dPp =
      latestPct !== null && firstPct !== null && pts.length > 1
        ? latestPct - firstPct
        : null;
    const asOfDate =
      typeof latest.timestamp === "string" ? latest.timestamp.slice(0, 10) : null;
    return { shortPct: latestPct, change30dPp, asOfDate };
  } catch {
    return FAILED;
  }
}

/** The signed-in visitor's saved holdings, read once the session is known. */
export function usePortfolioHoldings() {
  const { data: session, status } = useSession();
  const [holdings, setHoldings] = useState<PortfolioHolding[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    // Note: This route is protected by middleware, so if we reach here, user is authenticated
    // Wait for session to hydrate from server before fetching portfolio data
    if (status === "loading" || !session) return;

    const fetchData = async () => {
      try {
        const portfolioData = await getPortfolioData();
        setHoldings(portfolioData?.holdings ?? []);
        // Null is a read that failed, after its retries. An empty portfolio is an empty list.
        setFailed(portfolioData === null);
      } catch (error) {
        console.error("Error fetching portfolio data:", error);
        setFailed(true);
      } finally {
        setLoading(false);
      }
    };

    void fetchData();
  }, [session, status]);

  return { holdings, waiting: status === "loading" || loading, failed };
}

/**
 * A portfolio's holdings with their prices, short interest and totals, and the adding and
 * removing of a stock. Both drawings of `/portfolio` read it.
 */
export function usePortfolio(initialHoldings: PortfolioHolding[]) {
  const { data: session } = useSession();
  const { toast } = useToast();
  const [holdings, setHoldings] = useState<PortfolioHolding[]>(initialHoldings);
  const [quotes, setQuotes] = useState<Map<string, StockQuote>>(new Map());
  const [shortSnapshots, setShortSnapshots] = useState<Map<string, ShortSnapshot>>(
    new Map(),
  );
  const [loadingShorts, setLoadingShorts] = useState(false);
  const [portfolioData, setPortfolioData] = useState<PortfolioData | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [newHolding, setNewHolding] = useState({
    symbol: "",
    shares: "",
    averagePrice: "",
  });

  // Fetch stock quotes and calculate portfolio data
  useEffect(() => {
    const fetchPortfolioData = async () => {
      if (holdings.length === 0) {
        setLoading(false);
        return;
      }

      setLoading(true);

      try {
        const symbols = holdings.map((h) => h.symbol);
        const stockQuotes = await getMultipleStockQuotes(symbols);
        setQuotes(stockQuotes);

        let totalValue = 0;
        let totalCost = 0;
        let topPerformer: {
          symbol: string;
          gainLoss: number;
          percent: number;
        } | null = null;
        let worstPerformer: {
          symbol: string;
          gainLoss: number;
          percent: number;
        } | null = null;

        holdings.forEach((holding) => {
          const quote = stockQuotes.get(holding.symbol);
          if (quote) {
            const currentValue = quote.price * holding.shares;
            const cost = holding.averagePrice * holding.shares;
            const gainLoss = currentValue - cost;
            const gainLossPercent = (gainLoss / cost) * 100;

            totalValue += currentValue;
            totalCost += cost;

            if (!topPerformer || gainLossPercent > topPerformer.percent) {
              topPerformer = {
                symbol: holding.symbol,
                gainLoss,
                percent: gainLossPercent,
              };
            }
            if (!worstPerformer || gainLossPercent < worstPerformer.percent) {
              worstPerformer = {
                symbol: holding.symbol,
                gainLoss,
                percent: gainLossPercent,
              };
            }
          }
        });

        const totalGainLoss = totalValue - totalCost;
        const totalGainLossPercent =
          totalCost > 0 ? (totalGainLoss / totalCost) * 100 : 0;

        setPortfolioData({
          holdings,
          totalValue,
          totalCost,
          totalGainLoss,
          totalGainLossPercent,
          topPerformer,
          worstPerformer,
        });
      } catch (error) {
        console.error("Failed to fetch portfolio data:", error);
        setQuotes(new Map());
        setPortfolioData(null);

        toast({
          title: "Market data unavailable",
          description:
            "Unable to fetch current stock prices. Portfolio values may not be current.",
          variant: "destructive",
        });
      }

      setLoading(false);
    };

    void fetchPortfolioData();

    // Refresh every 5 minutes
    const interval = setInterval(
      () => void fetchPortfolioData(),
      5 * 60 * 1000,
    );
    return () => clearInterval(interval);
  }, [holdings, toast]);

  // Fetch edge-cached ASIC short position snapshots for every holding
  useEffect(() => {
    let active = true;
    if (holdings.length === 0) {
      setShortSnapshots(new Map());
      setLoadingShorts(false);
      return;
    }
    setLoadingShorts(true);
    const symbols = [...new Set(holdings.map((h) => h.symbol.toUpperCase()))];
    void Promise.all(
      symbols.map(async (sym) => [sym, await fetchShortSnapshot(sym)] as const),
    ).then((entries) => {
      if (!active) return;
      setShortSnapshots(new Map(entries));
      setLoadingShorts(false);
    });
    return () => {
      active = false;
    };
  }, [holdings]);

  const holdingExposures = useMemo<HoldingShortExposure[]>(
    () =>
      holdings.map((h) => {
        const sym = h.symbol.toUpperCase();
        const quote = quotes.get(h.symbol) ?? quotes.get(sym);
        const snap = shortSnapshots.get(sym);
        return {
          symbol: sym,
          shares: h.shares,
          marketValue: quote ? quote.price * h.shares : null,
          shortPct: snap?.shortPct ?? null,
          change30dPp: snap?.change30dPp ?? null,
          asOfDate: snap?.asOfDate ?? null,
        };
      }),
    [holdings, quotes, shortSnapshots],
  );

  /** Holdings whose short figures did not load. */
  const failedShorts = useMemo(
    () => [...shortSnapshots].filter(([, snap]) => snap.failed).map(([symbol]) => symbol),
    [shortSnapshots],
  );

  const handleAddStock = async () => {
    if (!session?.user?.id) {
      toast({
        title: "Authentication required",
        description: "Please sign in to manage your portfolio",
        variant: "destructive",
      });
      return;
    }

    if (!newHolding.symbol || !newHolding.shares || !newHolding.averagePrice) {
      return;
    }
    if (holdingProblem(typedHolding(newHolding))) return; // The form says why.

    setSaving(true);
    try {
      const holding = typedHolding(newHolding);

      await portfolioService.addHolding(holding);

      // Reload portfolio
      const portfolio = await portfolioService.getPortfolio();
      setHoldings(portfolio.holdings as PortfolioHolding[]);

      setNewHolding({ symbol: "", shares: "", averagePrice: "" });
      setAddDialogOpen(false);

      toast({
        title: "Stock added",
        description: `${holding.symbol} has been added to your portfolio`,
      });
    } catch (error) {
      console.error("Failed to add stock:", error);
      toast({
        title: "Error",
        description: "Failed to add stock to portfolio",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveStock = async (symbol: string) => {
    if (!session?.user?.id) {
      toast({
        title: "Authentication required",
        description: "Please sign in to manage your portfolio",
        variant: "destructive",
      });
      return;
    }

    try {
      await portfolioService.removeHolding(symbol);

      // Reload portfolio
      const portfolio = await portfolioService.getPortfolio();
      setHoldings(portfolio.holdings as PortfolioHolding[]);

      toast({
        title: "Stock removed",
        description: `${symbol} has been removed from your portfolio`,
      });
    } catch (error) {
      console.error("Failed to remove stock:", error);
      toast({
        title: "Error",
        description: "Failed to remove stock from portfolio",
        variant: "destructive",
      });
    }
  };

  return {
    holdings,
    quotes,
    shortSnapshots,
    loadingShorts,
    failedShorts,
    portfolioData,
    loading,
    saving,
    addDialogOpen,
    setAddDialogOpen,
    newHolding,
    setNewHolding,
    holdingExposures,
    handleAddStock,
    handleRemoveStock,
  };
}
