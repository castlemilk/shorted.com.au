"use client";

import { useEffect, useId, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { usePortfolioStress } from "~/@/components/valuation/use-portfolio-stress";
import { planPricePerMonth } from "~/@/config/pricing";
import {
  PORTFOLIO_PRESETS,
  type HoldingCrowdingTier,
  type PortfolioHoldingInput,
  type PortfolioStockReference,
} from "~/@/lib/valuation/portfolio-stress";
import { readCalculatorParams } from "~/app/calculators/calculator-inputs";
import { cx, fixed, shortDate, signed } from "../format";
import type { IconName } from "../icons";
import { BarList } from "../page/bar-list";
import { StockCell } from "../page/stock-cell";
import { AnswerCard, Panel, PresetRow, RangeField, Tool, type Preset } from "../page/tool";
import { Button, ButtonLink, ChartCard, Delta, Icon, Section } from "../primitives";
import { StockLogo } from "../stock-logo";
import { Limit, NumberField, Usage } from "./fields";

export interface StressData {
  references: readonly PortfolioStockReference[];
  asOf: string | null;
}

const LEVEL: Record<HoldingCrowdingTier, string> = {
  low: "Low",
  moderate: "Moderate",
  elevated: "Elevated",
  crowded: "Crowded",
};
const BASKETS: Record<string, { title: string; icon: IconName }> = {
  "lithium-squeeze": { title: "Lithium and battery", icon: "bolt" },
  "asx-core": { title: "ASX large caps", icon: "company" },
  "retail-cyclicals": { title: "Retail and consumer", icon: "grid" },
  "uranium-energy": { title: "Uranium and energy", icon: "layers" },
};
const OWN = "own";
const MOVES = [-20, -10, 15, 30];

const same = (a: readonly PortfolioHoldingInput[], b: readonly PortfolioHoldingInput[]) =>
  a.length === b.length &&
  a.every(({ code, weight }, index) => code === b[index]?.code && weight === b[index]?.weight);

/** The portfolio stress test on its own page, opened on the holdings in the address. */
export function StressCalculator(data: StressData) {
  const { holdings } = readCalculatorParams(useSearchParams(), "portfolio");
  return <StressTool {...data} shared={holdings} />;
}

export function StressTool({ references, asOf, shared = null }: StressData & { shared?: string | null }) {
  const {
    holdings,
    setHoldings,
    analysis,
    crowdedShockPct: move,
    setCrowdedShockPct: setMove,
    newCode,
    setNewCode,
    newWeight,
    setNewWeight,
    addHolding,
    pasteText,
    setPasteText,
    showPaste,
    setShowPaste,
    applyPaste,
    copiedLink,
    copyShareLink,
    copiedMd,
    copyMarkdown,
    downloadCsv,
    gate,
  } = usePortfolioStress({ references, asOf, initialQueryHoldings: shared });
  const id = useId();
  const paste = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (showPaste) paste.current?.focus();
  }, [showPaste]);

  const rows = analysis.holdings;
  /** Without ASIC's figures every holding would count as 0% short, and the list as low risk. */
  const known = references.length > 0 || holdings.every(({ customShortPct }) => customShortPct !== undefined);
  const byCode = new Map(rows.map((row) => [row.code, row]));
  const basket = PORTFOLIO_PRESETS.find((preset) => same(preset.holdings, holdings));
  const presets: Preset<string>[] = [
    ...PORTFOLIO_PRESETS.map((preset) => ({
      key: preset.id,
      title: BASKETS[preset.id]?.title ?? preset.label,
      icon: BASKETS[preset.id]?.icon,
      body: preset.holdings.map(({ code }) => code).join(", "),
    })),
    { key: OWN, title: "Your own list", icon: "plus", body: "Paste codes and weights" },
  ];
  const choose = (key: string | null) => {
    if (key === OWN) return setShowPaste(true);
    const next = PORTFOLIO_PRESETS.find((preset) => preset.id === key);
    if (next) setHoldings([...next.holdings]);
    setShowPaste(false);
  };
  const change = (code: string, next: Partial<PortfolioHoldingInput>) =>
    setHoldings((all) => all.map((one) => (one.code.toUpperCase() === code ? { ...one, ...next } : one)));
  const source = `ASIC short positions${
    asOf ? ` as of ${shortDate(asOf, true)}` : ""
  }, published four trading days later.`;
  const first = rows[0];

  return (
    <>
      <PresetRow
        label="Start from a list"
        items={presets}
        active={showPaste ? OWN : (basket?.id ?? null)}
        onChange={choose}
      />
      <Tool
        side={
          <Panel
            title="Holdings"
            hint={`${rows.length} ${rows.length === 1 ? "stock" : "stocks"}`}
            note="Weights can be percentages or dollar amounts. They are scaled to 100% for you."
          >
            {showPaste && (
              <div className="sh-field">
                <label className="sh-field-label" htmlFor={`${id}-paste`}>
                  One holding to a line
                </label>
                <textarea
                  id={`${id}-paste`}
                  ref={paste}
                  className="sh-input sh-tools-paste"
                  rows={4}
                  value={pasteText}
                  placeholder={"PLS 30\nLTR 25\nBHP 25\nWES 20"}
                  spellCheck={false}
                  onChange={(event) => setPasteText(event.currentTarget.value)}
                />
                <p className="sh-field-hint">PLS 25, BHP, 35% and CBA $20000 all work, and so does a CSV.</p>
                <div className="sh-actions">
                  <Button size="sm" variant="primary" onClick={applyPaste}>
                    Load holdings
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setShowPaste(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}
            {holdings.length > 0 && (
              <ul className="sh-tools-holdings" aria-label="Your holdings">
                {holdings.map((holding) => {
                  const code = holding.code.toUpperCase();
                  const row = byCode.get(code);
                  return (
                    <li key={code}>
                      <NumberField
                        label={
                          <span className="sh-tools-holding">
                            <b>{code}</b>
                            <span>{row ? `${fixed(row.normalizedWeightPct, 1)}% of the list` : ""}</span>
                          </span>
                        }
                        name={`${code} weight`}
                        value={holding.weight}
                        min={0.1}
                        after={
                          <button
                            type="button"
                            className="sh-tools-remove"
                            aria-label={`Remove ${code}`}
                            onClick={() =>
                              setHoldings((all) => all.filter((one) => one.code.toUpperCase() !== code))
                            }
                          >
                            <Icon name="close" size={14} />
                          </button>
                        }
                        onChange={(weight) => change(code, { weight })}
                      />
                      {row && !row.isLiveMatched && (
                        <NumberField
                          label="Short interest"
                          name={`${code} short interest`}
                          value={row.shortPct}
                          min={0}
                          max={100}
                          unit="%"
                          hint={
                            references.length > 0
                              ? "Outside the hundred most shorted. Enter its figure if you know it."
                              : "Enter its figure if you know it."
                          }
                          onChange={(customShortPct) => change(code, { customShortPct })}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <form className="sh-tools-add" onSubmit={addHolding}>
              <div className="sh-field">
                <label className="sh-field-label" htmlFor={`${id}-code`}>
                  Add a stock
                </label>
                <input
                  id={`${id}-code`}
                  className="sh-input sh-tools-code"
                  value={newCode}
                  placeholder="ZIP"
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => setNewCode(event.currentTarget.value.toUpperCase().slice(0, 5))}
                />
              </div>
              <div className="sh-field">
                <label className="sh-field-label" htmlFor={`${id}-weight`}>
                  Weight
                </label>
                <input
                  id={`${id}-weight`}
                  className="sh-input sh-num"
                  type="number"
                  min={0.1}
                  step="any"
                  value={newWeight}
                  onChange={(event) => setNewWeight(event.currentTarget.value)}
                />
              </div>
              <Button type="submit" icon="plus">
                Add
              </Button>
            </form>
            <hr />
            <RangeField
              label="Move in crowded stocks"
              value={move}
              min={-40}
              max={60}
              step={5}
              unit="%"
              hint="A squeeze up, or a fall, in every holding that is 5% short or more."
              onChange={(next) => setMove(Math.min(60, next))}
            />
            <div className="sh-tools-chips" role="group" aria-label="Moves to try">
              {MOVES.map((value) => (
                <button
                  key={value}
                  type="button"
                  className={cx("sh-tools-chip", "sh-num", value === move && "is-active")}
                  aria-pressed={value === move}
                  onClick={() => setMove(value)}
                >
                  {signed(value, 0)}%
                </button>
              ))}
            </div>
          </Panel>
        }
        answer={
          rows.length > 0 && !known ? (
            <p className="sh-card" role="status">
              ASIC’s figures did not load, so this list’s short interest is not known. Please try again
              shortly, or enter each stock’s short interest yourself.
            </p>
          ) : rows.length > 0 ? (
            <AnswerCard
              label="Short interest across this list"
              value={fixed(analysis.weightedShortPct, 2)}
              unit="%"
              items={[
                {
                  label: "In stocks 5% short or more",
                  value: `${fixed(analysis.crowded5PctWeight, 1)}%`,
                },
                {
                  label: "In stocks 10% short or more",
                  value: `${fixed(analysis.crowded10PctWeight, 1)}%`,
                },
                { label: "Days to cover, weighted", value: fixed(analysis.weightedDaysToCover, 1) },
                { label: "Longest to cover, one stock", value: fixed(analysis.maxDaysToCover, 1) },
                {
                  label: `If crowded stocks move ${signed(move, 0)}%`,
                  value: (
                    <Delta value={analysis.crowdedShockImpactPct} unit="%" decimals={2} of="price" />
                  ),
                },
              ]}
            >
              weighted by holding. That is {analysis.riskTier} risk from crowded shorts.{" "}
              {analysis.matchedCount} of {rows.length} are matched to the latest ASIC figures.
            </AnswerCard>
          ) : (
            <p className="sh-card">Add a stock, or start from one of the lists above.</p>
          )
        }
      >
        <div className="sh-tool-bar">
          <div className="sh-actions">
            <Button size="sm" icon={copiedLink ? "check" : "share"} onClick={() => void copyShareLink()}>
              {copiedLink ? "Link copied" : "Share this list"}
            </Button>
            <Button size="sm" icon={copiedMd ? "check" : "copy"} onClick={() => void copyMarkdown()}>
              {copiedMd ? "Copied" : "Copy as Markdown"}
            </Button>
            <Button size="sm" icon="download" onClick={downloadCsv}>
              CSV
            </Button>
          </div>
          <Usage gate={gate} />
        </div>
        <Limit gate={gate} />

        {rows.length > 0 && known && (
          <>
            <ChartCard
              id="stress-parts"
              title="Where the short interest comes from"
              sub={`Each holding’s part of the ${fixed(analysis.weightedShortPct, 2)}%: its weight times its short interest.`}
              foot={`Source: ${source}`}
            >
              <BarList
                label="Each holding’s part of the short interest"
                items={[...rows]
                  .sort((a, b) => b.weightedShortContribution - a.weightedShortContribution)
                  .map((row) => ({
                    key: row.code,
                    name: (
                      <>
                        <StockLogo code={row.code} size={20} />
                        <span className="sh-num">{row.code}</span>
                      </>
                    ),
                    value: row.weightedShortContribution,
                    text: `${fixed(row.weightedShortContribution, 2)} pp`,
                  }))}
              />
            </ChartCard>

            <Section id="stress-holdings" title="Holding by holding">
              <div className="sh-table-wrap">
                <table className="sh-table">
                  <caption>
                    {source} Days to cover are at 20-day average volume, where they are known. Crowded is 10%
                    short or more, elevated 5% and moderate 2%.
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Stock</th>
                      <th scope="col" className="is-num is-wide">
                        Weight
                      </th>
                      <th scope="col" className="is-num">
                        Short
                      </th>
                      <th scope="col" className="is-num is-wide">
                        Change, 4 weeks
                      </th>
                      <th scope="col" className="is-num is-wide">
                        Days to cover
                      </th>
                      <th scope="col">Level</th>
                      <th scope="col">
                        <span className="sh-visually-hidden">Alert</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.code}>
                        <th scope="row">
                          <StockCell code={row.code} name={row.name === row.code ? undefined : row.name} />
                        </th>
                        <td className="is-num is-wide">{fixed(row.normalizedWeightPct, 1)}%</td>
                        <td className="is-num">{fixed(row.shortPct, 2)}%</td>
                        <td className="is-num is-wide">
                          {row.shortPctChange4w === null ? "–" : <Delta value={row.shortPctChange4w} />}
                        </td>
                        <td className="is-num is-wide">{fixed(row.daysToCover, 1)}</td>
                        <td>{LEVEL[row.crowdingTier]}</td>
                        <td>
                          <ButtonLink
                            size="sm"
                            variant="ghost"
                            icon="alert"
                            href={`/alerts?stock=${encodeURIComponent(row.code)}&threshold=${row.shortPct.toFixed(1)}`}
                            aria-label={`Set a short interest alert for ${row.code}`}
                          >
                            Alert
                          </ButtonLink>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>

            {gate.tier !== "premium" && (
              <aside className="sh-card sh-tools-next">
                {gate.tier === "anonymous" ? (
                  <>
                    <p>
                      <b>Keep this list with a free account.</b> Save your holdings as a portfolio, get five
                      exports every 30 days and follow the daily ASIC changes.
                    </p>
                    <ButtonLink
                      href="/signin?callbackUrl=%2Fcalculators%3Ftab%3Dportfolio"
                      variant="primary"
                      iconRight="arrow-right"
                    >
                      Sign in free
                    </ButtonLink>
                  </>
                ) : (
                  <>
                    <p>
                      <b>Have it watched for you, {planPricePerMonth("premium")}.</b> Get an email when{" "}
                      {first?.code} or any other holding crosses your short interest level, with unlimited
                      exports.
                    </p>
                    <div className="sh-actions">
                      <ButtonLink
                        href={`/alerts?stock=${encodeURIComponent(first?.code ?? "")}`}
                        variant="primary"
                        iconRight="arrow-right"
                      >
                        Set an alert
                      </ButtonLink>
                      <ButtonLink href="/pricing">Plans</ButtonLink>
                    </div>
                  </>
                )}
              </aside>
            )}
          </>
        )}
      </Tool>
    </>
  );
}
