"use client";

import { useId, useState, type ReactNode } from "react";
import {
  depositReading,
  fmtDuration,
  payoffDate,
} from "~/@/components/housing/calculators/calc-text";
import { fmtAUD, fmtAUDShort } from "~/@/components/housing/calculators/calc-ui";
import { amortise, monthsToDeposit } from "~/@/lib/housing/mortgage-math";
import { rentVsBuy } from "~/@/lib/housing/rent-vs-buy";
import {
  STAMP_DUTY_STATES,
  calculateStampDuty,
  isStampDutyState,
  stampDutyInfo,
  type StampDutyState,
} from "~/@/lib/housing/stamp-duty";
import { STATE_NAMES } from "~/@/lib/housing/states";
import { LineChart } from "../page/line-chart";
import { AnswerCard, Panel, RangeField, Tool } from "../page/tool";
import { ChartCard, Disclosure, Icon, Section } from "../primitives";
import { RangePicker } from "../range-picker";
import { Facts } from "./parts";

/**
 * The four calculators of /housing/calculators. The sums, the limits of each input and the
 * wording are the current page's; only the look is new.
 */

/** A slider whose typed figure stays within its limits. */
function Field({
  onChange,
  max,
  ...rest
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  prefix?: string;
  hint?: ReactNode;
  onChange: (value: number) => void;
}) {
  return <RangeField {...rest} max={max} onChange={(value) => onChange(Math.min(max, value))} />;
}

const Price = ({ value, onChange }: { value: number; onChange: (value: number) => void }) => (
  <Field
    label="Property price"
    prefix="$"
    value={value}
    min={100_000}
    max={5_000_000}
    step={10_000}
    onChange={onChange}
  />
);

function StateField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: StampDutyState;
  onChange: (state: StampDutyState) => void;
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
        onChange={(event) => {
          const next = event.currentTarget.value;
          if (isStampDutyState(next)) onChange(next);
        }}
      >
        {STAMP_DUTY_STATES.map((state) => (
          <option key={state} value={state}>
            {STATE_NAMES[state]}
          </option>
        ))}
      </select>
    </div>
  );
}

const Disclaimer = ({ children }: { children?: ReactNode }) => (
  <p className="sh-pl-foot">
    Estimates only, not financial advice; excludes LMI, fees; verify duty with your state revenue
    office. {children}
  </p>
);

/** The better or worse of two outcomes. The words beside it say which. */
const Tone = ({ good, children }: { good: boolean; children: ReactNode }) => (
  <span className={good ? "sh-pl-good" : "sh-pl-bad"}>{children}</span>
);

const yearLabels = (years: number) =>
  Array.from({ length: years + 1 }, (_, year) => (year === 0 ? "Start" : `Year ${year}`));

export function Mortgage({ initialLoan }: { initialLoan: number }) {
  const [loan, setLoan] = useState(initialLoan);
  const [rate, setRate] = useState(6);
  const [termYears, setTermYears] = useState(30);
  const [extraMonthly, setExtraMonthly] = useState(0);
  const [lumpSum, setLumpSum] = useState(0);
  const [lumpSumYear, setLumpSumYear] = useState(5);
  const [offset, setOffset] = useState(0);

  const terms = { principal: loan, annualRatePct: rate, termYears };
  const hasExtras = extraMonthly > 0 || lumpSum > 0 || offset > 0;
  const baseline = amortise(terms);
  const scenario = hasExtras
    ? amortise({ ...terms, extraMonthly, lumpSum, lumpSumYear, offsetBalance: offset })
    : null;
  const active = scenario ?? baseline;
  const monthsCut = scenario ? baseline.months - scenario.months : 0;
  const years = Math.ceil(baseline.months / 12);
  const yearly = (balances: readonly number[]) =>
    Array.from({ length: years + 1 }, (_, year) => balances[year * 12] ?? 0);

  return (
    <Section
      id="mortgage"
      title="Mortgage simulator"
      sub="Standard monthly amortisation. Extra repayments and a one-off lump sum shorten the schedule; an offset balance reduces the interest-bearing principal each month while your repayment stays the same."
    >
      <Tool
        side={
          <Panel title="Your loan">
            <Field
              label="Loan amount"
              prefix="$"
              value={loan}
              min={50_000}
              max={3_000_000}
              step={10_000}
              onChange={setLoan}
            />
            <Field
              label="Interest rate"
              unit="%"
              value={rate}
              min={1}
              max={12}
              step={0.05}
              onChange={setRate}
            />
            <Field
              label="Loan term"
              unit="yrs"
              value={termYears}
              min={10}
              max={35}
              step={1}
              onChange={(next) => setTermYears(Math.round(next))}
            />
            <Field
              label="Extra repayment a month"
              prefix="$"
              value={extraMonthly}
              min={0}
              max={5_000}
              step={50}
              onChange={setExtraMonthly}
            />
            <Field
              label="One-off lump sum"
              prefix="$"
              value={lumpSum}
              min={0}
              max={500_000}
              step={5_000}
              onChange={setLumpSum}
            />
            {lumpSum > 0 && (
              <Field
                label="Lump sum paid in year"
                value={lumpSumYear}
                min={1}
                max={termYears}
                step={1}
                onChange={(next) => setLumpSumYear(Math.round(next))}
              />
            )}
            <Field
              label="Offset balance"
              prefix="$"
              value={offset}
              min={0}
              max={500_000}
              step={5_000}
              onChange={setOffset}
            />
          </Panel>
        }
        answer={
          <AnswerCard
            label="Monthly repayment"
            value={fmtAUD(baseline.monthlyPayment + extraMonthly)}
            unit="a month"
            items={[
              {
                label: `Total interest over ${fmtDuration(active.months)}`,
                value: fmtAUDShort(active.totalInterest),
              },
              { label: "Paid off", value: payoffDate(active.months) },
              ...(scenario
                ? [
                    { label: "Paid off without extras", value: payoffDate(baseline.months) },
                    {
                      label: "Interest saved vs baseline",
                      value: (
                        <Tone good>
                          {fmtAUDShort(
                            Math.max(0, baseline.totalInterest - scenario.totalInterest),
                          )}
                        </Tone>
                      ),
                    },
                    {
                      label: "Time cut from the loan",
                      value: monthsCut > 0 ? <Tone good>{fmtDuration(monthsCut)}</Tone> : "None",
                    },
                  ]
                : [{ label: "Schedule", value: `${termYears} years` }]),
            ]}
          >
            {extraMonthly > 0
              ? `${fmtAUD(baseline.monthlyPayment)} plus ${fmtAUD(extraMonthly)} extra.`
              : "Principal and interest."}
          </AnswerCard>
        }
      >
        <ChartCard
          id="mortgage-balance"
          title="What you still owe"
          sub="The loan balance at the end of each year."
        >
          <LineChart
            label="Remaining loan balance over time, baseline versus with extra repayments"
            labels={yearLabels(years)}
            format={fmtAUDShort}
            series={[
              { name: "Baseline", values: yearly(baseline.balances), slot: scenario ? 8 : 1 },
              ...(scenario
                ? [
                    {
                      name: "With extras / offset",
                      values: yearly(scenario.balances),
                      slot: 1 as const,
                    },
                  ]
                : []),
            ]}
          />
        </ChartCard>
        <Facts
          columns
          items={([1, 2, 3] as const).map((points) => {
            const payment = amortise({ ...terms, annualRatePct: rate + points }).monthlyPayment;
            return {
              label: `If rates rise ${points}%, to ${(rate + points).toFixed(2)}%`,
              value: fmtAUD(payment),
              note: `+${fmtAUD(payment - baseline.monthlyPayment)}/mo`,
            };
          })}
          foot="Your monthly repayment at each rate."
        />
      </Tool>
      <Disclaimer>
        Assumes a constant rate and a constant offset balance; real loans reprice and compound
        slightly differently by lender.
      </Disclaimer>
    </Section>
  );
}

const DEPOSITS = ["5", "10", "15", "20"] as const;

export function Deposit({
  initialPrice,
  initialState,
}: {
  initialPrice: number;
  initialState: StampDutyState;
}) {
  const [price, setPrice] = useState(initialPrice);
  const [depositPct, setDepositPct] = useState<(typeof DEPOSITS)[number]>("20");
  const [currentSavings, setCurrentSavings] = useState(50_000);
  const [monthlySaving, setMonthlySaving] = useState(2_000);
  const [savingsRate, setSavingsRate] = useState(4.5);
  const [includeDuty, setIncludeDuty] = useState(false);

  const deposit = (price * Number(depositPct)) / 100;
  const duty = includeDuty ? calculateStampDuty(initialState, price) : 0;
  const target = deposit + duty;
  const months = monthsToDeposit({
    target,
    currentSavings,
    monthlySaving,
    annualRatePct: savingsRate,
  });
  const { when, sub } = depositReading(months);

  return (
    <Section
      id="deposit"
      title="Years to a deposit"
      sub="How long until your savings reach the deposit, with interest compounding monthly. Optionally fold the state's stamp duty into the target."
    >
      <Tool
        side={
          <Panel title="Your savings">
            <Price value={price} onChange={setPrice} />
            <div className="sh-field">
              <span className="sh-field-label" aria-hidden>
                Deposit
              </span>
              <RangePicker
                label="Deposit percentage"
                options={DEPOSITS.map((value) => ({ value, label: `${value}%` }))}
                value={depositPct}
                onChange={setDepositPct}
              />
            </div>
            <Field
              label="Current savings"
              prefix="$"
              value={currentSavings}
              min={0}
              max={1_000_000}
              step={5_000}
              onChange={setCurrentSavings}
            />
            <Field
              label="Saving a month"
              prefix="$"
              value={monthlySaving}
              min={0}
              max={20_000}
              step={100}
              onChange={setMonthlySaving}
            />
            <Field
              label="Savings interest rate"
              unit="%"
              value={savingsRate}
              min={0}
              max={8}
              step={0.1}
              onChange={setSavingsRate}
            />
            <label className="sh-pl-check">
              <input
                type="checkbox"
                checked={includeDuty}
                onChange={(event) => setIncludeDuty(event.currentTarget.checked)}
              />
              Include {initialState} stamp duty in the target
            </label>
          </Panel>
        }
      >
        <AnswerCard
          label="Time to deposit"
          value={months === null ? <Tone good={false}>{when}</Tone> : when}
          items={[
            {
              label: `Savings target, ${depositPct}% deposit${includeDuty ? ` + ${fmtAUDShort(duty)} duty` : ""}`,
              value: fmtAUDShort(target),
            },
            {
              label: `Deposit required, ${depositPct}% of ${fmtAUDShort(price)}`,
              value: fmtAUD(deposit),
            },
            {
              label: "Still to save, before interest earned",
              value: fmtAUD(Math.max(0, target - currentSavings)),
            },
          ]}
        >
          {sub.charAt(0).toUpperCase() + sub.slice(1)}.
        </AnswerCard>
        {Number(depositPct) < 20 && (
          <p className="sh-pl-foot">
            Below a 20% deposit most lenders charge Lenders Mortgage Insurance (not modelled here)
            unless you use a guarantor or a government scheme.
          </p>
        )}
      </Tool>
      <Disclaimer />
    </Section>
  );
}

export function StampDuty({
  initialPrice,
  initialState,
}: {
  initialPrice: number;
  initialState: StampDutyState;
}) {
  const [state, setState] = useState(initialState);
  const [price, setPrice] = useState(initialPrice);
  const duty = calculateStampDuty(state, price);
  const info = stampDutyInfo(state);

  return (
    <Section
      id="stamp-duty"
      title="Stamp duty by state"
      sub="Owner-occupier duty at general rates for the 2025–26 schedules. First-home-buyer and other concessions can substantially reduce this. They are flagged below, not calculated."
    >
      <Tool
        side={
          <Panel title="Your purchase">
            <StateField label="State or territory" value={state} onChange={setState} />
            <Price value={price} onChange={setPrice} />
          </Panel>
        }
      >
        <AnswerCard
          label={`${state} stamp duty`}
          value={fmtAUD(duty)}
          items={[
            {
              label: "Effective rate, duty as a share of the price",
              value: `${(price > 0 ? (duty / price) * 100 : 0).toFixed(2)}%`,
            },
            { label: "Price", value: fmtAUD(price) },
          ]}
        >
          {STATE_NAMES[state]}
        </AnswerCard>
        <p className="sh-card sh-pl-concession">
          {info.concessionNote}{" "}
          <a className="sh-lnk" href={info.sourceUrl} target="_blank" rel="noopener noreferrer">
            Source <Icon name="external" size={14} label="opens in a new tab" />
          </a>
        </p>
      </Tool>
      <Disclaimer />
    </Section>
  );
}

const plural = (years: number) => `${years} yr${years === 1 ? "" : "s"}`;

export function RentVsBuy({
  initialPrice,
  initialState,
}: {
  initialPrice: number;
  initialState: StampDutyState;
}) {
  const [price, setPrice] = useState(initialPrice);
  const [weeklyRent, setWeeklyRent] = useState(650);
  const [depositPct, setDepositPct] = useState(20);
  const [rate, setRate] = useState(6);
  const [horizon, setHorizon] = useState(10);
  const [state, setState] = useState(initialState);
  const [appreciation, setAppreciation] = useState(4);
  const [rentInflation, setRentInflation] = useState(3);
  const [investmentReturn, setInvestmentReturn] = useState(6);
  const [ownershipCost, setOwnershipCost] = useState(1.5);

  const result = rentVsBuy({
    price,
    depositPct,
    state,
    mortgageRatePct: rate,
    weeklyRent,
    horizonYears: horizon,
    appreciationPct: appreciation,
    rentInflationPct: rentInflation,
    investmentReturnPct: investmentReturn,
    ownershipCostPct: ownershipCost,
  });
  const ahead = result.difference >= 0;
  const breakeven = result.breakevenYear;

  return (
    <Section
      id="rent-vs-buy"
      title="Rent vs buy"
      sub="Buying builds equity but sinks cash into a deposit, stamp duty, interest and upkeep. Renting frees that money to invest. On an equal-budget basis, this projects each path's net worth over your horizon, and when (if) buying overtakes renting."
    >
      <Tool
        side={
          <Panel title="Your choice">
            <Price value={price} onChange={setPrice} />
            <Field
              label="Rent for the same home"
              prefix="$"
              unit="/wk"
              value={weeklyRent}
              min={200}
              max={2_500}
              step={10}
              onChange={setWeeklyRent}
            />
            <Field
              label="Deposit"
              unit="%"
              value={depositPct}
              min={5}
              max={60}
              step={1}
              onChange={setDepositPct}
            />
            <Field
              label="Mortgage rate"
              unit="%"
              value={rate}
              min={1}
              max={12}
              step={0.05}
              onChange={setRate}
            />
            <Field
              label="How long you'll stay"
              unit="yrs"
              value={horizon}
              min={1}
              max={30}
              step={1}
              onChange={(next) => setHorizon(Math.round(next))}
            />
            <Disclosure title="Assumptions">
              <div className="sh-pl-assume">
                <StateField label="Stamp-duty state" value={state} onChange={setState} />
                <Field
                  label="Property growth"
                  unit="%/yr"
                  value={appreciation}
                  min={0}
                  max={10}
                  step={0.5}
                  onChange={setAppreciation}
                />
                <Field
                  label="Rent inflation"
                  unit="%/yr"
                  value={rentInflation}
                  min={0}
                  max={15}
                  step={0.5}
                  onChange={setRentInflation}
                />
                <Field
                  label="Investment return"
                  unit="%/yr"
                  value={investmentReturn}
                  min={0}
                  max={12}
                  step={0.5}
                  onChange={setInvestmentReturn}
                />
                <Field
                  label="Ownership costs"
                  unit="%/yr"
                  value={ownershipCost}
                  min={0}
                  max={4}
                  step={0.1}
                  onChange={setOwnershipCost}
                />
                <p className="sh-field-hint">
                  The renter invests the deposit + {state} duty up front, then the monthly gap
                  between owning and renting, at the investment return. Ownership costs cover rates,
                  insurance and maintenance.
                </p>
              </div>
            </Disclosure>
          </Panel>
        }
        answer={
          <AnswerCard
            label={`Buying after ${plural(horizon)}`}
            value={
              <Tone good={ahead}>
                {ahead ? "+" : "−"}
                {fmtAUDShort(Math.abs(result.difference))}
              </Tone>
            }
            items={[
              {
                label: `Buy net worth, equity at yr ${horizon}`,
                value: fmtAUDShort(result.buyNetFinal),
              },
              {
                label: `Rent + invest net worth at yr ${horizon}`,
                value: fmtAUDShort(result.rentNetFinal),
              },
              {
                label: `Upfront to buy, ${depositPct}% deposit + ${fmtAUDShort(result.stampDuty)} duty`,
                value: fmtAUD(result.upfront),
              },
              {
                label: `Monthly mortgage, vs ${fmtAUD(result.monthlyRent)} rent`,
                value: fmtAUD(result.monthlyMortgage),
              },
            ]}
          >
            {ahead ? "Better off than renting. " : "Worse off than renting. "}
            {breakeven !== null
              ? `Buying overtakes renting in year ${breakeven}.`
              : `Renting stays ahead over ${plural(horizon)}.`}
          </AnswerCard>
        }
      >
        <ChartCard
          id="rent-vs-buy-chart"
          title="Net worth, year by year"
          sub={
            breakeven !== null
              ? `Breakeven is year ${breakeven}: buying overtakes renting.`
              : "No breakeven: renting wins."
          }
        >
          <LineChart
            label="Net position over time, buying versus renting"
            labels={result.perYear.map(({ year }) => (year === 0 ? "Start" : `Year ${year}`))}
            format={fmtAUDShort}
            series={[
              { name: "Buy (net worth)", values: result.perYear.map(({ buyNet }) => buyNet) },
              {
                name: "Rent + invest (net worth)",
                values: result.perYear.map(({ rentNet }) => rentNet),
              },
            ]}
          />
        </ChartCard>
      </Tool>
      <Disclaimer>
        Highly assumption-sensitive, estimates only. Small changes to growth, rent inflation or
        investment return can flip the result; it ignores tax (negative gearing, CGT), selling costs
        and LMI.
      </Disclaimer>
    </Section>
  );
}

/** All four, started from one price and state. */
export function Calculators({
  price,
  state,
  initialLoan,
}: {
  price: number;
  state: StampDutyState;
  initialLoan: number;
}) {
  return (
    <div className="sh-pl-calcs">
      <Mortgage initialLoan={initialLoan} />
      <Deposit initialPrice={price} initialState={state} />
      <StampDuty initialPrice={price} initialState={state} />
      <RentVsBuy initialPrice={price} initialState={state} />
    </div>
  );
}
