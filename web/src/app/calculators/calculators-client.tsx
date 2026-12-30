"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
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
import { type ReverseDcfSeed } from "~/@/lib/valuation/reverse-dcf";
import { type PortfolioStockReference } from "~/@/lib/valuation/portfolio-stress";
import { type DislocationInputStock } from "~/@/lib/valuation/dislocation";
import {
  customReverseDcfSeed,
  readCalculatorParams,
  type CalculatorTab,
} from "./calculator-inputs";
import { useCalculatorTicker } from "./use-calculator-ticker";
import { squeezeSourceText, useSqueezeFigures } from "./use-squeeze-figures";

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
  defaultTab?: CalculatorTab;
}) {
  const searchParams = useSearchParams();
  const {
    tab: initialTab,
    code: initialCode,
    holdings: initialHoldingsQuery,
  } = readCalculatorParams(searchParams, defaultTab);

  // Squeeze calculator inputs
  const [ticker, setTicker] = useState(initialCode);
  const [tickerDraft, setTickerDraft] = useState(initialCode);
  const [sharesShortM, setSharesShortM] = useState(80);
  const [advM, setAdvM] = useState(8);
  const [priceAud, setPriceAud] = useState(3.5);
  const [shortPct, setShortPct] = useState(11.5);

  const { source, load } = useSqueezeFigures(initialCode, (figures) => {
    setSharesShortM(figures.sharesM);
    setAdvM(figures.volumeM);
    setPriceAud(figures.price);
    setShortPct(figures.shortPct);
  });

  // Reverse-DCF calculator inputs
  const [dcfTicker, setDcfTicker] = useState(initialCode);
  const [dcfTickerDraft, setDcfTickerDraft] = useState(initialCode);
  const [dcfMarketCapM, setDcfMarketCapM] = useState(2500);
  const [dcfNetDebtM, setDcfNetDebtM] = useState(150);
  const [dcfFcfM, setDcfFcfM] = useState(140);
  const [dcfSharesM, setDcfSharesM] = useState(250);

  // Meter custom ticker runs across Squeeze & Reverse-DCF tabs (anonymous 3 -> sign-in 10 -> Premium unlimited).
  const { gate: tickerGate, commit } = useCalculatorTicker(initialCode);

  const commitTicker = (raw: string, target: "squeeze" | "dcf") =>
    commit(raw, (code) => {
      if (target === "squeeze") {
        setTicker(code);
        setTickerDraft(code);
        // Leaving the field with the same code in it must not undo typed figures.
        if (code !== ticker) void load(code);
      } else {
        setDcfTicker(code);
        setDcfTickerDraft(code);
      }
    });

  const dcfSeed = useMemo<ReverseDcfSeed>(
    () =>
      customReverseDcfSeed({
        stockCode: dcfTicker,
        marketCapM: dcfMarketCapM,
        netDebtM: dcfNetDebtM,
        freeCashFlowM: dcfFcfM,
        sharesM: dcfSharesM,
        rbaRatePct,
        rbaAsOf,
      }),
    [dcfTicker, dcfMarketCapM, dcfNetDebtM, dcfFcfM, dcfSharesM, rbaRatePct, rbaAsOf],
  );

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
            <p className="col-span-full text-muted-foreground" role="status">
              {squeezeSourceText(source, ticker)}{" "}
              {(source.state === "example" || source.state === "failed") && (
                <button
                  type="button"
                  onClick={() => void load(ticker)}
                  className="font-medium text-foreground underline underline-offset-2"
                >
                  {source.state === "failed" ? "Try again" : `Use ${ticker}’s latest figures`}
                </button>
              )}
            </p>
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
            <p className="col-span-full text-muted-foreground">
              These figures are an example, not {dcfTicker}’s own: enter the ones you want to test. A
              version filled from its reports is on{" "}
              <Link
                href={`/shorts/${dcfTicker}/financials`}
                className="font-medium text-foreground underline underline-offset-2"
              >
                {dcfTicker}’s financials page
              </Link>
              .
            </p>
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
