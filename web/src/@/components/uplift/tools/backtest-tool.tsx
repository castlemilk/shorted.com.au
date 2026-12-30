"use client";

import { useId, useMemo } from "react";
import type { ShortBacktestResult, ShortRuleKind } from "~/@/lib/shorts/short-backtest-engine";
import { price } from "~/@/lib/uplift/calculators";
import {
  QUICK_TICKERS,
  RULE_OPTIONS,
  WAIT_OPTIONS,
  downsampleCurve,
  useShortBacktest,
} from "~/app/strategies/short-backtest/use-short-backtest";
import { cx, fixed, shortDate, signed } from "../format";
import { LineChart } from "../page/line-chart";
import { AnswerCard, Panel, RangeField, Tool } from "../page/tool";
import { Button, ButtonLink, ChartCard, Delta, FigureStrip, Icon, Section } from "../primitives";
import { Limit, Usage } from "./fields";

/** The three rules in words. Their ranges and defaults are `RULE_OPTIONS`. */
const RULES: Record<ShortRuleKind, { name: string; level: string; says: (level: string) => string }> = {
  cross_above_pct: {
    name: "Short interest crosses above a level",
    level: "Buy when short interest crosses",
    says: (level) => `short interest crosses above ${level}%`,
  },
  short_surge_20d: {
    name: "Short interest jumps in 20 days",
    level: "Buy when it is up by, in 20 days",
    says: (level) => `short interest is up ${level} points or more in 20 trading days`,
  },
  short_cover_drop: {
    name: "Short sellers are buying back",
    level: "Buy when it is down by, from its 20-day high",
    says: (level) =>
      `short interest is down ${level} points or more from a 20-day high of at least 2.5%`,
  },
};

const START = 10_000;
const FEW = 10;

const dollars = (value: number) =>
  `$${value.toLocaleString("en-AU", { maximumFractionDigits: 0 })}`;

/** The choices a menu offers, with the one from a shared link when it is none of them. */
const choices = (offered: readonly number[], value: number) =>
  offered.includes(value) ? offered : [...offered, value];

export function BacktestTool() {
  const test = useShortBacktest();
  const { activeCode: code, ruleMeta, threshold, holdSessions, lagSessions, roundTripBps, result } = test;
  const id = useId();
  const words = RULES[test.rule];
  const level = fixed(threshold, 1);

  return (
    <Tool
      side={
        <Panel
          title="The rule"
          hint={<Usage gate={test.tickerGate} />}
          note="Results change as you move a setting. A new stock is loaded when you press Run."
        >
          <form className="sh-tools-add" onSubmit={test.submit}>
            <div className="sh-field">
              <label className="sh-field-label" htmlFor={`${id}-code`}>
                ASX code
              </label>
              <input
                id={`${id}-code`}
                className="sh-input sh-tools-code"
                value={test.tickerInput}
                maxLength={6}
                placeholder="PLS"
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => test.setTickerInput(event.currentTarget.value.toUpperCase())}
              />
            </div>
            <Button type="submit" variant="primary" icon="backtest">
              Run
            </Button>
          </form>
          <div className="sh-tools-chips" role="group" aria-label="Stocks to try">
            {QUICK_TICKERS.map((one) => (
              <button
                key={one}
                type="button"
                className={cx("sh-tools-chip", "sh-num", one === code && "is-active")}
                aria-pressed={one === code}
                onClick={() => test.selectTicker(one)}
              >
                {one}
              </button>
            ))}
          </div>
          <hr />
          <Choice
            label="Buy when"
            value={test.rule}
            options={RULE_OPTIONS.map((option) => ({ value: option.id, label: RULES[option.id].name }))}
            onChange={(next) => {
              const option = RULE_OPTIONS.find((one) => one.id === next);
              if (option) test.changeRule(option.id);
            }}
          />
          <RangeField
            label={words.level}
            value={threshold}
            min={ruleMeta.min}
            max={ruleMeta.max}
            step={ruleMeta.step}
            unit={ruleMeta.unit.trim()}
            onChange={(next) => test.setThreshold(Math.min(ruleMeta.max, next))}
          />
          <RangeField
            label="Sell after"
            value={holdSessions}
            min={15}
            max={120}
            step={5}
            unit="trading days"
            onChange={(next) => test.setHoldSessions(Math.min(120, Math.round(next)))}
          />
          <div className="sh-tools-three">
            <Choice
              label="Report lag"
              value={String(lagSessions)}
              options={choices([4, 5, 0], lagSessions).map((days) => ({
                value: String(days),
                label: days === 0 ? "None" : `${days} days`,
              }))}
              onChange={(next) => test.setLagSessions(Number(next))}
            />
            <Choice
              label="Costs a trade"
              value={String(roundTripBps)}
              options={choices([0, 20, 50], roundTripBps).map((bps) => ({
                value: String(bps),
                label: `${bps / 100}%`,
              }))}
              onChange={(next) => test.setRoundTripBps(Number(next))}
            />
            <Choice
              label="Wait between"
              value={String(test.cooldownSessions)}
              options={WAIT_OPTIONS.map((days) => ({ value: String(days), label: `${days} days` }))}
              onChange={(next) => test.setCooldownSessions(Number(next))}
            />
          </div>
          <p className="sh-tools-summary">
            When {words.says(level)}, buy <b>{code}</b> at the close{" "}
            {lagSessions === 0 ? "that day" : `${lagSessions} trading days after the report date`}. Sell{" "}
            {holdSessions} trading days later. Costs take {roundTripBps / 100}% of each trade.
          </p>
          <div className="sh-actions">
            <Button
              size="sm"
              icon={test.shareCopied ? "check" : "share"}
              onClick={() => void test.copyShareLink()}
            >
              {test.shareLabel("Share this rule")}
            </Button>
            <ButtonLink
              size="sm"
              variant="ghost"
              icon="alert"
              href={`/alerts?stock=${encodeURIComponent(code)}`}
            >
              Alert on {code}
            </ButtonLink>
          </div>
        </Panel>
      }
      answer={
        <>
          <Limit gate={test.tickerGate} />
          {test.loading ? (
            <div className="sh-card sh-tools-wait" role="status" aria-busy>
              <span className="sh-visually-hidden">Loading {code}</span>
            </div>
          ) : test.error ? (
            <p className="sh-card" role="alert">
              {test.error}
            </p>
          ) : result ? (
            <Answer code={code} result={result} />
          ) : null}
        </>
      }
    >
      {/* As tall as a screen, so that the result does not push what follows down in view. */}
      {test.loading && <div className="sh-tools-wait sh-tools-wait--rest" aria-hidden />}
      {!test.loading && !test.error && result && (
        <>
          <Figures code={code} result={result} />
          <Curve code={code} result={result} />
          <Section
            id="backtest-trades"
            title={`Every trade, ${result.trades.length}`}
            sub={`${code}, from ${dollars(START)}. Bought ${
              lagSessions === 0 ? "on the report date" : `${lagSessions} trading days after the report date`
            }, less ${roundTripBps / 100}% a trade.`}
          >
            <div className="sh-tool-bar">
              <div className="sh-actions">
                <Button
                  size="sm"
                  icon="download"
                  disabled={result.trades.length === 0}
                  onClick={test.exportCsv}
                >
                  Export CSV
                </Button>
                <ButtonLink
                  size="sm"
                  variant="ghost"
                  icon="alert"
                  href={`/alerts?stock=${encodeURIComponent(code)}`}
                >
                  Alert on {code}
                </ButtonLink>
              </div>
              <Usage gate={test.exportGate} />
            </div>
            <Limit gate={test.exportGate} />
            {result.trades.length === 0 ? (
              <p className="sh-card">
                This rule never bought {code} at {level}
                {ruleMeta.unit}. Lower the level, or try another rule.
              </p>
            ) : (
              <Trades trades={result.trades} />
            )}
          </Section>
          {result.trades.length > 0 && result.trades.length < FEW && (
            <div className="sh-banner sh-banner--warn">
              <Icon name="info" size={18} />
              <div>
                <b>
                  {result.trades.length === 1 ? "One trade is" : `${result.trades.length} trades are`} not
                  evidence
                </b>
                <p className="sh-tools-note">
                  One stock can make any rule look good. Try it on other stocks before you trust it.
                </p>
              </div>
            </div>
          )}
        </>
      )}
      <p className="sh-tools-note">
        A hypothetical test on one stock, from official ASIC daily short position reports and daily adjusted
        closes. It leaves out dividends, borrowing costs and any effect on the price beyond the cost you set.
        Past hypothetical results do not predict future returns. Not financial advice.
      </p>
    </Tool>
  );
}

function Choice({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="sh-field">
      <label className="sh-field-label" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        className="sh-input"
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

const day = (iso: string | null) => (iso ? shortDate(iso, true) : "–");
const percent = (value: number | null) => (value === null ? "–" : `${signed(value, 1)}%`);

function Answer({ code, result }: { code: string; result: ShortBacktestResult }) {
  const { metrics } = result;
  return (
    <AnswerCard
      label="This rule returned"
      code={code}
      value={signed(metrics.totalReturnPct, 1)}
      unit="%"
      items={[
        { label: "Trades", value: String(metrics.tradeCount) },
        {
          label: "Made money",
          value: metrics.winRatePct === null ? "–" : `${fixed(metrics.winRatePct, 0)}%`,
        },
        { label: "Average trade", value: percent(metrics.avgNetReturnPct) },
        { label: "Worst fall from a high", value: percent(metrics.maxDrawdownPct) },
      ]}
    >
      from {day(result.firstDate)} to {day(result.latestDate)}. Holding {code} the whole time returned{" "}
      {percent(metrics.benchmarkReturnPct)}.
    </AnswerCard>
  );
}

function Figures({ code, result }: { code: string; result: ShortBacktestResult }) {
  const { metrics } = result;
  return (
    <FigureStrip
      label="The test in figures"
      items={[
        {
          label: `Against holding ${code}`,
          value: <Delta value={metrics.excessReturnPct} unit=" pp" decimals={1} of="price" />,
          sub: `Its worst fall was ${percent(metrics.benchmarkMaxDrawdownPct)}`,
        },
        {
          label: "Return a year",
          value: metrics.cagrPct === null ? "–" : signed(metrics.cagrPct, 1),
          unit: metrics.cagrPct === null ? undefined : "%",
          sub: "Compounded",
        },
        {
          label: "Profit factor",
          value: fixed(metrics.profitFactor, 2),
          sub: "All gains over all losses",
        },
        {
          label: "Time in the market",
          value: fixed(metrics.exposurePct, 0),
          unit: "%",
          sub: `Of ${result.alignedSessions.toLocaleString("en-AU")} trading days`,
        },
      ]}
    />
  );
}

function Curve({ code, result }: { code: string; result: ShortBacktestResult }) {
  const points = useMemo(() => downsampleCurve(result.equityCurve, 220), [result.equityCurve]);
  if (points.length < 2) return null;
  return (
    <ChartCard
      id="backtest-curve"
      title={`Growth of ${dollars(START)}`}
      sub="In cash while no trade is open, so flat stretches are days with no position."
      foot={`Source: ASX closes and ASIC short positions, ${day(result.firstDate)} to ${day(result.latestDate)}.`}
    >
      <LineChart
        label={`Value of ${dollars(START)} under this rule, against holding ${code}`}
        labels={points.map(({ date }) => date)}
        series={[
          { name: "This rule", slot: 1, values: points.map((point) => point.strategyEquity) },
          {
            name: `Hold ${code}`,
            slot: 8,
            dashed: true,
            values: points.map((point) => point.benchmarkEquity),
          },
        ]}
        format={dollars}
        zero={false}
        marks={[{ value: START, label: "Start" }]}
      />
    </ChartCard>
  );
}

function Trades({ trades }: { trades: ShortBacktestResult["trades"] }) {
  return (
    <div className="sh-table-wrap">
      <table className="sh-table">
        <caption>Newest first. Return is after costs. A trade still open is valued at the last close.</caption>
        <thead>
          <tr>
            <th scope="col" className="is-wide">
              #
            </th>
            <th scope="col" className="is-wide">
              Report
            </th>
            <th scope="col" className="is-num">
              Short then
            </th>
            <th scope="col">Bought</th>
            <th scope="col" className="is-num is-wide">
              Buy
            </th>
            <th scope="col">Sold</th>
            <th scope="col" className="is-num is-wide">
              Sell
            </th>
            <th scope="col" className="is-num is-wide">
              Days held
            </th>
            <th scope="col" className="is-num">
              Return
            </th>
          </tr>
        </thead>
        <tbody>
          {[...trades].reverse().map((trade) => (
            <tr key={trade.seq}>
              <td className="sh-rank sh-num is-wide">{trade.seq}</td>
              <td className="sh-tools-day is-wide">{day(trade.signalDate)}</td>
              <td className="is-num">{fixed(trade.signalShortPct, 2)}%</td>
              <td className="sh-tools-day">{day(trade.entryDate)}</td>
              <td className="is-num is-wide">{price(trade.entryPrice)}</td>
              <td className="sh-tools-day">
                {day(trade.exitDate)}
                {trade.open && ", open"}
              </td>
              <td className="is-num is-wide">{price(trade.exitPrice)}</td>
              <td className="is-num is-wide">{trade.sessionsHeld}</td>
              <td className="is-num">
                <Delta value={trade.netReturnPct} unit="%" decimals={1} of="price" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
