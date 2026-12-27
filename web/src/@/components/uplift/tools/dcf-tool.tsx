"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  initialScenarioGrowth,
  reverseDcfPresets,
} from "~/@/components/valuation/reverse-dcf-presets";
import { growthPath, money, price } from "~/@/lib/uplift/calculators";
import {
  buildDcfSensitivityMatrix,
  computeDcfFairValue,
  DEFAULT_TERMINAL_GROWTH_PCT,
  PROJECTION_YEARS,
  solveImpliedGrowthRate,
} from "~/@/lib/valuation/reverse-dcf";
import { customReverseDcfSeed, readCalculatorParams } from "~/app/calculators/calculator-inputs";
import { useCalculatorTicker } from "~/app/calculators/use-calculator-ticker";
import { cx, fixed, shortDate, signed } from "../format";
import { LineChart } from "../page/line-chart";
import { AnswerCard, Panel, PresetRow, RangeField, Tool } from "../page/tool";
import { FigureStrip } from "../figure-strip";
import { Button, ChartCard, Delta, Section } from "../primitives";
import { Limit, NumberField, TickerField, Usage, type Ticker } from "./fields";

export interface CashRate {
  rbaRatePct: number;
  rbaAsOf: string | null;
}

type PresetKey = "Bear" | "Market-implied" | "Bull";
const PRESETS = {
  Bear: { title: "Bear case", icon: "trend-down" },
  "Market-implied": { title: "What the price assumes", icon: "target" },
  Bull: { title: "Bull case", icon: "trend-up" },
} as const;

const YEARS = Array.from({ length: PROJECTION_YEARS }, (_, year) => `Year ${year + 1}`);
const millions = (value: number, decimals: number) =>
  `${value < 0 ? "−" : ""}$${Math.abs(value).toLocaleString("en-AU", {
    maximumFractionDigits: Math.min(1, decimals),
  })}M`;

/** The reverse DCF on its own page, opened on the code in the address. */
export function DcfCalculator(rate: CashRate) {
  return <Dcf code={readCalculatorParams(useSearchParams(), "dcf").code} {...rate} />;
}

/** The same, before the address is known: what the page's HTML holds. */
export function Dcf({ code = "ASX", ...rate }: CashRate & { code?: string }) {
  return <DcfTool initialCode={code} ticker={useCalculatorTicker(code)} {...rate} />;
}

export function DcfTool({
  initialCode,
  ticker,
  rbaRatePct,
  rbaAsOf,
}: CashRate & { initialCode: string; ticker: Ticker }) {
  const [code, setCode] = useState(initialCode);
  const [marketCapM, setMarketCapM] = useState(2500);
  const [netDebtM, setNetDebtM] = useState(150);
  const [freeCashFlowM, setFreeCashFlowM] = useState(140);
  const [sharesM, setSharesM] = useState(250);
  const seed = useMemo(
    () =>
      customReverseDcfSeed({
        stockCode: code,
        marketCapM,
        netDebtM,
        freeCashFlowM,
        sharesM,
        rbaRatePct,
        rbaAsOf,
      }),
    [code, marketCapM, netDebtM, freeCashFlowM, sharesM, rbaRatePct, rbaAsOf],
  );

  const [growth, setGrowth] = useState(() => initialScenarioGrowth(seed.impliedGrowthPct));
  const [wacc, setWacc] = useState(seed.defaultWaccPct);
  const [after, setAfter] = useState(seed.defaultTerminalGrowthPct);
  const [preset, setPreset] = useState<PresetKey | null>(null);

  const ready = seed.unavailableReason === null;
  const cash = freeCashFlowM * 1e6;
  const shares = seed.sharesOutstanding ?? 0;
  const sharePrice = seed.sharePriceAud ?? 0;
  const marketCap = seed.marketCapAud ?? 0;
  const implied = ready
    ? solveImpliedGrowthRate({
        baseCashFlow: cash,
        netDebt: seed.netDebt,
        marketCap,
        sharesOutstanding: shares,
        waccPct: wacc,
        terminalGrowthPct: after,
      })
    : null;
  const scenario = ready
    ? computeDcfFairValue({
        baseCashFlow: cash,
        netDebt: seed.netDebt,
        sharesOutstanding: shares,
        growthRatePct: growth,
        waccPct: wacc,
        terminalGrowthPct: after,
      })
    : null;
  const gap =
    scenario && sharePrice > 0 ? ((scenario.fairValuePerShare - sharePrice) / sharePrice) * 100 : null;
  const matrix = buildDcfSensitivityMatrix({
    seed,
    growthRatePct: growth,
    centerWaccPct: wacc,
    centerTerminalGrowthPct: after,
  });
  const presets = reverseDcfPresets(implied, seed.defaultWaccPct);

  const reset = () => {
    setGrowth(initialScenarioGrowth(seed.impliedGrowthPct));
    setWacc(seed.defaultWaccPct);
    setAfter(DEFAULT_TERMINAL_GROWTH_PCT);
    setPreset(null);
  };
  const choose = (key: PresetKey | null) => {
    const next = presets.find(({ label }) => label === key);
    if (!next) return reset();
    setGrowth(Number(next.g.toFixed(1)));
    setWacc(Number(next.w.toFixed(2)));
    setPreset(next.label);
  };
  /** A slider moved by hand is no longer the preset. */
  const own = (set: (value: number) => void) => (value: number) => {
    set(value);
    setPreset(null);
  };

  const rate = `${fixed(rbaRatePct, 2)}%${rbaAsOf ? ` as of ${shortDate(rbaAsOf, true)}` : ""}`;
  const paths = [
    ...(implied === null
      ? []
      : [{ name: "In the price", slot: 1 as const, values: growthPath(freeCashFlowM, implied, PROJECTION_YEARS) }]),
    ...(implied !== null && Math.abs(implied - growth) < 0.05
      ? []
      : [
          {
            name: "Your scenario",
            slot: 2 as const,
            values: growthPath(freeCashFlowM, growth, PROJECTION_YEARS),
          },
        ]),
    {
      name: "No growth",
      slot: 8 as const,
      dashed: true,
      values: growthPath(freeCashFlowM, 0, PROJECTION_YEARS),
    },
  ];

  return (
    <Tool
      side={
        <Panel
          title="Inputs"
          hint={<Usage gate={ticker.gate} />}
          note={`The figures here are an example to start from, not ${code}’s own. All are in Australian dollars.`}
        >
          <TickerField code={code} ticker={ticker} onCode={setCode} />
          <div className="sh-tools-nums">
            <NumberField
              label="Market value"
              value={marketCapM}
              min={1}
              prefix="$"
              unit="M"
              onChange={setMarketCapM}
            />
            <NumberField
              label="Net debt"
              value={netDebtM}
              prefix="$"
              unit="M"
              hint="Below zero for net cash."
              onChange={setNetDebtM}
            />
            <NumberField
              label="Free cash flow, last year"
              value={freeCashFlowM}
              prefix="$"
              unit="M"
              onChange={setFreeCashFlowM}
            />
            <NumberField label="Shares on issue" value={sharesM} min={1} unit="M" onChange={setSharesM} />
          </div>
          <hr />
          <RangeField
            label="Return you want each year"
            value={wacc}
            min={6.5}
            max={16}
            step={0.25}
            unit="%"
            hint={`The discount rate, or WACC. It starts from the RBA cash rate, ${rate}, plus a premium for owning shares.`}
            onChange={own((next) => setWacc(Math.min(16, next)))}
          />
          <RangeField
            label={`Growth after year ${PROJECTION_YEARS}`}
            value={after}
            min={0}
            max={4.5}
            step={0.25}
            unit="%"
            onChange={own((next) => setAfter(Math.min(4.5, next)))}
          />
          <RangeField
            label={`Your own growth rate, ${PROJECTION_YEARS} years`}
            value={growth}
            min={-15}
            max={35}
            step={0.5}
            unit="%"
            hint="Used for your scenario, not for the answer at the top."
            onChange={own((next) => setGrowth(Math.min(35, next)))}
          />
          <div className="sh-actions">
            <Button size="sm" variant="ghost" icon="refresh" onClick={reset}>
              Reset the sliders
            </Button>
          </div>
        </Panel>
      }
      answer={
        <>
          <Limit gate={ticker.gate} />
          <AnswerCard
            label="Growth in the price"
            code={code}
            value={!ready ? "–" : implied === null ? "Out of range" : signed(implied, 1)}
            unit={implied === null ? undefined : "% a year"}
            items={[
              { label: "Share price", value: price(sharePrice) },
              { label: "Company value, with debt", value: money(marketCap + seed.netDebt) },
              { label: "Free cash flow, last year", value: money(cash) },
              {
                label: "Free cash flow yield",
                value: marketCap > 0 ? `${signed((cash / marketCap) * 100, 1).replace("+", "")}%` : "–",
              },
            ]}
          >
            {!ready
              ? "Enter a free cash flow above zero. Without one, there is no growth rate to solve."
              : implied === null
                ? "No growth rate between −30% and +65% a year fits this price. Check the inputs."
                : `is the growth in free cash flow ${code}’s price assumes, every year for ${PROJECTION_YEARS} years, for a buyer who wants ${fixed(wacc, 2)}% a year.`}
          </AnswerCard>
        </>
      }
    >
      {ready && (
        <>
          <ChartCard
            id="dcf-path"
            title="Free cash flow the price assumes"
            sub={`Free cash flow each year if the price is right, against staying at ${money(cash)}.`}
            foot="The path is a calculation from the inputs, not a forecast."
          >
            <LineChart
              label={`Free cash flow for ${PROJECTION_YEARS} years, in millions of dollars`}
              labels={YEARS}
              series={paths}
              format={millions}
            />
          </ChartCard>

          <Section
            id="dcf-scenario"
            title="Your own scenario"
            sub={`What a share is worth if free cash flow grows ${signed(growth, 1)}% a year for ${PROJECTION_YEARS} years.`}
          >
            <PresetRow
              label="Start from a scenario"
              items={presets.map(({ label, g, w }) => ({
                key: label,
                ...PRESETS[label],
                body: `${signed(g, 1)}% growth, ${fixed(w, 2)}% return`,
              }))}
              active={preset}
              onChange={choose}
            />
            <FigureStrip
              label="Your scenario in figures"
              items={[
                {
                  label: "Fair value a share",
                  value: scenario ? price(scenario.fairValuePerShare) : "–",
                  sub: scenario ? "In your scenario" : "The return must be above the later growth",
                },
                {
                  label: "Against the price",
                  value: gap === null ? "–" : <Delta value={gap} unit="%" decimals={1} of="price" />,
                  sub: `Share price ${price(sharePrice)}`,
                },
                {
                  label: `Value after year ${PROJECTION_YEARS}`,
                  value: scenario ? fixed(scenario.terminalSharePct, 0) : "–",
                  unit: scenario ? "%" : undefined,
                  sub: "Of company value",
                },
              ]}
            />
          </Section>

          {matrix && (
            <Section
              id="dcf-sensitivity"
              title="How sensitive it is"
              sub="Press a pair of assumptions to use it."
            >
              <div className="sh-table-wrap">
                <table className="sh-table sh-tools-grid">
                  <caption>
                    Fair value a share at {signed(growth, 1)}% growth, and how far that is from the share price.
                    The pair in use is outlined.
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Return you want</th>
                      {matrix.terminalGrowthSteps.map((step) => (
                        <th key={step} scope="col" className="is-num">
                          Then {fixed(step, step % 0.5 ? 2 : 1)}%
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {matrix.rows.map((cells, row) => {
                      const step = matrix.waccSteps[row];
                      return (
                        <tr key={step}>
                          <th scope="row" className="sh-num">
                            {fixed(step, 2)}%
                          </th>
                          {cells.map((cell) => (
                            <td key={cell.terminalGrowthPct} className="is-num">
                              <button
                                type="button"
                                className={cx("sh-tools-cell", cell.isActive && "is-active")}
                                aria-pressed={cell.isActive}
                                aria-label={
                                  cell.fairValuePerShare === null
                                    ? "The return must be above the later growth"
                                    : `Return ${fixed(cell.waccPct, 2)}%, then ${fixed(cell.terminalGrowthPct, 2)}% growth: ${price(cell.fairValuePerShare)} a share, ${signed(cell.upsidePct, 1)}% against the price`
                                }
                                disabled={cell.fairValuePerShare === null}
                                onClick={() => {
                                  setWacc(cell.waccPct);
                                  setAfter(cell.terminalGrowthPct);
                                  setPreset(null);
                                }}
                              >
                                <span>{price(cell.fairValuePerShare)}</span>
                                {cell.upsidePct !== null && (
                                  <small className={cell.upsidePct >= 0 ? "is-up" : "is-down"}>
                                    {signed(cell.upsidePct, 0)}%
                                  </small>
                                )}
                              </button>
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="sh-tools-note">
                A {PROJECTION_YEARS}-year discounted cash flow, using free cash flow and net debt of{" "}
                {money(seed.netDebt)}. A general illustration, not financial advice.
              </p>
            </Section>
          )}
        </>
      )}
    </Tool>
  );
}
