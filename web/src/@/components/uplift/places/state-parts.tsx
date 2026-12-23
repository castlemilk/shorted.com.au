"use client";

import dynamic from "next/dynamic";
import type { StateSlug } from "~/@/lib/economy/map-metrics";
import { NearScreen } from "./lazy";

/**
 * The parts of a state's economy page that read their own figures in the browser: they import the
 * connect-web client, which cannot run on the server. Each one shows nothing when it has no data.
 */

const wait = () => <div className="sh-pl-wait" aria-busy />;

const Crime = dynamic(
  () => import("~/@/components/economy/state-crime-card").then((m) => m.StateCrimeCard),
  { ssr: false, loading: wait },
);
const Correlations = dynamic(
  () => import("~/@/components/economy/state-correlations").then((m) => m.StateCorrelations),
  { ssr: false },
);
const Companies = dynamic(
  () => import("~/@/components/economy/state-companies").then((m) => m.StateCompanies),
  { ssr: false },
);
const Exports = dynamic(
  () => import("~/@/components/economy/top-exports").then((m) => m.TopExports),
  { ssr: false },
);
const Holdings = dynamic(
  () =>
    import("~/@/components/economy/state-politician-holdings").then(
      (m) => m.StatePoliticianHoldings,
    ),
  { ssr: false },
);

export function StateCrime({ state }: { state: StateSlug }) {
  return (
    <div className="sh-kept">
      <NearScreen>
        <Crime state={state} />
      </NearScreen>
    </div>
  );
}

/** Short interest against the state's economy, who works there, what it sells and who holds what. */
export function StateMarket({ state }: { state: StateSlug }) {
  return (
    <NearScreen>
      <div className="sh-kept sh-pl-market">
        <Correlations state={state} />
        <div className="sh-pl-charts">
          <Companies state={state} />
          <Exports state={state} />
        </div>
        <Holdings state={state} />
      </div>
    </NearScreen>
  );
}
