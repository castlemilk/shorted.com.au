"use client";

import type { ReactNode } from "react";
import { ExternalLink } from "lucide-react";

import { EconomyComparisonChart, EconomySeriesChart } from "./economy-charts";
import { StateCompanies } from "./state-companies";
import { StatePoliticianHoldings } from "./state-politician-holdings";
import { TopExports } from "./top-exports";
import { StateCorrelations } from "./state-correlations";
import { StateCrimeCard } from "./state-crime-card";
import { EconomyIcon, type EconomyIconName } from "./economy-icon";
import { stateChartList, type StateChart } from "./state-chart-list";
import { WhenVisible } from "@/components/housing/when-visible";
import { STATE_NAMES, type StateSlug } from "@/lib/economy/map-metrics";
import { STATE_FINANCE_LINKS } from "@/lib/economy/state-finance-links";

/** Chart header with a warm-duotone economy icon beside the title. */
function ChartHeader({
  icon,
  children,
}: {
  icon: EconomyIconName;
  children: ReactNode;
}) {
  return (
    <h4 className="mb-1 flex items-center gap-1.5 font-serif text-sm font-semibold">
      <EconomyIcon name={icon} size={18} />
      {children}
    </h4>
  );
}

/** One chart under its header: a line, or two on one scale. */
function Chart({ chart, height }: { chart: StateChart; height: number }) {
  const { title, icon, series, ariaLabel, format } = chart;
  const [primary, secondary] = series;
  return (
    <>
      <ChartHeader icon={icon}>{title}</ChartHeader>
      {secondary ? (
        <EconomyComparisonChart
          primaryKey={primary!.key}
          secondaryKey={secondary.key}
          primaryLabel={primary!.label}
          secondaryLabel={secondary.label}
          ariaLabel={ariaLabel}
          format={format}
          height={height}
          sharedScale
        />
      ) : (
        <EconomySeriesChart
          seriesKey={primary!.key}
          ariaLabel={ariaLabel}
          format={format}
          height={height}
        />
      )}
    </>
  );
}

/**
 * The client chart grid for a state page — the charts, "State finances",
 * short-interest correlations, "Operating here" and "Top export commodities"
 * that used to live inside the SPA StateDossier, rebuilt as a standalone
 * section the server page composes below its SSR header. Availability of the
 * labour + diesel series is gated by the shared registry-derived helpers
 * (HAS_LABOUR / HAS_DIESEL).
 */
export function StateCharts({ state }: { state: StateSlug }) {
  const name = STATE_NAMES[state];
  const { economy, finances, breakdown } = stateChartList(state);
  return (
    <div aria-label={`${name} charts`} className="space-y-8">
      <section className="grid gap-4 lg:grid-cols-2">
        {economy.map((chart) => (
          <div key={chart.title}>
            <Chart chart={chart} height={220} />
          </div>
        ))}
      </section>

      <WhenVisible minHeightClassName="h-[340px]">
        <StateCrimeCard state={state} />
      </WhenVisible>

      {/* State finances — ABS Government Finance Statistics. Revenue and
          expenses side-by-side (like quantities → shared read), net operating
          balance as its own diverging-friendly chart. */}
      <section aria-label={`${name} state finances`}>
        <h3 className="mb-3 flex items-center gap-1.5 font-serif text-lg font-semibold">
          <EconomyIcon name="state-finances" size={20} />
          State finances
        </h3>
        <div className="grid gap-4 lg:grid-cols-2">
          {finances.map((chart, index) => (
            <div
              key={chart.title}
              className={index === 2 ? "lg:col-span-2" : undefined}
            >
              <Chart chart={chart} height={220} />
            </div>
          ))}
        </div>
        <div className="mt-5 border-t border-border pt-4">
          <h4 className="mb-3 font-mono text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
            Finances breakdown
          </h4>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {breakdown.map((chart) => (
              <div key={chart.title} className="min-w-0">
                <Chart chart={chart} height={160} />
              </div>
            ))}
          </div>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Source: ABS Government Finance Statistics (general government,
          quarterly). CC BY 4.0.
        </p>
        <div className="mt-4 border-t border-border pt-4">
          <h4 className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
            Sources &amp; further reading
          </h4>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
            {STATE_FINANCE_LINKS[state].map((link) => (
              <a
                key={link.href}
                href={link.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-10 items-center gap-1.5 text-sm text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                {link.label}
                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
              </a>
            ))}
          </div>
        </div>
      </section>

      {/* Short-interest correlations — below the chart grid, above Operating here. */}
      <StateCorrelations state={state} />

      <section className="grid gap-4 lg:grid-cols-2">
        <StateCompanies state={state} />
        <TopExports state={state} />
      </section>

      {/* Register of interests, in its own row rather than squeezed into a
          3-column grid. Already inside state-charts-loader's ssr:false
          boundary, so the connect-web import is safe here. */}
      <section className="grid gap-4 lg:grid-cols-2">
        <StatePoliticianHoldings state={state} />
      </section>
    </div>
  );
}
