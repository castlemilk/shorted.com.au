import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { preload } from "react-dom";

import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { bailOnEmptyRender } from "~/app/actions/config";
import { EconomySeriesChart } from "@/components/economy/economy-charts";
import { EconomyIcon, type EconomyIconName } from "@/components/economy/economy-icon";
import { EconomyMapExplorer } from "@/components/economy/economy-map-loader";
import {
  GLOBAL_ECONOMY_SERIES,
  GLOBAL_SERIES_GROUPS,
} from "@/lib/economy/global-series";
import { STATE_NAMES, STATE_SLUGS } from "@/lib/economy/map-metrics";
import {
  ECONOMY_TOPICS,
  PUBLISHED_ECONOMY_TOPIC_PAIRS,
} from "@/lib/economy/topics";
import { WhenVisible } from "@/components/housing/when-visible";
import { LLMMeta } from "@/components/seo/llm-meta";
import { JsonLd } from "~/@/components/seo/json-ld";
import {
  DESCRIPTION,
  ECONOMY_CHART_SECTIONS,
  ECONOMY_JSON_LD,
  TITLE,
  URL,
  loadEconomyTiles,
} from "./hub";

export const revalidate = 21600;

export const metadata: Metadata = {
  // The root template appends " | Shorted". Keep this under 60 characters:
  // the six-topic title it replaced rendered at 98 and was cut off in
  // results (SEO review 2026-10-21, F14). The description lists the rest.
  title: "Australian economy — cash rate, inflation, jobs, trade",
  description: DESCRIPTION,
  keywords: [
    "Australian economy",
    "RBA cash rate",
    "Australia CPI inflation",
    "Australia unemployment rate",
    "Australia trade exports imports",
    "Australia petroleum refining",
    "iron ore price",
    "gold price",
    "thermal coal price",
    "US Treasury yields",
    "exchange rates",
  ],
  alternates: { canonical: URL },
  openGraph: { type: "website", url: URL, title: TITLE, description: DESCRIPTION, siteName: "Shorted", locale: "en_AU" },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, creator: "@shorted___" },
};

function BigStat({
  label,
  value,
  sub,
  icon,
}: {
  label: string;
  value: string;
  sub?: string;
  icon?: EconomyIconName;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {icon ? <EconomyIcon name={icon} size={18} /> : null}
        {label}
      </div>
      <div className="mt-2 font-mono text-3xl font-semibold tabular-nums text-foreground">
        {value}
      </div>
      {sub ? <div className="mt-1 text-xs text-muted-foreground">{sub}</div> : null}
    </div>
  );
}

function ChartCard({
  title,
  subtitle,
  source,
  icon,
  // The page is no longer all-CC-BY: the FRED half is US government output in
  // the public domain. Stating one licence for both would be wrong about one
  // of them, so the card takes it rather than assuming it.
  licence = "CC BY 4.0",
  children,
}: {
  title: string;
  subtitle: string;
  source: string;
  icon?: EconomyIconName;
  licence?: string;
  children: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <div className="mb-3">
        <h3 className="flex items-center gap-2 font-serif text-lg text-foreground">
          {icon ? <EconomyIcon name={icon} size={22} /> : null}
          {title}
        </h3>
        <p className="text-xs text-muted-foreground">{subtitle}</p>
      </div>
      {children}
      <p className="mt-3 text-[11px] text-muted-foreground/80">
        Source: {source} · {licence}
      </p>
    </div>
  );
}

function SectionHeading({ title, blurb }: { title: string; blurb: string }) {
  return (
    <div>
      <h2 className="font-serif text-2xl text-foreground">{title}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{blurb}</p>
    </div>
  );
}

export default async function EconomyPage() {
  preload("/geo/states.topojson", { as: "fetch", crossOrigin: "anonymous" });
  const tiles = await loadEconomyTiles();
  const hasTiles = tiles.length > 0;
  // A failed/cold fetch must not bake the "data is loading" shell into the
  // route cache for the whole revalidate window.
  if (!hasTiles) await bailOnEmptyRender();

  return (
    <DashboardLayout>
      {(!hasTiles) && <span hidden data-isr-shell="empty" />}
      <LLMMeta
        title={TITLE}
        description={DESCRIPTION}
        url={URL}
        dataSource="ABS, RBA, DCCEEW, World Bank, FRED, OECD"
        dataFrequency="monthly"
        keywords={["Australian economy", "RBA cash rate", "CPI inflation", "unemployment rate", "trade balance", "iron ore price", "gold price", "US Treasury yields"]}
      />
      <JsonLd data={ECONOMY_JSON_LD} />

      <div className="mx-auto max-w-6xl space-y-10 px-4 py-8">
        <header>
          <h1 className="font-serif text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
            Australian economy
          </h1>
          <p className="mt-3 max-w-2xl text-muted-foreground">
            Rates, prices, labour, trade and petroleum from ABS, RBA and DCCEEW
            — plus the world commodity prices and US rates the Australian
            market actually trades against, from the World Bank and FRED.
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Property-focused?{" "}
            <Link href="/housing" prefetch={false} className="font-medium text-primary underline-offset-4 hover:underline">
              See the house prices tracker →
            </Link>
          </p>
        </header>

        {!hasTiles ? (
          <p className="rounded-lg border border-border bg-muted/30 p-8 text-center text-sm text-muted-foreground">
            Economic data is loading — check back shortly.
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {tiles.map((tile) => (
              <BigStat key={tile.label} {...tile} />
            ))}
          </div>
        )}

        {/* ── Explore by state ──────────────────────────────────────── */}
        <section className="space-y-4">
          <SectionHeading
            title="Explore by state"
            blurb="Colour the map, hover for detail, click a state to drill down."
          />
          <EconomyMapExplorer />
        </section>

        {/* ── By state and topic ────────────────────────────────────── */}
        {/*
          Server-rendered, because the map above is client-only: without
          these links no page linked to the state topic pages except other
          topic pages (SEO review 2026-10-21, F08). Prefetch is off: once in
          view, the 78 links would fetch every target's RSC payload (about
          1 MB gzipped) and regenerate each stale one. Crawlers read the href.
        */}
        <section className="space-y-4">
          <SectionHeading
            title="Every state, topic by topic"
            blurb="Each topic page carries the state's full series family, with the latest values, changes and history."
          />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STATE_SLUGS.map((state) => (
              <div
                key={state}
                className="rounded-xl border border-border bg-card p-4"
              >
                <h3 className="font-serif text-lg text-foreground">
                  <Link
                    href={`/economy/${state}`}
                    prefetch={false}
                    className="underline-offset-4 hover:underline"
                  >
                    {STATE_NAMES[state]}
                  </Link>
                </h3>
                <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
                  {PUBLISHED_ECONOMY_TOPIC_PAIRS.filter(
                    (pair) => pair.state === state,
                  ).map(({ topic }) => (
                    <li key={topic}>
                      <Link
                        href={`/economy/${state}/${topic}`}
                        prefetch={false}
                        className="text-primary underline-offset-4 hover:underline"
                      >
                        {ECONOMY_TOPICS[topic].name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        {ECONOMY_CHART_SECTIONS.map(({ title, blurb, charts }) => (
          <section key={title} className="space-y-4">
            <SectionHeading title={title} blurb={blurb} />
            <div className="grid gap-6 lg:grid-cols-2">
              {charts.map((chart) => (
                <ChartCard
                  key={chart.key}
                  title={chart.title}
                  subtitle={chart.subtitle}
                  source={chart.source}
                  icon={chart.icon}
                >
                  <WhenVisible>
                    <EconomySeriesChart
                      seriesKey={chart.key}
                      format={chart.format}
                      ariaLabel={chart.ariaLabel}
                    />
                  </WhenVisible>
                </ChartCard>
              ))}
            </div>
          </section>
        ))}

        {/* ── World prices & global rates ───────────────────────────── */}
        {/*
          Rendered from GLOBAL_ECONOMY_SERIES rather than hand-listed, so a
          series added to the FRED or Pink Sheet importer appears here without
          a second edit. A Go test (registry_drift_test.go) fails the build if
          the registry and the importers disagree — the failure mode this
          replaces is a series ingested, published through the API, and shown
          on no page at all.
        */}
        {GLOBAL_SERIES_GROUPS.map(({ group, title, blurb }) => {
          const series = GLOBAL_ECONOMY_SERIES.filter(
            (definition) => definition.group === group,
          );
          if (series.length === 0) return null;
          return (
            <section key={group} className="space-y-4">
              <SectionHeading title={title} blurb={blurb} />
              <div className="grid gap-6 lg:grid-cols-2">
                {series.map((definition) => (
                  <ChartCard
                    key={definition.key}
                    title={definition.title}
                    subtitle={definition.subtitle}
                    source={definition.source}
                    icon={definition.icon}
                    licence={definition.licence}
                  >
                    <WhenVisible>
                      <EconomySeriesChart
                        seriesKey={definition.key}
                        format={definition.format}
                        ariaLabel={definition.title}
                      />
                    </WhenVisible>
                  </ChartCard>
                ))}
              </div>
            </section>
          );
        })}

        <p className="border-t border-border pt-4 text-xs text-muted-foreground">
          Australian sources: Australian Bureau of Statistics (Consumer Price
          Index, Labour Force, International Trade in Goods, National Accounts),
          Reserve Bank of Australia (F1.1, F11) and the Department of Climate
          Change, Energy, the Environment and Water (Australian Petroleum
          Statistics) — all CC BY 4.0. World commodity prices are the World Bank
          Commodity Markets &ldquo;Pink Sheet&rdquo;, CC BY 4.0. US rates,
          prices and exchange rates come from FRED (Federal Reserve Bank of St.
          Louis), sourced from the Federal Reserve, the Bureau of Labor
          Statistics and the Energy Information Administration — US government
          works in the public domain. The two China series are OECD, accessed
          via FRED, redistributed under OECD terms with attribution. Latest
          months may be preliminary. Not financial advice.
        </p>
      </div>
    </DashboardLayout>
  );
}
