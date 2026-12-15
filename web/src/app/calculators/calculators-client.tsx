"use client";

import { useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "~/@/components/ui/card";
import { ShortSqueezeSimulatorCard } from "~/@/components/shorts/squeeze-simulator-card";
import { ReverseDcfCard } from "~/@/components/valuation/reverse-dcf-card";
import { PortfolioStressCard } from "~/@/components/valuation/portfolio-stress-card";
import { DislocationMatrixCard } from "~/@/components/valuation/dislocation-matrix-card";
import {
  FunnelGatePrompt,
  UsageMeterPill,
} from "~/@/components/funnel/funnel-gate-prompt";
import { useFeatureGate } from "~/@/hooks/use-feature-gate";
import {
  DEFAULT_EQUITY_RISK_PREMIUM_PCT,
  DEFAULT_TERMINAL_GROWTH_PCT,
  solveImpliedGrowthRate,
  type ReverseDcfSeed,
} from "~/@/lib/valuation/reverse-dcf";
import { type PortfolioStockReference } from "~/@/lib/valuation/portfolio-stress";
import { type DislocationInputStock } from "~/@/lib/valuation/dislocation";

export function CalculatorsClient({
  rbaRatePct,
  rbaAsOf,
  portfolioReferences = [],
  portfolioAsOf = null,
  dislocationStocks = [],
  defaultTab = "squeeze",
}: {
  rbaRatePct: number;
  rbaAsOf: string | null;
  portfolioReferences?: readonly PortfolioStockReference[];
  portfolioAsOf?: string | null;
  dislocationStocks?: readonly DislocationInputStock[];
  defaultTab?: "squeeze" | "dcf" | "portfolio" | "dislocation";
}) {
  const searchParams = useSearchParams();
  const rawTab = searchParams.get("tab");
  const initialTab =
    rawTab === "dcf"
      ? "dcf"
      : rawTab === "portfolio"
        ? "portfolio"
        : rawTab === "dislocation"
          ? "dislocation"
          : rawTab === "squeeze"
            ? "squeeze"
            : defaultTab;
  const initialHoldingsQuery = searchParams.get("h");
  const initialCode = (searchParams.get("code") ?? "ASX")
    .trim()
    .toUpperCase()
    .slice(0, 4) || "ASX";

  // Squeeze calculator inputs
  const [ticker, setTicker] = useState(initialCode);
  const [tickerDraft, setTickerDraft] = useState(initialCode);
  const [sharesShortM, setSharesShortM] = useState(80);
  const [advM, setAdvM] = useState(8);
  const [priceAud, setPriceAud] = useState(3.5);
  const [shortPct, setShortPct] = useState(11.5);

  // Reverse-DCF calculator inputs
  const [dcfTicker, setDcfTicker] = useState(initialCode);
  const [dcfTickerDraft, setDcfTickerDraft] = useState(initialCode);
  const [dcfMarketCapM, setDcfMarketCapM] = useState(2500);
  const [dcfNetDebtM, setDcfNetDebtM] = useState(150);
  const [dcfFcfM, setDcfFcfM] = useState(140);
  const [dcfSharesM, setDcfSharesM] = useState(250);

  // Meter custom ticker runs across Squeeze & Reverse-DCF tabs (anonymous 3 -> sign-in 10 -> Premium unlimited).
  const tickerGate = useFeatureGate("calculator_ticker");
  const seenTickersRef = useRef<Set<string>>(new Set([initialCode]));

  const commitTicker = (raw: string, target: "squeeze" | "dcf") => {
    const cleaned = raw.trim().toUpperCase().slice(0, 4) || "ASX";
    const apply = () => {
      if (target === "squeeze") {
        setTicker(cleaned);
        setTickerDraft(cleaned);
      } else {
        setDcfTicker(cleaned);
        setDcfTickerDraft(cleaned);
      }
    };
    if (seenTickersRef.current.has(cleaned)) {
      apply();
      return;
    }
    if (!tickerGate.attemptUse()) {
      return;
    }
    seenTickersRef.current.add(cleaned);
    apply();
  };

  const defaultWaccPct = Number(
    Math.min(15, Math.max(7, rbaRatePct + DEFAULT_EQUITY_RISK_PREMIUM_PCT)).toFixed(2),
  );

  const dcfSeed = useMemo<ReverseDcfSeed>(() => {
    const marketCapAud = Math.max(1, dcfMarketCapM) * 1e6;
    const netDebt = dcfNetDebtM * 1e6;
    const baseCashFlow = dcfFcfM * 1e6;
    const sharesOutstanding = Math.max(0.1, dcfSharesM) * 1e6;
    const sharePriceAud = marketCapAud / sharesOutstanding;
    const impliedGrowthPct =
      baseCashFlow > 0
        ? solveImpliedGrowthRate({
            baseCashFlow,
            netDebt,
            marketCap: marketCapAud,
            sharesOutstanding,
            waccPct: defaultWaccPct,
            terminalGrowthPct: DEFAULT_TERMINAL_GROWTH_PCT,
          })
        : null;

    return {
      stockCode: dcfTicker || "ASX",
      currency: "AUD",
      isAudCurrency: true,
      isFinancial: false,
      isProperty: false,
      sharePriceAud,
      marketCapAud,
      sharesOutstanding,
      netDebt,
      baseCashFlow,
      baseCashFlowLabel: "Free cash flow",
      baseRevenue: null,
      basisPeriodEnd: "Custom assumption",
      rbaCashRatePct: rbaRatePct,
      rbaAsOf,
      defaultWaccPct,
      defaultTerminalGrowthPct: DEFAULT_TERMINAL_GROWTH_PCT,
      impliedGrowthPct,
      unavailableReason:
        baseCashFlow <= 0 ? "Enter a positive base free cash flow to solve." : null,
    };
  }, [
    dcfTicker,
    dcfMarketCapM,
    dcfNetDebtM,
    dcfFcfM,
    dcfSharesM,
    rbaRatePct,
    rbaAsOf,
    defaultWaccPct,
  ]);

  return (
    <Tabs defaultValue={initialTab} className="space-y-6">
      <TabsList className="flex-wrap h-auto">
        <TabsTrigger value="squeeze">
          Short Squeeze &amp; Days-to-Cover
        </TabsTrigger>
        <TabsTrigger value="dcf">Reverse-DCF Valuation</TabsTrigger>
        <TabsTrigger value="portfolio">Portfolio Short Risk</TabsTrigger>
        <TabsTrigger value="dislocation">Dislocation Matrix</TabsTrigger>
      </TabsList>

      <TabsContent value="squeeze" className="space-y-4">
        <Card>
          <CardHeader className="pb-3 flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-base">Position &amp; Liquidity Inputs</CardTitle>
            <UsageMeterPill usage={tickerGate.usage} />
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-4 sm:grid-cols-5 text-xs">
            <label className="space-y-1">
              <span className="text-muted-foreground">ASX Ticker</span>
              <input
                type="text"
                value={tickerDraft}
                onChange={(e) =>
                  setTickerDraft(e.target.value.toUpperCase().slice(0, 4))
                }
                onBlur={() => commitTicker(tickerDraft, "squeeze")}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commitTicker(tickerDraft, "squeeze");
                  }
                }}
                className="h-9 w-full rounded-md border bg-background px-2.5 font-mono uppercase"
              />
            </label>
            <label className="space-y-1">
              <span className="text-muted-foreground">Shares Short (M)</span>
              <input
                type="number"
                min={0.1}
                step={1}
                value={sharesShortM}
                onChange={(e) => setSharesShortM(Math.max(0.1, Number(e.target.value) || 0))}
                className="h-9 w-full rounded-md border bg-background px-2.5 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-muted-foreground">20d Avg Volume (M/day)</span>
              <input
                type="number"
                min={0.05}
                step={0.5}
                value={advM}
                onChange={(e) => setAdvM(Math.max(0.05, Number(e.target.value) || 0))}
                className="h-9 w-full rounded-md border bg-background px-2.5 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-muted-foreground">Share Price (A$)</span>
              <input
                type="number"
                min={0.01}
                step={0.1}
                value={priceAud}
                onChange={(e) => setPriceAud(Math.max(0.01, Number(e.target.value) || 0))}
                className="h-9 w-full rounded-md border bg-background px-2.5 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-muted-foreground">Short Interest (%)</span>
              <input
                type="number"
                min={0.1}
                max={100}
                step={0.5}
                value={shortPct}
                onChange={(e) => setShortPct(Math.max(0.1, Number(e.target.value) || 0))}
                className="h-9 w-full rounded-md border bg-background px-2.5 font-mono"
              />
            </label>
          </CardContent>
        </Card>

        {tickerGate.blockedGate && (
          <FunnelGatePrompt
            feature="calculator_ticker"
            gate={tickerGate.blockedGate}
            used={tickerGate.usage.used}
            limit={tickerGate.usage.limit}
            onDismiss={tickerGate.dismissGate}
          />
        )}

        <ShortSqueezeSimulatorCard
          stockCode={ticker || "ASX"}
          reportedShortPositions={sharesShortM * 1e6}
          averageDailyVolume20d={advM * 1e6}
          sharePriceAud={priceAud}
          shortInterestPct={shortPct}
          hideCalculatorLink
        />
      </TabsContent>

      <TabsContent value="dcf" className="space-y-4">
        <Card>
          <CardHeader className="pb-3 flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-base">Company Financial Inputs (AUD)</CardTitle>
            <UsageMeterPill usage={tickerGate.usage} />
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-4 sm:grid-cols-5 text-xs">
            <label className="space-y-1">
              <span className="text-muted-foreground">ASX Ticker</span>
              <input
                type="text"
                value={dcfTickerDraft}
                onChange={(e) =>
                  setDcfTickerDraft(e.target.value.toUpperCase().slice(0, 4))
                }
                onBlur={() => commitTicker(dcfTickerDraft, "dcf")}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commitTicker(dcfTickerDraft, "dcf");
                  }
                }}
                className="h-9 w-full rounded-md border bg-background px-2.5 font-mono uppercase"
              />
            </label>
            <label className="space-y-1">
              <span className="text-muted-foreground">Market Cap (A$M)</span>
              <input
                type="number"
                min={1}
                step={50}
                value={dcfMarketCapM}
                onChange={(e) => setDcfMarketCapM(Math.max(1, Number(e.target.value) || 0))}
                className="h-9 w-full rounded-md border bg-background px-2.5 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-muted-foreground">Net Debt (A$M, -ve cash)</span>
              <input
                type="number"
                step={25}
                value={dcfNetDebtM}
                onChange={(e) => setDcfNetDebtM(Number(e.target.value) || 0)}
                className="h-9 w-full rounded-md border bg-background px-2.5 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-muted-foreground">Base Free Cash Flow (A$M)</span>
              <input
                type="number"
                min={1}
                step={10}
                value={dcfFcfM}
                onChange={(e) => setDcfFcfM(Number(e.target.value) || 0)}
                className="h-9 w-full rounded-md border bg-background px-2.5 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-muted-foreground">Shares on Issue (M)</span>
              <input
                type="number"
                min={1}
                step={10}
                value={dcfSharesM}
                onChange={(e) => setDcfSharesM(Math.max(1, Number(e.target.value) || 1))}
                className="h-9 w-full rounded-md border bg-background px-2.5 font-mono"
              />
            </label>
          </CardContent>
        </Card>

        {tickerGate.blockedGate && (
          <FunnelGatePrompt
            feature="calculator_ticker"
            gate={tickerGate.blockedGate}
            used={tickerGate.usage.used}
            limit={tickerGate.usage.limit}
            onDismiss={tickerGate.dismissGate}
          />
        )}

        <ReverseDcfCard seed={dcfSeed} hideCalculatorLink />
      </TabsContent>

      <TabsContent value="portfolio" className="space-y-4">
        <PortfolioStressCard
          references={portfolioReferences}
          asOf={portfolioAsOf}
          initialQueryHoldings={initialHoldingsQuery}
        />
      </TabsContent>

      <TabsContent value="dislocation" className="space-y-4">
        <DislocationMatrixCard stocks={dislocationStocks} asOf={portfolioAsOf} />
      </TabsContent>
    </Tabs>
  );
}
