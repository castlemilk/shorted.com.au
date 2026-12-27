import { STARTER_TICKERS } from "~/app/welcome/starter-tickers";
import { planPricePerMonth } from "~/@/config/pricing";
import type { IconName } from "../icons";
import { PremiumOffer } from "../offers";
import { PageHead } from "../page/page-head";
import { ButtonLink, Callout, IconTile, Section, TextLink } from "../primitives";
import { StockLogo } from "../stock-logo";

const TOOLS: { icon: IconName; title: string; body: string; href: string; action: string }[] = [
  {
    icon: "calculator",
    title: "Portfolio stress test",
    body: "Paste your ASX holdings to measure weighted short exposure and crowding risk across official ASIC data.",
    href: "/calculators?tab=portfolio",
    action: "Stress-test portfolio",
  },
  {
    icon: "backtest",
    title: "Short interest backtester",
    body: "Test crowded-short and short-covering entry rules on any ASX stock with T+4 ASIC lag enforced.",
    href: "/strategies/short-backtest",
    action: "Open backtester",
  },
  {
    icon: "filter",
    title: "ASX short interest screener",
    body: "Filter by short %, days-to-cover, director buying, and sentiment presets.",
    href: "/screener",
    action: "Open screener",
  },
  {
    icon: "grid",
    title: "Research desk templates",
    body: "Start from a pre-built dashboard layout and save it to your account in one click.",
    href: "/templates",
    action: "Browse templates",
  },
];

/** What a new account can start with. */
export function Welcome() {
  return (
    <>
      <PageHead
        kicker="Getting started"
        title="Welcome to Shorted"
        lead="A free account gives you saved dashboards, portfolio tracking and higher export limits. Pick a starting workflow below."
      />

      <Section
        id="welcome-tickers-heading"
        title="Start with a popular stock"
        action={{ href: "/top", label: "Browse the top 100" }}
      >
        <ul className="sh-start">
          {STARTER_TICKERS.map(({ code, label }) => (
            <li key={code} className="sh-card sh-start-stock">
              <StockLogo code={code} size={36} />
              <span className="sh-start-name">
                <TextLink href={`/shorts/${code}`}>{code}</TextLink>
                <span>{label}</span>
              </span>
              <span className="sh-start-links">
                <TextLink href={`/shorts/${code}`} aria-label={`${code} chart`}>
                  Chart
                </TextLink>
                <TextLink href={`/alerts?stock=${code}`} aria-label={`Set an alert on ${code}`}>
                  Alert
                </TextLink>
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="welcome-tools-heading" title="Or open a research tool">
        <ul className="sh-start sh-start--tools">
          {TOOLS.map(({ icon, title, body, href, action }) => (
            <li key={href} className="sh-card sh-start-tool">
              <IconTile name={icon} />
              <h3>{title}</h3>
              <p>{body}</p>
              <TextLink href={href}>{action}</TextLink>
            </li>
          ))}
        </ul>
      </Section>

      <PremiumOffer
        instead={
          <Callout
            kicker="Included in your plan"
            title="Get email alerts when short interest spikes on your stocks"
          >
            <p>Choose a stock or an industry, and what should set the alert off.</p>
            <p className="sh-actions">
              <ButtonLink href="/alerts" variant="primary" iconRight="arrow-right">
                Set up an alert
              </ButtonLink>
              <ButtonLink href="/chat">Ask shorted</ButtonLink>
            </p>
          </Callout>
        }
      >
        <Callout
          kicker={`Automated monitoring · ${planPricePerMonth("premium")}`}
          title="Get email alerts when short interest spikes on your stocks"
        >
          <p>
            Upgrade to Premium for up to 50 daily or weekly stock and industry alert monitors, AI
            research chat, and unlimited CSV/Markdown exports.
          </p>
          <p className="sh-actions">
            <ButtonLink href="/pricing" variant="primary" iconRight="arrow-right">
              View Premium
            </ButtonLink>
            <ButtonLink href="/alerts">Preview alerts</ButtonLink>
          </p>
        </Callout>
      </PremiumOffer>
    </>
  );
}
