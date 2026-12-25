import { PLANS, planPricePerMonth } from "~/@/config/pricing";
import { siteConfig } from "~/@/config/site";
import { Section, TextLink } from "../primitives";
import { Cards, ReadingCard } from "./cards";

const { founder, company, contact } = siteConfig;

const FACTS = [
  { label: "Company", value: "Shorted (shorted.com.au)" },
  { label: "Founded", value: `${company.foundingDate}, ${company.city}, ${company.countryName}` },
  { label: "Founder", value: `${founder.name} (${founder.jobTitle})` },
  { label: "Product", value: "Web app, public API and MCP server for AI assistants" },
  {
    label: "Business model",
    value: "Freemium SaaS: free tier, paid subscriptions and API plans",
  },
  { label: "Availability", value: "Online, worldwide" },
];

const FOUNDER_LINKS = [
  { href: founder.website, label: "benebsworth.com" },
  { href: founder.linkedin, label: "LinkedIn" },
  { href: founder.twitter, label: `X (${founder.twitterHandle})` },
  { href: founder.blog, label: "Blog" },
];

/** The prices and the lines on them are the pricing page's own. */
const PLAN_CARDS = [
  { ...PLANS.free, price: planPricePerMonth("free"), href: "/signup" },
  { ...PLANS.premium, price: planPricePerMonth("premium"), href: "/pricing" },
  { ...PLANS.apiAccess, price: planPricePerMonth("apiAccess"), href: "/docs/api#authentication" },
  {
    name: "Commercial",
    price: "Custom",
    tagline: "Commercial licensing, bulk data and enterprise API limits.",
    href: `mailto:${contact.email}`,
  },
];

const STACK = [
  "Go",
  "Next.js",
  "TypeScript",
  "GCP Cloud Run",
  "Gemini AI",
  "PostgreSQL",
  "Terraform",
  "Connect-RPC",
  "Protobuf",
  "Docker",
];

/** Who runs Shorted, where, and how it makes money. The words are app/about/company-section.tsx's. */
export function Company() {
  return (
    <>
      <Section
        id="company"
        title="Who’s behind Shorted"
        sub={
          <>
            Shorted is an independent, founder-led software company based in {company.city},{" "}
            {company.countryName}. We build an online data product — a web app, API and AI tools — that
            turns ASIC&apos;s daily short-position filings into something investors can actually use. It
            is delivered entirely online and available worldwide.
          </>
        }
      >
        <div className="sh-cols sh-cols--wide-right">
          <div id="founder" className="sh-card sh-rd-founder">
            {/* A square already sized for this: the optimizer would add a request and save nothing. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={founder.avatar}
              alt={`${founder.name}, founder of Shorted`}
              width={112}
              height={112}
              loading="lazy"
              decoding="async"
            />
            <div>
              <h3>{founder.name}</h3>
              <p>{founder.jobTitle}</p>
            </div>
            <p>
              Software engineer with a background in cloud infrastructure, data pipelines and AI/ML
              systems. Ben designed and built Shorted end to end — the ASIC ingestion pipeline, the Go
              API, the web app and the AI tooling — and runs the business.
            </p>
            <ul className="sh-rd-meta" aria-label={`${founder.name} elsewhere`}>
              {FOUNDER_LINKS.map(({ href, label }) => (
                <li key={label}>
                  <a href={href} target="_blank" rel="noopener me" className="sh-lnk">
                    {label}
                  </a>
                </li>
              ))}
              <li>
                <TextLink href={founder.profilePath}>Author profile</TextLink>
              </li>
            </ul>
          </div>
          <div className="sh-rd-block">
            <div className="sh-card sh-rd-block">
              <h3>At a glance</h3>
              <dl className="sh-rd-facts">
                {FACTS.map(({ label, value }) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
                <div>
                  <dt>Contact</dt>
                  <dd>
                    <a href={`mailto:${contact.email}`} className="sh-lnk">
                      {contact.email}
                    </a>
                  </dd>
                </div>
              </dl>
            </div>
            <div className="sh-card sh-rd-block">
              <h3>Our story</h3>
              <p>
                Shorted was born from a simple frustration: ASIC publishes daily short position data, but
                only as raw CSV files with no easy way to explore, visualise or track it over time.
                Shorted transforms that regulatory data into an intuitive platform with historical charts,
                industry heatmaps, AI-powered analysis and daily alerts, making institutional-grade short
                selling intelligence accessible to everyone.
              </p>
            </div>
          </div>
        </div>
      </Section>

      <Section
        id="money"
        title="How Shorted makes money"
        sub="Core short-position data stays free to browse. Revenue comes from self-serve online subscriptions, billed through Stripe."
      >
        <Cards label="Plans" size="small">
          {PLAN_CARDS.map(({ name, price, tagline, href }) => (
            <ReadingCard key={name} href={href} title={name}>
              <p className="sh-rd-price">{price}</p>
              <p>{tagline}</p>
            </ReadingCard>
          ))}
        </Cards>
      </Section>

      <Section id="stack" title="Tech stack">
        <ul className="sh-rd-topics">
          {STACK.map((tech) => (
            <li key={tech} className="sh-badge sh-badge--neutral">
              {tech}
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}
