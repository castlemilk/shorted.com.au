import { type Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  Bell,
  Calculator,
  Filter,
  FlaskConical,
  LayoutDashboard,
  Sparkles,
} from "lucide-react";
import { siteConfig } from "~/@/config/site";
import { planPricePerMonth } from "~/@/config/pricing";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { Button } from "~/@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/@/components/ui/card";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";
import { eyebrow, lede, pageTitle } from "~/@/lib/typography";

export const metadata: Metadata = {
  title: "Welcome to Shorted",
  description:
    "Set up your ASX short-interest workspace: jump to top shorted stocks, stress-test a portfolio, backtest short rules, or configure automated email alerts.",
  robots: { index: false, follow: false },
  alternates: { canonical: `${siteConfig.url}/welcome` },
};

const STARTER_TICKERS = [
  { code: "BHP", label: "BHP Group" },
  { code: "PLS", label: "Pilbara Minerals" },
  { code: "BOE", label: "Boss Energy" },
  { code: "ZIP", label: "Zip Co" },
  { code: "LTR", label: "Liontown Resources" },
  { code: "CBA", label: "Commonwealth Bank" },
  { code: "WBT", label: "Weebit Nano" },
  { code: "DRO", label: "DroneShield" },
];

export default function WelcomePage() {
  return (
    <DashboardLayout>
      <div className="mx-auto max-w-4xl space-y-8 py-4">
        <header className="space-y-2 border-b border-border/60 pb-6">
          <p className={eyebrow}>Account Ready · ASX Short-Interest Workspace</p>
          <h1 className={pageTitle}>Welcome to Shorted</h1>
          <p className={lede}>
            Your free account is active with saved dashboards, portfolio
            tracking, and higher export limits. Pick a starting workflow below.
          </p>
        </header>

        {/* Step 1: Jump into popular ASX tickers */}
        <section className="space-y-3" aria-labelledby="welcome-tickers-heading">
          <div className="flex items-baseline justify-between gap-2">
            <h2 id="welcome-tickers-heading" className="text-base font-semibold">
              1. Inspect a popular ASX ticker
            </h2>
            <Link
              href="/top"
              className="text-xs text-primary hover:underline"
            >
              Browse Top 100 →
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {STARTER_TICKERS.map((t) => (
              <div
                key={t.code}
                className="flex flex-col justify-between gap-2 rounded-lg border border-border bg-card p-3"
              >
                <div>
                  <Link
                    href={`/shorts/${t.code}`}
                    className="font-mono text-sm font-semibold text-foreground hover:text-primary hover:underline"
                  >
                    {t.code}
                  </Link>
                  <p className="text-xs text-muted-foreground truncate">
                    {t.label}
                  </p>
                </div>
                <div className="flex items-center gap-2 text-[11px]">
                  <Link
                    href={`/shorts/${t.code}`}
                    className="text-primary hover:underline"
                  >
                    Chart
                  </Link>
                  <span className="text-muted-foreground" aria-hidden>
                    ·
                  </span>
                  <Link
                    href={`/alerts?stock=${t.code}`}
                    prefetch={false}
                    className="text-muted-foreground hover:text-foreground hover:underline"
                  >
                    Alert
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Step 2: Core workflows */}
        <section className="space-y-3" aria-labelledby="welcome-tools-heading">
          <h2 id="welcome-tools-heading" className="text-base font-semibold">
            2. Launch a research workflow
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Calculator className="h-4 w-4 text-primary" aria-hidden />
                  Portfolio Short-Exposure Stress-Tester
                </CardTitle>
                <CardDescription className="text-xs">
                  Paste your ASX holdings to measure weighted short exposure and
                  crowding risk across official ASIC data.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button size="sm" variant="outline" asChild>
                  <Link href="/calculators?tab=portfolio">
                    Stress-test portfolio
                    <ArrowRight className="ml-1.5 h-3.5 w-3.5" aria-hidden />
                  </Link>
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <FlaskConical className="h-4 w-4 text-primary" aria-hidden />
                  Short-Interest Strategy Backtester
                </CardTitle>
                <CardDescription className="text-xs">
                  Test crowded-short and short-covering entry rules on any ASX
                  stock with T+4 ASIC lag enforced.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button size="sm" variant="outline" asChild>
                  <Link href="/strategies/short-backtest">
                    Open backtester
                    <ArrowRight className="ml-1.5 h-3.5 w-3.5" aria-hidden />
                  </Link>
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Filter className="h-4 w-4 text-primary" aria-hidden />
                  ASX Short-Interest Screener
                </CardTitle>
                <CardDescription className="text-xs">
                  Filter by short %, days-to-cover, director buying, and
                  sentiment presets.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button size="sm" variant="outline" asChild>
                  <Link href="/screener">
                    Open screener
                    <ArrowRight className="ml-1.5 h-3.5 w-3.5" aria-hidden />
                  </Link>
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <LayoutDashboard className="h-4 w-4 text-primary" aria-hidden />
                  Clone a Research Desk Template
                </CardTitle>
                <CardDescription className="text-xs">
                  Start from a pre-built dashboard layout and save it to your
                  account in one click.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button size="sm" variant="outline" asChild>
                  <Link href="/templates">
                    Browse templates
                    <ArrowRight className="ml-1.5 h-3.5 w-3.5" aria-hidden />
                  </Link>
                </Button>
              </CardContent>
            </Card>
          </div>
        </section>

        {/* Step 3: Premium alerts upsell */}
        <section className="rounded-xl border border-primary/30 bg-card p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 max-w-xl">
            <p className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-primary font-semibold">
              <Bell className="h-3.5 w-3.5" aria-hidden />
              Automated Monitoring · {planPricePerMonth("premium")}
            </p>
            <h2 className="text-base font-semibold">
              Get email alerts when short interest spikes on your stocks
            </h2>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Upgrade to Premium for up to 50 daily or weekly stock and industry
              alert monitors, AI research chat, and unlimited CSV/Markdown
              exports.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" asChild>
              <Link href="/pricing">
                <Sparkles className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                View Premium
              </Link>
            </Button>
            <Button size="sm" variant="outline" asChild>
              <Link href="/alerts" prefetch={false}>
                Preview alerts
              </Link>
            </Button>
          </div>
        </section>

        <DigestSubscribeStrip context="pulse" />
      </div>
    </DashboardLayout>
  );
}
