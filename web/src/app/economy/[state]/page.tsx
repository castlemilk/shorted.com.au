import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { EconomyBreadcrumbs } from "@/components/economy/economy-breadcrumbs";
import {
  EconomyIcon,
  type EconomyIconName,
} from "@/components/economy/economy-icon";
import { StateBanner } from "@/components/economy/state-banner";
import { StateCharts } from "@/components/economy/state-charts-loader";
import { hasLabour } from "@/components/economy/availability";
import { LLMMeta } from "@/components/seo/llm-meta";
import {
  stateEconomyDescription,
  stateEconomyIndicators,
  stateEconomyTitle,
} from "./state-metadata";
import { STATE_SLUGS, type StateSlug } from "@/lib/economy/map-metrics";
import { isStateSlug, loadStateEconomy } from "./load-state";
import { JsonLd } from "~/@/components/seo/json-ld";

export const revalidate = 86400;

interface PageProps {
  params: Promise<{ state: string }>;
}

export function generateStaticParams(): { state: string }[] {
  return STATE_SLUGS.map((state) => ({ state }));
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { state } = await params;
  if (!isStateSlug(state)) return {};
  const url = `https://shorted.com.au/economy/${state}`;
  // Names only what the page reads: no unemployment for NT and ACT, no diesel
  // for ACT (state-metadata.ts).
  const title = stateEconomyTitle(state);
  const description = stateEconomyDescription(state);
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      type: "website",
      url,
      title,
      description,
      siteName: "Shorted",
      locale: "en_AU",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      site: "@shorted___",
      creator: "@shorted___",
    },
  };
}

type StateEconomy = Awaited<ReturnType<typeof loadStateEconomy>>;

function TopicsSection({
  state,
  name,
  topics,
}: {
  state: StateSlug;
  name: string;
  topics: StateEconomy["topics"];
}) {
  return (
    <section
      aria-labelledby="state-topics-heading"
      className="border-t border-border/60 pt-7"
    >
      <h2 id="state-topics-heading" className="text-lg font-semibold">
        {name} economy by topic
      </h2>
      <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
        The newest reading of one headline series per topic. Each topic page
        carries every published series for {name}, with changes and full
        history.
      </p>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {topics.map((topic) => (
          <li
            key={topic.slug}
            className="rounded-lg border border-border/60 bg-card/40 p-4"
          >
            {/*
              No viewport prefetch: nine topic payloads (about 140 KB
              gzipped) per view, and a regeneration for each stale one.
            */}
            <Link
              href={`/economy/${state}/${topic.slug}`}
              prefetch={false}
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              {topic.title}
            </Link>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              {topic.reading}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Chip({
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
    <div className="rounded-lg border border-border bg-card px-4 py-3">
      <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {icon ? <EconomyIcon name={icon} size={16} /> : null}
        {label}
      </div>
      <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground">
        {value}
      </div>
      {sub ? (
        <div className="mt-0.5 text-[11px] text-muted-foreground">{sub}</div>
      ) : null}
    </div>
  );
}

export default async function EconomyStatePage({ params }: PageProps) {
  const { state } = await params;
  if (!isStateSlug(state)) notFound();
  const { name, url, chips, topics, jsonLd } = await loadStateEconomy(state);

  return (
    <DashboardLayout>
      <LLMMeta
        title={`${name} economy`}
        description={`${name}: ${stateEconomyIndicators(state).join(", ")}, plus the ASX companies operating there.`}
        url={url}
        dataSource="ABS, DCCEEW"
        dataFrequency="monthly / quarterly"
        keywords={[
          `${name} economy`,
          ...(hasLabour(state) ? [`${name} unemployment`] : []),
          `${name} state final demand`,
          `${name} exports`,
        ]}
      />
      <JsonLd data={jsonLd} />

      <div className="mx-auto max-w-6xl space-y-8 px-4 py-8">
        <EconomyBreadcrumbs stateName={name} stateSlug={state} />

        <StateBanner
          state={state}
          name={name}
          subtitle={
            <>
              Labour, demand, trade and petroleum for {name}, plus the ASX
              companies operating here — from ABS and DCCEEW open data. CC BY
              4.0.
            </>
          }
        />

        {chips.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-3">
            {chips.map((chip) => (
              <Chip key={chip.label} {...chip} />
            ))}
          </div>
        ) : null}

        <StateCharts state={state} />

        <TopicsSection
          state={state}
          name={name}
          topics={topics}
        />

        <section
          aria-labelledby="housing-context-heading"
          className="border-t border-border/60 pt-4"
        >
          <h2
            id="housing-context-heading"
            className="text-sm font-medium text-foreground"
          >
            Housing context
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Compare suburb medians and Census demographics on the{" "}
            <Link
              href={`/housing/${state}`}
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              {name} housing map
            </Link>
            , or review{" "}
            <Link
              href={`/price-drops?state=${state}`}
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              state-filtered asking-price cuts
            </Link>
            .
          </p>
        </section>

        <p className="border-t border-border pt-4 text-xs text-muted-foreground">
          Sources: Australian Bureau of Statistics (Labour Force, National
          Accounts, International Trade in Goods) and the Department of Climate
          Change, Energy, the Environment and Water (Australian Petroleum
          Statistics). All CC BY 4.0. Latest periods may be preliminary. Not
          financial advice.
        </p>
      </div>
    </DashboardLayout>
  );
}
