import "~/styles/uplift/places.css";
import { Suspense } from "react";
import {
  CALCULATORS_JSON_LD,
  DESCRIPTION,
  TITLE,
  URL,
  loadLiveDefault,
} from "~/app/housing/calculators/load-calculators";
import { metadata as current } from "~/app/housing/calculators/page";
import { resolvePrefill } from "~/app/housing/calculators/prefill";
import { JsonLd } from "~/@/components/seo/json-ld";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import type { IconName } from "~/@/components/uplift/icons";
import { PageHead } from "~/@/components/uplift/page/page-head";
import {
  CalculatorSet,
  PrefillNote,
  QueryCalculators,
  QueryPrefillNote,
} from "~/@/components/uplift/places/calculators-lazy";
import { Sources } from "~/@/components/uplift/places/parts";
import { Icon } from "~/@/components/uplift/primitives";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/housing/calculators` in the uplift. The current one is app/housing/calculators/page.tsx. */

export const metadata = withShareImage(current, {
  alt: "Home loan and deposit calculators — Shorted.com.au",
});

export const revalidate = 86400;

const PARTS: { id: string; title: string; body: string; icon: IconName }[] = [
  { id: "mortgage", title: "Repayments", body: "With extras and an offset", icon: "calculator" },
  { id: "deposit", title: "Deposit", body: "How long it takes to save", icon: "clock" },
  { id: "stamp-duty", title: "Stamp duty", body: "By state and price", icon: "percent" },
  { id: "rent-vs-buy", title: "Rent or buy", body: "Which leaves you better off", icon: "housing" },
];

export default async function HousingCalculatorsPage() {
  const { liveDefault, live } = await loadLiveDefault();
  const unprefilled = resolvePrefill(null, liveDefault);

  return (
    <main
      id="content"
      className="sh-page sh-page--flat"
      data-public-document={live ? "housing-calculators-v1" : undefined}
    >
      <LLMMeta
        title={TITLE}
        description={DESCRIPTION}
        url={URL}
        dataSource="ABS (defaults), state revenue offices (duty schedules)"
        dataFrequency="quarterly"
        keywords={["mortgage calculator", "stamp duty", "home deposit", "Australia"]}
      />
      <JsonLd data={CALCULATORS_JSON_LD} />

      <PageHead
        crumbs={[{ label: "Housing", href: "/housing" }, { label: "Calculators" }]}
        kicker="Housing"
        title="Home loan calculators"
        lead={
          <>
            Four calculators for Australian buyers: simulate mortgage repayments (with extra
            payments, a lump sum and an offset account), work out how long a deposit will take to
            save, estimate stamp duty in every state and territory, and compare whether buying or
            renting leaves you better off.
            <Suspense fallback={<PrefillNote prefill={unprefilled} />}>
              <QueryPrefillNote liveDefault={liveDefault} />
            </Suspense>
          </>
        }
      />

      <nav className="sh-presets" aria-label="Calculators on this page">
        {PARTS.map(({ id, title, body, icon }) => (
          <a key={id} className="sh-preset" href={`#${id}`}>
            <Icon name={icon} size={18} />
            <span className="sh-preset-text">
              <b>{title}</b>
              <span>{body}</span>
            </span>
          </a>
        ))}
      </nav>

      <Suspense fallback={<CalculatorSet {...unprefilled} />}>
        <QueryCalculators liveDefault={liveDefault} />
      </Suspense>

      <Sources>
        Estimates only, not financial advice; excludes LMI, fees; verify duty with your state
        revenue office. Duty schedules baked from the 2025–26 general rates; thresholds in some
        states are indexed annually. The rent-vs-buy projection is highly assumption-sensitive:
        treat it as a scenario tool, not a forecast.
      </Sources>
    </main>
  );
}
