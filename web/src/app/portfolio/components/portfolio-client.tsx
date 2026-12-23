"use client";
import { pageTitle, lede } from "~/@/lib/typography";

import { useState, useEffect, useMemo } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { Card } from "~/@/components/ui/card";
import { Button } from "~/@/components/ui/button";
import { Input } from "~/@/components/ui/input";
import { Label } from "~/@/components/ui/label";
import { Badge } from "~/@/components/ui/badge";
import { Skeleton } from "~/@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "~/@/components/ui/dialog";
import { ScrollArea } from "~/@/components/ui/scroll-area";
import {
  Plus,
  Trash2,
  TrendingUp,
  DollarSign,
  Target,
  ChartColumn,
  LoaderCircle,
  Bell,
} from "lucide-react";
import type { HoldingShortExposure } from "./portfolio-short-brief";

const PortfolioShortBriefCard = dynamic(
  () =>
    import("./portfolio-short-brief-card").then(
      (m) => m.PortfolioShortBriefCard,
    ),
  { ssr: false, loading: () => null },
);
import { StockAutocomplete } from "~/@/components/ui/stock-autocomplete";
import {
  getMultipleStockQuotes,
  type StockQuote,
} from "~/@/lib/stock-data-service";
import {
  portfolioService,
  type PortfolioHolding,
} from "~/@/lib/portfolio-service";
import { useToast } from "~/@/hooks/use-toast";

interface PortfolioData {
  holdings: PortfolioHolding[];
  totalValue: number;
  totalCost: number;
  totalGainLoss: number;
  totalGainLossPercent: number;
  topPerformer: { symbol: string; gainLoss: number; percent: number } | null;
  worstPerformer: { symbol: string; gainLoss: number; percent: number } | null;
}

interface PortfolioClientProps {
  initialHoldings: PortfolioHolding[];
}

interface ShortSnapshot {
  shortPct: number | null;
  change30dPp: number | null;
  asOfDate: string | null;
}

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
    if (!res.ok) return { shortPct: null, change30dPp: null, asOfDate: null };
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
    return { shortPct: null, change30dPp: null, asOfDate: null };
  }
}

export function PortfolioClient({ initialHoldings }: PortfolioClientProps) {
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

    setSaving(true);
    try {
      const holding: PortfolioHolding = {
        symbol: newHolding.symbol.toUpperCase(),
        shares: parseInt(newHolding.shares),
        averagePrice: parseFloat(newHolding.averagePrice),
      };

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

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat("en-AU", {
      style: "currency",
      currency: "AUD",
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(value);
  };

  const formatPercent = (value: number) => {
    const sign = value >= 0 ? "+" : "";
    return `${sign}${value.toFixed(2)}%`;
  };

  if (loading && holdings.length === 0) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-12 w-64" />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[...(Array(4) as undefined[])].map((_, i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
        <Skeleton className="h-96" />
      </div>
    );
  }

  return (
    <>
      <div className="mb-8 flex items-center justify-between">
        <div>
          <h1 className={pageTitle}>My Portfolio</h1>
          <p className={lede}>
            Track your stock holdings and performance
          </p>
        </div>
        <Dialog open={addDialogOpen} onOpenChange={setAddDialogOpen}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="mr-2 h-4 w-4" />
              Add Stock
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Add Stock to Portfolio</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 mt-4">
              <div>
                <Label htmlFor="symbol">Stock Symbol</Label>
                <StockAutocomplete
                  value={newHolding.symbol}
                  onChange={(value) =>
                    setNewHolding({ ...newHolding, symbol: value })
                  }
                  onSelect={(stock) => {
                    setNewHolding({ ...newHolding, symbol: stock.code });
                    setTimeout(() => {
                      const sharesInput = document.getElementById(
                        "shares",
                      ) as HTMLInputElement;
                      sharesInput?.focus();
                    }, 100);
                  }}
                  placeholder="Search for a stock (e.g. CBA)"
                />
              </div>
              <div>
                <Label htmlFor="shares">Number of Shares</Label>
                <Input
                  id="shares"
                  type="number"
                  placeholder="100"
                  value={newHolding.shares}
                  onChange={(e) =>
                    setNewHolding({ ...newHolding, shares: e.target.value })
                  }
                />
              </div>
              <div>
                <Label htmlFor="price">Average Purchase Price</Label>
                <Input
                  id="price"
                  type="number"
                  step="0.01"
                  placeholder="95.50"
                  value={newHolding.averagePrice}
                  onChange={(e) =>
                    setNewHolding({
                      ...newHolding,
                      averagePrice: e.target.value,
                    })
                  }
                />
              </div>
              <Button
                onClick={handleAddStock}
                className="w-full"
                disabled={
                  saving ||
                  !newHolding.symbol ||
                  !newHolding.shares ||
                  !newHolding.averagePrice
                }
              >
                {saving ? (
                  <>
                    <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
                    Adding...
                  </>
                ) : (
                  "Add to Portfolio"
                )}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      {(portfolioData ?? (holdings.length > 0 && !loading)) && (
        <>
          {/* Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
            <Card className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-muted-foreground">Total Value</p>
                  <p className="text-2xl font-bold">
                    {portfolioData
                      ? formatCurrency(portfolioData.totalValue)
                      : "—"}
                  </p>
                  {!portfolioData && (
                    <p className="text-xs text-muted-foreground">
                      Market data unavailable
                    </p>
                  )}
                </div>
                <DollarSign className="h-8 w-8 text-muted-foreground" />
              </div>
            </Card>

            <Card className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-muted-foreground">
                    Total Gain/Loss
                  </p>
                  {portfolioData ? (
                    <>
                      <p
                        className={`text-2xl font-bold ${portfolioData.totalGainLoss >= 0 ? "text-green-600 uplift:text-gain" : "text-red-600 uplift:text-loss"}`}
                      >
                        {formatCurrency(Math.abs(portfolioData.totalGainLoss))}
                      </p>
                      <p
                        className={`text-sm ${portfolioData.totalGainLossPercent >= 0 ? "text-green-600 uplift:text-gain" : "text-red-600 uplift:text-loss"}`}
                      >
                        {formatPercent(portfolioData.totalGainLossPercent)}
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="text-2xl font-bold">—</p>
                      <p className="text-xs text-muted-foreground">
                        Market data unavailable
                      </p>
                    </>
                  )}
                </div>
                <ChartColumn className="h-8 w-8 text-muted-foreground" />
              </div>
            </Card>

            <Card className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-muted-foreground">
                    Holdings Count
                  </p>
                  <p className="text-2xl font-bold">{holdings.length}</p>
                  <p className="text-xs text-muted-foreground">
                    Total positions
                  </p>
                </div>
                <Target className="h-8 w-8 text-muted-foreground" />
              </div>
            </Card>

            {portfolioData?.topPerformer ? (
              <Card className="p-6">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-muted-foreground">
                      Best Performer
                    </p>
                    <p className="text-lg font-bold">
                      {portfolioData.topPerformer.symbol}
                    </p>
                    <p className="text-sm text-green-600 uplift:text-gain">
                      {formatPercent(portfolioData.topPerformer.percent)}
                    </p>
                  </div>
                  <TrendingUp className="h-8 w-8 text-green-600 uplift:text-gain" />
                </div>
              </Card>
            ) : (
              <Card className="p-6">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-muted-foreground">
                      Total Cost Basis
                    </p>
                    <p className="text-2xl font-bold">
                      {formatCurrency(
                        holdings.reduce(
                          (total, h) => total + h.averagePrice * h.shares,
                          0,
                        ),
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Purchase value
                    </p>
                  </div>
                  <DollarSign className="h-8 w-8 text-muted-foreground" />
                </div>
              </Card>
            )}
          </div>

          {/* Personalised Short-Exposure & Smart-Money Brief */}
          <PortfolioShortBriefCard
            exposures={holdingExposures}
            loadingShorts={loadingShorts}
          />

          {/* Holdings Table */}
          <Card>
            <ScrollArea className="h-[600px]">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Symbol</TableHead>
                    <TableHead className="text-right">Shares</TableHead>
                    <TableHead className="text-right">Avg Price</TableHead>
                    <TableHead className="text-right">Current Price</TableHead>
                    <TableHead className="text-right">Market Value</TableHead>
                    <TableHead className="text-right">Gain/Loss</TableHead>
                    <TableHead className="text-right">% Change</TableHead>
                    <TableHead className="text-right">Short % (30d)</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {holdings.map((holding) => {
                    const quote = quotes.get(holding.symbol);
                    const snap = shortSnapshots.get(holding.symbol.toUpperCase());
                    const cost = holding.averagePrice * holding.shares;

                    return (
                      <TableRow key={holding.symbol}>
                        <TableCell className="font-medium">
                          <Link
                            href={`/shorts/${holding.symbol.toUpperCase()}`}
                            prefetch={false}
                            className="font-mono font-semibold text-primary hover:underline"
                          >
                            {holding.symbol}
                          </Link>
                        </TableCell>
                        <TableCell className="text-right">
                          {holding.shares}
                        </TableCell>
                        <TableCell className="text-right">
                          {formatCurrency(holding.averagePrice)}
                        </TableCell>
                        <TableCell className="text-right">
                          {quote ? formatCurrency(quote.price) : "—"}
                        </TableCell>
                        <TableCell className="text-right">
                          {quote
                            ? formatCurrency(quote.price * holding.shares)
                            : "—"}
                        </TableCell>
                        <TableCell className="text-right">
                          {quote ? (
                            <span
                              className={`${quote.price * holding.shares - cost >= 0 ? "text-green-600 uplift:text-gain" : "text-red-600 uplift:text-loss"}`}
                            >
                              {formatCurrency(
                                Math.abs(quote.price * holding.shares - cost),
                              )}
                            </span>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          {quote ? (
                            <Badge
                              variant={
                                ((quote.price * holding.shares - cost) / cost) *
                                  100 >=
                                0
                                  ? "default"
                                  : "destructive"
                              }
                            >
                              {formatPercent(
                                ((quote.price * holding.shares - cost) / cost) *
                                  100,
                              )}
                            </Badge>
                          ) : (
                            <Badge variant="secondary">—</Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums text-xs">
                          {snap?.shortPct != null ? (
                            <div className="flex flex-col items-end">
                              <span className="font-semibold text-foreground">
                                {snap.shortPct.toFixed(2)}%
                              </span>
                              {snap.change30dPp !== null && (
                                <span
                                  className={
                                    snap.change30dPp >= 0.25
                                      ? "text-[10px] text-red-400 uplift:text-loss"
                                      : snap.change30dPp <= -0.25
                                        ? "text-[10px] text-emerald-400 uplift:text-gain"
                                        : "text-[10px] text-muted-foreground"
                                  }
                                >
                                  {snap.change30dPp >= 0 ? "+" : ""}
                                  {snap.change30dPp.toFixed(2)}pp
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              asChild
                              title={`Set short-interest alert for ${holding.symbol}`}
                            >
                              <Link
                                href={`/alerts?stock=${encodeURIComponent(
                                  holding.symbol.toUpperCase(),
                                )}&condition=short-interest-rises&threshold=1.5`}
                                prefetch={false}
                              >
                                <Bell className="h-4 w-4" aria-hidden />
                                <span className="sr-only">
                                  Alert on {holding.symbol}
                                </span>
                              </Link>
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleRemoveStock(holding.symbol)}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </ScrollArea>
          </Card>
        </>
      )}

      {holdings.length === 0 && !loading && (
        <Card className="p-8 text-center">
          <p className="text-muted-foreground mb-4">
            Your portfolio is empty. Add some stocks to get started!
          </p>
          <Dialog open={addDialogOpen} onOpenChange={setAddDialogOpen}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="mr-2 h-4 w-4" />
                Add Your First Stock
              </Button>
            </DialogTrigger>
          </Dialog>
        </Card>
      )}
    </>
  );
}
