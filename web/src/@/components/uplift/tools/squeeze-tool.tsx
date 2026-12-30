"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useCopied } from "~/@/hooks/use-copied";
import {
  buildSqueezeScenarioMatrix,
  simulateShortSqueeze,
  type SqueezeRiskTier,
} from "~/@/lib/shorts/squeeze-model";
import { money, price, priceRises } from "~/@/lib/uplift/calculators";
import { readCalculatorParams } from "~/app/calculators/calculator-inputs";
import { useCalculatorTicker } from "~/app/calculators/use-calculator-ticker";
import { squeezeSourceText, useSqueezeFigures } from "~/app/calculators/use-squeeze-figures";
import { fixed } from "../format";
import { BarList } from "../page/bar-list";
import { AnswerCard, Panel, RangeField, Tool } from "../page/tool";
import { Button, ChartCard, Section, TextLink } from "../primitives";
import { Limit, NumberField, TickerField, Usage, type Ticker } from "./fields";

const PRESSURE: Record<SqueezeRiskTier, string> = {
  low: "Low cover pressure.",
  moderate: "Moderate cover pressure.",
  elevated: "Elevated cover pressure.",
  high: "High squeeze sensitivity.",
};

const START = { participation: 20, volume: 1, covering: 50, rise: 20 };

/** The short squeeze calculator on its own page, opened on the code in the address. */
export function SqueezeCalculator() {
  return <Squeeze code={readCalculatorParams(useSearchParams(), "squeeze").code} />;
}

/** The same, before the address is known: what the page's HTML holds. */
export function Squeeze({ code = "ASX" }: { code?: string }) {
  return <SqueezeTool initialCode={code} ticker={useCalculatorTicker(code)} />;
}

export function SqueezeTool({ initialCode, ticker }: { initialCode: string; ticker: Ticker }) {
  const [code, setCode] = useState(initialCode);
  const [sharesM, setSharesM] = useState(80);
  const [volumeM, setVolumeM] = useState(8);
  const [sharePrice, setSharePrice] = useState(3.5);
  const [shortPct, setShortPct] = useState(11.5);
  const [participation, setParticipation] = useState(START.participation);
  const [volume, setVolume] = useState(START.volume);
  const [covering, setCovering] = useState(START.covering);
  const [rise, setRise] = useState(START.rise);
  const { copy, copied, failed } = useCopied();
  const { source, load } = useSqueezeFigures(initialCode, (figures) => {
    setSharesM(figures.sharesM);
    setVolumeM(figures.volumeM);
    setSharePrice(figures.price);
    setShortPct(figures.shortPct);
  });
  const choose = (next: string) => {
    setCode(next);
    // Leaving the field with the same code in it must not undo typed figures.
    if (next !== code) void load(next);
  };

  const position = {
    reportedShortPositions: sharesM * 1e6,
    averageDailyVolume20d: volumeM * 1e6,
    sharePriceAud: sharePrice,
    shortInterestPct: shortPct,
    forcedCoverPct: covering,
  };
  const result = simulateShortSqueeze({
    ...position,
    participationRatePct: participation,
    volumeMultiplier: volume,
  });
  const markets = buildSqueezeScenarioMatrix(position);
  const rises = priceRises(sharesM * 1e6, sharePrice, rise);
  const tested = rises.find((row) => row.rise === rise);

  const share = async () => {
    const url = `${window.location.origin}/calculators?tab=squeeze&code=${encodeURIComponent(code)}`;
    await copy(url);
  };

  const reset = () => {
    setParticipation(START.participation);
    setVolume(START.volume);
    setCovering(START.covering);
    setRise(START.rise);
  };

  return (
    <Tool
      side={
        <Panel
          title="Inputs"
          hint={<Usage gate={ticker.gate} />}
          note={
            <span role="status">
              {squeezeSourceText(source, code)}{" "}
              {source.state === "example" || source.state === "failed" ? (
                <Button size="sm" variant="ghost" onClick={() => void load(code)}>
                  {source.state === "failed" ? "Try again" : `Use ${code}’s latest figures`}
                </Button>
              ) : (
                <TextLink href={`/shorts/${code}`}>The {code} page</TextLink>
              )}
            </span>
          }
        >
          <TickerField code={code} ticker={ticker} onCode={choose} />
          <div className="sh-tools-nums">
            <NumberField label="Shares short" value={sharesM} min={0.1} unit="M" onChange={setSharesM} />
            <NumberField
              label="Average volume a day, 20 days"
              value={volumeM}
              min={0.05}
              unit="M"
              onChange={setVolumeM}
            />
            <NumberField label="Share price" value={sharePrice} min={0.01} prefix="$" onChange={setSharePrice} />
            <NumberField
              label="Short interest"
              value={shortPct}
              min={0.1}
              max={100}
              unit="%"
              onChange={setShortPct}
            />
          </div>
          <hr />
          <RangeField
            label="Share of volume shorts can use"
            value={participation}
            min={5}
            max={45}
            step={5}
            unit="%"
            hint="Buying much more than a fifth of a day’s volume usually moves the price."
            onChange={(next) => setParticipation(Math.min(45, next))}
          />
          <RangeField
            label="Volume, against normal"
            value={volume}
            min={0.5}
            max={5}
            step={0.25}
            unit="×"
            onChange={(next) => setVolume(Math.min(5, next))}
          />
          <RangeField
            label="Part of the position bought back"
            value={covering}
            min={20}
            max={100}
            step={10}
            unit="%"
            onChange={(next) => setCovering(Math.min(100, next))}
          />
          <RangeField
            label="Price rise to test"
            value={rise}
            min={0}
            max={100}
            step={5}
            unit="%"
            onChange={(next) => setRise(Math.min(100, next))}
          />
          <div className="sh-actions">
            <Button size="sm" icon={copied ? "check" : "share"} onClick={() => void share()}>
              {copied ? "Link copied" : failed ? "Copy failed" : "Share"}
            </Button>
            <Button size="sm" variant="ghost" icon="refresh" onClick={reset}>
              Reset the sliders
            </Button>
          </div>
        </Panel>
      }
      answer={
        <>
          <Limit gate={ticker.gate} />
          {result ? (
            <AnswerCard
              label={`Time for ${code} short sellers to buy back`}
              code={code}
              value={fixed(result.effectiveUnwindDays, 1)}
              unit=" trading days"
              items={[
                { label: "Days to cover, using all volume", value: fixed(result.baselineDaysToCover, 1) },
                {
                  label: `Short position, ${fixed(shortPct, 2)}% of shares`,
                  value: money(result.totalShortValueAud),
                },
                { label: `To buy back, ${covering}% of it`, value: money(result.forcedCoverValueAud) },
                { label: "Bought each day", value: money(result.dailyBuyPressureAud) },
                ...(tested
                  ? [{ label: `Paper loss if it rises ${rise}%`, value: money(tested.loss) }]
                  : []),
              ]}
            >
              To buy back {covering}% of the position, taking {participation}% of each day&apos;s trading at{" "}
              {volume}× normal volume. {PRESSURE[result.riskTier]}
            </AnswerCard>
          ) : (
            <p className="sh-card">Enter the shares sold short to run the calculator.</p>
          )}
        </>
      }
    >
      {markets.length > 0 && (
        <Section
          id="squeeze-markets"
          title="In four kinds of market"
          sub={`The same shares, with ${covering}% of the position bought back.`}
        >
          <div className="sh-table-wrap">
            <table className="sh-table">
              <caption>
                Based on ASIC reported short positions, published four trading days later, and 20-day average
                ASX volume. An illustration of liquidity under stress, not a forecast.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Market</th>
                  <th scope="col" className="is-num is-wide">
                    Share of volume
                  </th>
                  <th scope="col" className="is-num is-wide">
                    Volume
                  </th>
                  <th scope="col" className="is-num">
                    Trading days
                  </th>
                  <th scope="col">Pressure</th>
                </tr>
              </thead>
              <tbody>
                {markets.map((row) => (
                  <tr key={row.label}>
                    <th scope="row">{row.label.replace(/ \(.*$/, "")}</th>
                    <td className="is-num is-wide">{row.participationRatePct}%</td>
                    <td className="is-num is-wide">{row.volumeMultiplier}× normal</td>
                    <td className="is-num">{fixed(row.effectiveUnwindDays, 1)}</td>
                    <td className="sh-tools-cap">{row.riskTier}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}

      <ChartCard
        id="squeeze-loss"
        title="Paper loss for short sellers"
        sub={`The same ${sharesM.toLocaleString("en-AU")} million shares if the price rises. ${
          rise > 0 ? "The rise you are testing is marked." : ""
        }`}
        foot="Paper loss is shares short, times price, times the rise. It leaves out borrowing costs and dividends owed."
      >
        <BarList
          label="Paper loss at each price rise"
          items={rises.map((row) => ({
            key: String(row.rise),
            name: <span className="sh-num">+{row.rise}%</span>,
            value: row.loss,
            text: money(row.loss),
          }))}
          mark={tested ? String(rise) : null}
        />
      </ChartCard>

      <Section id="squeeze-steps" title="Every step">
        <div className="sh-table-wrap">
          <table className="sh-table">
            <thead>
              <tr>
                <th scope="col">Price rise</th>
                <th scope="col" className="is-num">
                  Share price
                </th>
                <th scope="col" className="is-num">
                  Cost to buy back
                </th>
                <th scope="col" className="is-num">
                  Paper loss
                </th>
              </tr>
            </thead>
            <tbody>
              {rises.map((row) => (
                <tr key={row.rise}>
                  <th scope="row" className="sh-num">
                    +{row.rise}%
                  </th>
                  <td className="is-num">{price(row.price)}</td>
                  <td className="is-num">{money(row.cost)}</td>
                  <td className="is-num">{money(row.loss)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </Tool>
  );
}
