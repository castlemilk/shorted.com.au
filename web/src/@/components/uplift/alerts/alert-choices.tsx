"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useSubscription } from "~/@/hooks/use-subscription";
import { usePremiumCheckout } from "~/@/hooks/use-premium-checkout";
import { usePricingContext } from "~/@/hooks/use-pricing-context";
import { planAnnualPrice, planPrice } from "~/@/config/pricing";
import { trackGateCtaClick, trackGateHit } from "~/@/lib/funnel/funnel-analytics";
import { alertDetail, alertName, alertsOf } from "~/@/lib/uplift/alert-copy";
import type { AlertCadence } from "~/app/alerts/alert-model";
import { cx } from "../format";
import { jumpDetail } from "./alert-level";
import { GoButton, Say, Switch, reasonOf } from "./parts";
import type { AlertSetup } from "./use-alert-setup";

const FEATURE = "Alerts";
const EVERY: readonly { value: AlertCadence; label: string }[] = [
  { value: "Daily", label: "With each report" },
  { value: "Weekly", label: "Once a week" },
];

/** What else to hear about, how often, and the button that turns it all on. */
export function AlertChoices({ setup }: { setup: AlertSetup }) {
  const { watch, unlevelled, cadence } = setup;
  if (!watch) return null;
  const stock = watch.scope === "stock";

  return (
    <section
      className={cx("sh-al-tile sh-al-also", (!stock || unlevelled) && "is-wide")}
      aria-labelledby="alert-also"
    >
      <h2 id="alert-also">{stock && !unlevelled ? "And when" : "Tell me when"}</h2>
      {unlevelled && (
        <p className="sh-al-sub">
          {watch.name} has no short position, so there’s no level to set yet. You can still hear about
          the rest.
        </p>
      )}
      <ul>
        {setup.choices.map((condition) => {
          const rule = { scope: watch.scope, condition, threshold: setup.thresholdOf(condition) };
          const name = alertName({ ...rule, scope: stock ? "stock" : "industry" });
          const said = stock && !/^(A|Cash) /.test(name) ? `It ${name[0]!.toLowerCase()}${name.slice(1)}` : name;
          const already = setup.isOn(condition);
          const detail =
            already
              ? "On already"
              : condition === "short-interest-rises" && stock
                ? jumpDetail(setup.history.points, cadence)
                : alertDetail(rule);
          return (
            <li key={condition}>
              <span>
                <b>{said}</b>
                {detail && <small>{detail}</small>}
              </span>
              {!already && (
                <Switch on={setup.wants(condition)} label={said} onChange={() => setup.toggle(condition)} />
              )}
            </li>
          );
        })}
      </ul>
      <div className="sh-al-foot">
        <div className="sh-al-every">
          <span id="alert-every">Email me</span>
          <div role="group" aria-labelledby="alert-every">
            {EVERY.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                aria-pressed={cadence === value}
                onClick={() => setup.setCadence(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <TurnOn setup={setup} />
      </div>
    </section>
  );
}

/** The button, or what stands between it and the reader. Their choices stay either way. */
function TurnOn({ setup }: { setup: AlertSetup }) {
  const { isPremium, isLoading, failed } = useSubscription();
  const { problem, saving, chosen, status, address } = setup;
  const visitor = status === "unauthenticated" || problem?.reason === "sign-in";
  // While the plan is not known the server decides, so nobody is sold what they have.
  const free =
    problem?.reason === "premium" || (status === "authenticated" && !isLoading && !failed && !isPremium);
  const gate = visitor ? "signin" : free ? "premium" : null;
  useEffect(() => {
    if (gate) trackGateHit(FEATURE, gate, "/alerts");
  }, [gate]);

  if (visitor) {
    const back = encodeURIComponent(address);
    return (
      <Say
        title="Everything works until you turn one on."
        action={
          <>
            <Link
              className="sh-al-go"
              href={`/signin?callbackUrl=${back}`}
              onClick={() => trackGateCtaClick(FEATURE, "signin", "signin", "/alerts")}
            >
              Sign in to turn them on
            </Link>
            <Link
              className="sh-al-link"
              href={`/signup?callbackUrl=${back}`}
              onClick={() => trackGateCtaClick(FEATURE, "signin", "signup", "/alerts")}
            >
              Create an account
            </Link>
          </>
        }
      >
        We keep your choices while you sign in.
      </Say>
    );
  }
  if (free) return <GetPremium address={address} title="Alerts come with Premium." go="Get Premium" />;
  if (problem?.reason === "limit") {
    return (
      <Say
        alert
        title="That’s all 50 alerts."
        action={
          <a className="sh-al-plain" href="#your-alerts">
            See your alerts
          </a>
        }
      >
        Turn one off to make room.
      </Say>
    );
  }
  return (
    <>
      {problem && (
        <Say alert title="That didn’t save. Nothing has changed.">
          {reasonOf(problem.error) ? `${problem.error} ` : ""}Your choices are still here.
        </Say>
      )}
      <GoButton wide busy={saving > 0} disabled={chosen.length === 0} onClick={() => void setup.turnOn()}>
        {saving > 0
          ? `Turning on ${alertsOf(saving)}`
          : chosen.length === 0
            ? "Choose at least one"
            : problem
              ? "Try again"
              : chosen.length === 1
                ? "Turn on this alert"
                : `Turn on ${alertsOf(chosen.length)}`}
      </GoButton>
    </>
  );
}

/** Premium, by the year or the month, and back to `address` after paying. */
export function GetPremium({
  address,
  title,
  go,
  children,
}: {
  address: string;
  title: string;
  go: string;
  children?: string;
}) {
  const { annualAvailable } = usePricingContext();
  const { checkout, loading, error } = usePremiumCheckout(FEATURE, "/alerts");
  const yearly = annualAvailable.premium;
  const pay = (interval: "month" | "year") => {
    trackGateCtaClick(FEATURE, "premium", "checkout", "/alerts");
    void checkout(interval, address);
  };
  const month = `${planPrice("premium")} a month`;
  const year = `${planAnnualPrice("premium")} a year`;
  return (
    <Say
      title={title}
      action={
        <>
          <GoButton busy={loading} onClick={() => pay(yearly ? "year" : "month")}>
            {`${go}, ${yearly ? year : month}`}
          </GoButton>
          {yearly && (
            <button type="button" className="sh-al-link" onClick={() => !loading && pay("month")}>
              {`or ${month}`}
            </button>
          )}
          {error && (
            <p role="alert" className="sh-al-sub">
              {error}
            </p>
          )}
        </>
      }
    >
      {children ?? "We keep your choices while you pay."}
    </Say>
  );
}
