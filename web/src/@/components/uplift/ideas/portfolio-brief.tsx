"use client";

import dynamic from "next/dynamic";
import { FunnelGatePrompt } from "~/@/components/funnel/funnel-gate-prompt";
import { shortExposure } from "~/@/lib/uplift/portfolio";
import {
  shortsNotLoaded,
  type HoldingShortExposure,
} from "~/app/portfolio/components/portfolio-short-brief";
import { usePortfolioBrief } from "~/app/portfolio/components/use-portfolio-brief";
import { fixed, shortDate } from "../format";
import { Button, ButtonLink, FigureStrip, TextLink } from "../primitives";
import { ExposureByStock } from "./portfolio-parts";

const PortfolioDigestDialog = dynamic(
  () =>
    import("~/app/portfolio/components/portfolio-digest-dialog").then((m) => m.PortfolioDigestDialog),
  { ssr: false },
);

/** How shorted the portfolio is, and what can be done about it. */
export function PortfolioBrief({
  exposures,
  loadingShorts,
  failedShorts = [],
}: {
  exposures: readonly HoldingShortExposure[];
  loadingShorts: boolean;
  /** Codes whose short figures did not load, which is not the same as having none. */
  failedShorts?: readonly string[];
}) {
  const brief = usePortfolioBrief(exposures);
  const { summary, exportGate } = brief;
  const { parts, aboveTenPct } = shortExposure(exposures);
  const waiting = <span className="sh-pending" aria-label="Loading" role="img" />;
  const rising = summary.risingShortHoldings;
  const failed = !loadingShorts && failedShorts.length > 0;
  const noneLoaded = failed && summary.coveredCount === 0;

  return (
    <section className="sh-section" aria-labelledby="short-pressure">
      <div className="sh-section-head">
        <div>
          <h2 id="short-pressure">Short pressure on what you hold</h2>
          <p className="sh-section-sub">
            {summary.latestAsOfDate
              ? `From ASIC’s report for ${shortDate(summary.latestAsOfDate, true)}, published four trading days later. A missing reading is never counted as zero.`
              : "From ASIC’s daily report, published four trading days later."}
          </p>
        </div>
      </div>
      <FigureStrip
        label="Short pressure in figures"
        items={[
          {
            label: "Short interest, weighted",
            value: loadingShorts
              ? waiting
              : summary.weightedShortPct === null
                ? "–"
                : fixed(summary.weightedShortPct, 2),
            unit: !loadingShorts && summary.weightedShortPct !== null ? "%" : undefined,
            sub: `By value, ${summary.coveredCount} of ${summary.totalCount} holdings covered`,
          },
          {
            label: "In stocks above 10% short",
            value: loadingShorts ? waiting : fixed(aboveTenPct, 0),
            unit: !loadingShorts && aboveTenPct !== null ? "%" : undefined,
            sub: "Of the value covered",
          },
          {
            label: "Most shorted",
            value: loadingShorts ? waiting : (summary.mostShorted?.symbol ?? "–"),
            sub:
              summary.mostShorted?.shortPct != null
                ? `${fixed(summary.mostShorted.shortPct, 2)}%. See who holds it`
                : noneLoaded
                  ? "Did not load"
                  : "No reading yet",
            href: summary.mostShorted ? `/shorts/${summary.mostShorted.symbol}` : undefined,
          },
          {
            label: "Rising over 30 days",
            value: loadingShorts ? waiting : noneLoaded ? "–" : String(rising.length),
            sub: rising.length
              ? rising.map(({ symbol }) => symbol).join(", ")
              : noneLoaded
                ? "Did not load"
                : "None up by 0.25 pp or more",
          },
        ]}
      />
      {failed && (
        <p className="sh-banner" role="status">
          <span>{shortsNotLoaded(failedShorts)}</span>
        </p>
      )}
      <div className="sh-actions">
        <Button variant="secondary" icon="sparkle" onClick={brief.handleRunAiBrief}>
          AI risk brief
        </Button>
        <Button
          icon="alert"
          disabled={brief.batchMonitoring}
          onClick={() => void brief.handleMonitorAll()}
        >
          {brief.batchMonitoring ? "Setting alerts" : "Alert me on all, +1.5 pp"}
        </Button>
        <Button icon="news" onClick={() => brief.setDigestOpen(true)}>
          Email digest
        </Button>
        <Button icon={brief.exported ? "check" : "download"} onClick={brief.handleExportDossier}>
          {brief.exported ? "Saved (.md)" : "Export brief (.md)"}
        </Button>
        <ButtonLink href="/calculators/portfolio-stress-test" variant="ghost" icon="portfolio">
          Run a stress test
        </ButtonLink>
      </div>
      <div role="status">
        {brief.batchMessage && (
          <p className="sh-banner">
            <span>
              {brief.batchMessage} <TextLink href="/alerts">Manage monitors</TextLink>
            </span>
          </p>
        )}
      </div>
      {brief.showPremiumGate && !brief.isPremium && (
        <div className="sh-kept">
          <FunnelGatePrompt
            gate="premium"
            feature="ai_thesis_brief"
            used={0}
            limit={0}
            onDismiss={() => brief.setShowPremiumGate(false)}
          />
        </div>
      )}
      {exportGate.blockedGate && (
        <div className="sh-kept">
          <FunnelGatePrompt
            gate={exportGate.blockedGate}
            feature="portfolio_stress_export"
            used={exportGate.usage.used}
            limit={exportGate.usage.limit}
            onDismiss={exportGate.dismissGate}
          />
        </div>
      )}
      {!loadingShorts && summary.weightedShortPct !== null && parts.length > 1 && (
        <ExposureByStock parts={parts} weighted={summary.weightedShortPct} />
      )}
      {brief.digestOpen && (
        <PortfolioDigestDialog open onOpenChange={brief.setDigestOpen} exposures={exposures} />
      )}
    </section>
  );
}
