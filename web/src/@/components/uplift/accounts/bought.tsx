import type { ReactNode } from "react";
import { SIGN_IN_FOR_PLAN, type PaidPlanKey } from "~/app/subscribe/success/success-plan";
import { PLANS } from "~/@/config/pricing";
import { ButtonLink, Icon, IconTile, TextLink } from "../primitives";

/** What to open first, by plan. The first is the main one. */
const NEXT: Record<PaidPlanKey | "none" | "guest", readonly { href: string; label: string }[]> = {
  premium: [
    { href: "/alerts", label: "Set up an alert" },
    { href: "/chat", label: "Open AI chat" },
    { href: "/docs/api#authentication", label: "Create an API token" },
  ],
  apiAccess: [{ href: "/docs/api#authentication", label: "Create your API token" }],
  none: [{ href: "/pricing", label: "See your plan" }],
  guest: [{ href: SIGN_IN_FOR_PLAN, label: "Sign in" }],
};

/** The plan that was bought, what it adds and where to start. */
export function Bought({
  title,
  description,
  signedIn = true,
  plan,
  confirmed,
  features,
  interval,
  returnHref,
  children,
}: {
  title: string;
  description: string;
  signedIn?: boolean;
  plan: PaidPlanKey | null;
  confirmed: boolean;
  features: readonly string[];
  interval: "month" | "year";
  /** Where the customer was when they chose to pay. */
  returnHref: string | null;
  children?: ReactNode;
}) {
  const actions = [
    ...(returnHref ? [{ href: returnHref, label: "Continue where you left off" }] : []),
    ...NEXT[signedIn ? (plan ?? "none") : "guest"],
    { href: "/", label: "Return to home" },
  ];
  return (
    <section className="sh-card sh-bought">
      <IconTile name={confirmed ? "check" : "clock"} size="lg" />
      <div className="sh-bought-head">
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {children}
      <div className="sh-bought-more">
        {actions.map(({ href, label }, index) => (
          <ButtonLink
            key={label}
            href={href}
            variant={index === 0 ? "primary" : "secondary"}
            iconRight={index === 0 ? "arrow-right" : undefined}
          >
            {label}
          </ButtonLink>
        ))}
      </div>
      {plan && (
        <div data-testid="success-plan-features">
          <h2>What {PLANS[plan].name} includes</h2>
          <ul className="sh-plan-list">
            {features.map((line) => (
              <li key={line}>
                <Icon name="check" size={18} />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {plan && (
        <p className="sh-consent-fine">
          Your subscription renews each {interval} until you cancel. You can{" "}
          {/* A route handler that redirects to Stripe, so a plain anchor. */}
          <a className="sh-lnk" href="/billing/portal">
            manage or cancel it
          </a>{" "}
          at any time.
        </p>
      )}
    </section>
  );
}

export function VerifyEmail({ email }: { email: string }) {
  return (
    <div className="sh-banner sh-banner--warn">
      <Icon name="alert" size={20} />
      <div>
        <p className="sh-banner-body">
          Verify <b>{email}</b> to receive alert emails. Until it is verified, alerts are recorded but
          not emailed. <TextLink href="/alerts?verify=1">Verify your email</TextLink>
        </p>
      </div>
    </div>
  );
}
