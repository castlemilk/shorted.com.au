"use client";
import { pageTitle, lede } from "~/@/lib/typography";

import dynamic from "next/dynamic";
import Link from "next/link";
import { Card } from "~/@/components/ui/card";
import { Button } from "~/@/components/ui/button";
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
import { Dialog, DialogTrigger } from "~/@/components/ui/dialog";
import { ScrollArea } from "~/@/components/ui/scroll-area";
import {
  Plus,
  Trash2,
  TrendingUp,
  DollarSign,
  Target,
  ChartColumn,
  Bell,
} from "lucide-react";
import { type PortfolioHolding } from "~/@/lib/portfolio-service";
import { AddStockDialogContent } from "./add-stock-dialog";
import { usePortfolio } from "./use-portfolio";

const PortfolioShortBriefCard = dynamic(
  () =>
    import("./portfolio-short-brief-card").then(
      (m) => m.PortfolioShortBriefCard,
    ),
  { ssr: false, loading: () => null },
);

interface PortfolioClientProps {
  initialHoldings: PortfolioHolding[];
}

export function PortfolioClient({ initialHoldings }: PortfolioClientProps) {
  const {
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
  } = usePortfolio(initialHoldings);

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat("en-AU", {
      style: "currency",
      currency: "AUD",
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(value);
  };

  // A share price to the cent, or to a tenth of one under $2, as the ASX quotes it.
  const formatPrice = (value: number) =>
    new Intl.NumberFormat("en-AU", {
      style: "currency",
      currency: "AUD",
      minimumFractionDigits: 2,
      maximumFractionDigits: value < 2 ? 3 : 2,
    }).format(value);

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
          <AddStockDialogContent
            newHolding={newHolding}
            setNewHolding={setNewHolding}
            saving={saving}
            onAdd={handleAddStock}
          />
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
                        className={`text-2xl font-bold ${portfolioData.totalGainLoss >= 0 ? "text-green-600" : "text-red-600"}`}
                      >
                        {formatCurrency(portfolioData.totalGainLoss)}
                      </p>
                      <p
                        className={`text-sm ${portfolioData.totalGainLossPercent >= 0 ? "text-green-600" : "text-red-600"}`}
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
                    <p className="text-sm text-green-600">
                      {formatPercent(portfolioData.topPerformer.percent)}
                    </p>
                  </div>
                  <TrendingUp className="h-8 w-8 text-green-600" />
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
            failedShorts={failedShorts}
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
                          {formatPrice(holding.averagePrice)}
                        </TableCell>
                        <TableCell className="text-right">
                          {quote ? formatPrice(quote.price) : "—"}
                        </TableCell>
                        <TableCell className="text-right">
                          {quote
                            ? formatCurrency(quote.price * holding.shares)
                            : "—"}
                        </TableCell>
                        <TableCell className="text-right">
                          {quote ? (
                            <span
                              className={`${quote.price * holding.shares - cost >= 0 ? "text-green-600" : "text-red-600"}`}
                            >
                              {formatCurrency(quote.price * holding.shares - cost)}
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
                                      ? "text-[10px] text-red-400"
                                      : snap.change30dPp <= -0.25
                                        ? "text-[10px] text-emerald-400"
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
