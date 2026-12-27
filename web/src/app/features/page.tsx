import type { Metadata } from "next";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Bell,
  Calculator,
  Check,
  Database,
  FileText,
  LayoutDashboard,
  Sparkles,
  Terminal,
} from "lucide-react";
import { siteConfig } from "~/@/config/site";
import {
  PLANS,
  planAnnualPerMonth,
  planAnnualPrice,
  planAnnualSavingsPercent,
  planPricePerMonth,
} from "~/@/config/pricing";
import { JsonLd } from "~/@/components/seo/json-ld";
import { AccountOffer, PremiumOffer } from "~/@/components/uplift/offers";
import { FeaturesShowcaseClient } from "./features-showcase-client";

export const revalidate = 86400;

export const metadata: Metadata = {
  title: "Features — ASX Short Interest Dashboards, Alerts & Research",
  description:
    "Explore Shorted's ASX short-selling intelligence platform: interactive dashboards with live overlay math, daily ASIC short history since 2010, director & substantial holder filings, short-squeeze backtesting, AI briefs, and email alerts.",
  alternates: {
    canonical: `${siteConfig.url}/features`,
  },
  openGraph: {
    title: "Shorted Features — ASX Short-Selling Intelligence & Dashboards",
    description:
      "Interactive ASX dashboards with overlay math, ASIC short positions since 2010, director & fund filings, short-squeeze simulators, AI briefs, and automated alerts.",
    url: `${siteConfig.url}/features`,
    type: "website",
  },
};

const CAPABILITY_PILLARS = [
  {
    icon: Database,
    eyebrow: "Daily ASIC T+4 History",
    title: "Every ASX stock back to 2010",
    description:
      "Full daily ASIC gross and aggregated short positions, exact reported share counts, total shares on issue, and missing-data fidelity kept distinct from zero.",
    href: "/top",
    cta: "View most shorted",
  },
  {
    icon: LayoutDashboard,
    eyebrow: "Composable Dashboards",
    title: "Custom grids, variables & overlay math",
    description:
      "Drag-and-drop watchlists, dual-axis price/short charts, sector treemaps, correlation matrices, and client-side SMA, Bollinger, Z-Score, Drawdown and rolling correlation overlays.",
    href: "/dashboards",
    cta: "Launch dashboards",
  },
  {
    icon: Activity,
    eyebrow: "Smart-Money Filings",
    title: "Substantial holders & Appendix 3Y",
    description:
      "Track Form 603/604/605 institutional register moves and director on-market buys alongside short-interest spikes to catch high-conviction divergences.",
    href: "/ownership",
    cta: "Explore ownership",
  },
  {
    icon: Calculator,
    eyebrow: "Quantitative Tools",
    title: "Squeeze simulator, Reverse-DCF & backtester",
    description:
      "Stress-test days-to-cover unwind regimes, backtest historical ASX short-interest rules with slippage and T+4 lag, and run portfolio short-risk checks.",
    href: "/calculators",
    cta: "Open calculators",
  },
  {
    icon: Sparkles,
    eyebrow: "AI Research & Packets",
    title: "Cited AI short briefs & dated dossiers",
    description:
      "Generate 1-click bear-vs-bull and squeeze-risk briefs grounded in ASIC reports and ASX filings, or export dated Markdown and CSV research packets.",
    href: "/chat",
    cta: "Try AI research",
  },
  {
    icon: Bell,
    eyebrow: "Alerts, API & MCP",
    title: "Email monitors & AI-agent MCP server",
    description:
      "Set up to 50 email monitors per stock or industry, connect Claude or Codex via the Shorted MCP server, or stream data into Python and Google Sheets.",
    href: "/alerts",
    cta: "Configure alerts",
  },
] as const;

export default function FeaturesPage() {
  const annualPerMo = planAnnualPerMonth("premium");
  const annualTotal = planAnnualPrice("premium");
  const monthlyPerMo = planPricePerMonth("premium");
  const savingsPct = planAnnualSavingsPercent("premium");

  const structuredData = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Shorted",
    applicationCategory: "FinanceApplication",
    operatingSystem: "Web",
    url: `${siteConfig.url}/features`,
    description:
      "ASX short-selling intelligence platform with daily ASIC short positions since 2010, interactive dashboards, overlay math, director and substantial holder tracking, backtesting, AI research briefs, and email alerts.",
    offers: [
      {
        "@type": "Offer",
        name: PLANS.free.name,
        price: "0",
        priceCurrency: "AUD",
      },
      {
        "@type": "Offer",
        name: `${PLANS.premium.name} (Annual)`,
        price: String(PLANS.premium.annualAmountCents / 100),
        priceCurrency: "AUD",
      },
    ],
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <JsonLd data={structuredData} />

      {/* Screen 1: Authoritative Hero */}
      <section className="border-b border-border/70">
        <div className="container max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-24 space-y-8">
          <div className="max-w-3xl space-y-5">
            <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-primary">
              ASX Short-Selling Intelligence Platform
            </p>
            <h1 className="font-serif text-4xl sm:text-5xl lg:text-6xl font-semibold tracking-tight leading-[1.06] text-foreground">
              Every ASX short position, smart-money filing, and custom dashboard in one workspace.
            </h1>
            <p className="text-base sm:text-lg text-muted-foreground leading-relaxed max-w-2xl">
              Trace every figure back to the exact ASIC trading date and ASX notice.
              Compare price against short-interest overlays, monitor director and fund
              divergences, backtest squeeze rules, and get alerted before the market opens.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <AccountOffer
                instead={
                  <Link
                    href="/dashboards"
                    prefetch={false}
                    className="inline-flex h-11 items-center gap-2 rounded-md bg-primary px-5 font-mono text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
                  >
                    Open your dashboards
                    <ArrowRight className="h-4 w-4" aria-hidden />
                  </Link>
                }
              >
                <Link
                  href="/signup"
                  prefetch={false}
                  className="inline-flex h-11 items-center gap-2 rounded-md bg-primary px-5 font-mono text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
                >
                  Start Free Account
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </Link>
              </AccountOffer>
              <PremiumOffer>
                <Link
                  href="/pricing"
                  prefetch={false}
                  className="inline-flex h-11 items-center gap-2 rounded-md border border-border bg-card px-5 font-mono text-xs font-semibold text-foreground hover:bg-muted transition-colors"
                >
                  Premium · {annualPerMo} (Save {savingsPct}%)
                </Link>
              </PremiumOffer>
              <a
                href="#dashboard-showcase"
                className="inline-flex h-11 items-center px-3 font-mono text-xs text-muted-foreground hover:text-foreground transition-colors"
              >
                Explore the demo ↓
              </a>
            </div>
          </div>

          {/* Grounded platform proof metrics */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-6 border-t border-border/60">
            <div className="space-y-1">
              <div className="font-mono text-2xl sm:text-3xl font-bold tabular-nums text-foreground">
                2010–Now
              </div>
              <div className="text-xs text-muted-foreground">
                Daily ASIC T+4 short position archive
              </div>
            </div>
            <div className="space-y-1">
              <div className="font-mono text-2xl sm:text-3xl font-bold tabular-nums text-foreground">
                8+ Math
              </div>
              <div className="text-xs text-muted-foreground">
                SMA, Bollinger, Z-Score, Drawdown &amp; Correlation overlays
              </div>
            </div>
            <div className="space-y-1">
              <div className="font-mono text-2xl sm:text-3xl font-bold tabular-nums text-foreground">
                50 Alerts
              </div>
              <div className="text-xs text-muted-foreground">
                Stock &amp; industry monitors via Email + MCP
              </div>
            </div>
            <div className="space-y-1">
              <div className="font-mono text-2xl sm:text-3xl font-bold tabular-nums text-primary">
                {annualPerMo}
              </div>
              <div className="text-xs text-muted-foreground">
                {annualTotal} billed yearly · {monthlyPerMo} monthly
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Screen 2: Interactive Masonry Dashboard Showcase (Mega-Cached Demo Data) */}
      <section id="dashboard-showcase" className="border-b border-border/70 bg-muted/10">
        <div className="container max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20 space-y-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-primary">
                Interactive Dashboarding Showcase
              </p>
              <h2 className="font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-foreground">
                One canvas for charts, waterfalls, matrices, filings, and AI briefs.
              </h2>
              <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
                Click any overlay math transform below to recompute the indicators in your
                browser. The figures in these tiles are examples, not reported positions. Open
                a stock or a page from its tile to see the latest ASIC data.
              </p>
            </div>
            <Link
              href="/dashboards"
              prefetch={false}
              className="inline-flex h-10 items-center gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-4 font-mono text-xs font-semibold text-primary hover:bg-primary/15 transition-colors shrink-0"
            >
              Build your dashboard
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </div>

          <FeaturesShowcaseClient />
        </div>
      </section>

      {/* Screen 3: Six Product Pillars */}
      <section className="border-b border-border/70">
        <div className="container max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20 space-y-10">
          <div className="max-w-2xl space-y-2">
            <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-primary">
              Full Research Stack
            </p>
            <h2 className="font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-foreground">
              Built for serious ASX research, without Bloomberg pricing.
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {CAPABILITY_PILLARS.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.title}
                  href={item.href}
                  prefetch={false}
                  className="group rounded-xl border border-border bg-card p-6 flex flex-col justify-between gap-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/40"
                >
                  <div className="space-y-3">
                    <div className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-primary/25 bg-primary/10 text-primary">
                      <Icon className="h-4 w-4" aria-hidden />
                    </div>
                    <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                      {item.eyebrow}
                    </p>
                    <h3 className="text-lg font-semibold text-foreground">
                      {item.title}
                    </h3>
                    <p className="text-sm text-muted-foreground leading-relaxed">
                      {item.description}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-primary group-hover:underline">
                    {item.cta}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* Screen 4: Clear 3-Stage Upgrade Ladder + API / MCP Callout */}
      <section>
        <div className="container max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20 space-y-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-primary">
                Transparent Pricing
              </p>
              <h2 className="font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-foreground">
                Start free. Upgrade when alerts, AI briefs, or unlimited exports pay for themselves.
              </h2>
            </div>
            <Link
              href="/pricing"
              prefetch={false}
              className="inline-flex h-10 items-center gap-1.5 rounded-md bg-primary px-4 font-mono text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors shrink-0"
            >
              Compare plans on /pricing
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="rounded-xl border border-border bg-card p-6 flex flex-col justify-between gap-6">
              <div className="space-y-3">
                <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
                  1 · Free Account
                </p>
                <div className="font-mono text-3xl font-bold text-foreground">
                  A$0 <span className="text-sm font-normal text-muted-foreground">/ forever</span>
                </div>
                <ul className="space-y-2 text-sm text-muted-foreground pt-2">
                  <li className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-primary shrink-0 mt-0.5" aria-hidden />
                    <span>Full ASIC short history (2010–present) &amp; interactive charts</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-primary shrink-0 mt-0.5" aria-hidden />
                    <span>Custom dashboards, saved watchlists &amp; Sunday Digest</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-primary shrink-0 mt-0.5" aria-hidden />
                    <span>Up to 5 research packet / tear-sheet exports per 30 days</span>
                  </li>
                </ul>
              </div>
              <AccountOffer>
                <Link
                  href="/signup"
                  prefetch={false}
                  className="inline-flex h-10 items-center justify-center rounded-md border border-border bg-background px-4 font-mono text-xs font-semibold text-foreground hover:bg-muted transition-colors"
                >
                  Create Free Account
                </Link>
              </AccountOffer>
            </div>

            <div className="rounded-xl border-2 border-primary bg-card p-6 flex flex-col justify-between gap-6 shadow-md">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-mono text-xs font-semibold uppercase tracking-wider text-primary">
                    2 · {PLANS.premium.name}
                  </p>
                  <span className="rounded-full bg-primary/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-primary">
                    Save {savingsPct}% yearly
                  </span>
                </div>
                <div className="font-mono text-3xl font-bold text-foreground">
                  {annualPerMo}
                  <span className="block text-xs font-normal text-muted-foreground mt-1">
                    {annualTotal} billed yearly at checkout ({monthlyPerMo} monthly)
                  </span>
                </div>
                <ul className="space-y-2 text-sm text-foreground/90 pt-2">
                  <li className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-primary shrink-0 mt-0.5" aria-hidden />
                    <span>Up to 50 email &amp; MCP short-interest alerts</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-primary shrink-0 mt-0.5" aria-hidden />
                    <span>AI Research Chat &amp; 1-click Short-Thesis Briefs (40/24h)</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-primary shrink-0 mt-0.5" aria-hidden />
                    <span>Unlimited CSV, JSON, YAML &amp; Markdown research packets</span>
                  </li>
                </ul>
              </div>
              <PremiumOffer
                instead={
                  <p className="text-center text-sm font-semibold text-foreground">
                    This is included in your plan
                  </p>
                }
              >
                <Link
                  href="/pricing"
                  prefetch={false}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-md bg-primary px-4 font-mono text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
                >
                  Upgrade to {PLANS.premium.name}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                </Link>
              </PremiumOffer>
            </div>

            <div className="rounded-xl border border-border bg-card p-6 flex flex-col justify-between gap-6">
              <div className="space-y-3">
                <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Terminal className="h-3.5 w-3.5" aria-hidden />
                  3 · {PLANS.apiAccess.name}
                </p>
                <div className="font-mono text-3xl font-bold text-foreground">
                  {planAnnualPerMonth("apiAccess")}
                  <span className="block text-xs font-normal text-muted-foreground mt-1">
                    {planAnnualPrice("apiAccess")} billed yearly ({planPricePerMonth("apiAccess")} monthly)
                  </span>
                </div>
                <ul className="space-y-2 text-sm text-muted-foreground pt-2">
                  <li className="flex items-start gap-2">
                    <FileText className="h-4 w-4 text-primary shrink-0 mt-0.5" aria-hidden />
                    <span>120 requests/min · 10,000 API calls/month for quant pipelines</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-primary shrink-0 mt-0.5" aria-hidden />
                    <span>ConnectRPC, REST, and 32-tool MCP server integration</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-primary shrink-0 mt-0.5" aria-hidden />
                    <span>Scoped personal tokens with instant rotation &amp; audit logs</span>
                  </li>
                </ul>
              </div>
              <Link
                href="/docs/api"
                prefetch={false}
                className="inline-flex h-10 items-center justify-center rounded-md border border-border bg-background px-4 font-mono text-xs font-semibold text-foreground hover:bg-muted transition-colors"
              >
                Explore API Docs
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
