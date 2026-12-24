"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useFeatureGate } from "~/@/hooks/use-feature-gate";
import { useSubscription } from "~/@/hooks/use-subscription";
import { trackGateCtaClick, trackGateHit } from "~/@/lib/funnel/funnel-analytics";
import { createAlertMonitor } from "~/app/actions/alerts";
import {
  buildPortfolioAiBriefPrompt,
  buildPortfolioRiskMarkdown,
  summarizePortfolioShortExposure,
  type HoldingShortExposure,
} from "./portfolio-short-brief";

/**
 * The short-exposure summary of a portfolio and what can be done with it: the AI brief,
 * monitors on every holding, the e-mail digest and the export, each behind its gate. Both
 * drawings of `/portfolio` read it.
 */
export function usePortfolioBrief(exposures: readonly HoldingShortExposure[]) {
  const router = useRouter();
  const { isPremium } = useSubscription();
  const exportGate = useFeatureGate("portfolio_stress_export");

  const [showPremiumGate, setShowPremiumGate] = useState(false);
  const [batchMonitoring, setBatchMonitoring] = useState(false);
  const [batchMessage, setBatchMessage] = useState<string | null>(null);
  const [exported, setExported] = useState(false);
  const [digestOpen, setDigestOpen] = useState(false);

  const summary = summarizePortfolioShortExposure(exposures);

  const handleRunAiBrief = () => {
    if (isPremium) {
      const prompt = buildPortfolioAiBriefPrompt(exposures, summary);
      router.push(`/chat?prompt=${encodeURIComponent(prompt)}`);
      return;
    }
    trackGateHit("ai_thesis_brief", "premium", "/portfolio");
    trackGateCtaClick("ai_thesis_brief", "premium", "pricing", "/portfolio");
    setShowPremiumGate(true);
  };

  const handleMonitorAll = async () => {
    if (!isPremium) {
      trackGateHit("ai_thesis_brief", "premium", "/portfolio");
      setShowPremiumGate(true);
      return;
    }
    setBatchMonitoring(true);
    setBatchMessage(null);
    let created = 0;
    let skipped = 0;
    for (const h of exposures.slice(0, 15)) {
      const res = await createAlertMonitor({
        scope: "stock",
        target: h.symbol,
        condition: "short-interest-rises",
        threshold: "1.5",
        cadence: "Daily",
      });
      if (res.ok) created++;
      else skipped++;
    }
    setBatchMonitoring(false);
    setBatchMessage(
      created > 0
        ? `Armed ${created} daily +1.5pp short-surge monitor${created === 1 ? "" : "s"}${
            skipped > 0 ? ` (${skipped} already active or skipped)` : ""
          }.`
        : "Your portfolio holdings already have matching monitors or reached your limit.",
    );
  };

  const handleExportDossier = () => {
    if (!exportGate.attemptUse()) return;
    const markdown = buildPortfolioRiskMarkdown(exposures, summary);
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `shorted-portfolio-risk-brief${
      summary.latestAsOfDate ? `-${summary.latestAsOfDate}` : ""
    }.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setExported(true);
    window.setTimeout(() => setExported(false), 2500);
  };

  return {
    summary,
    isPremium,
    exportGate,
    showPremiumGate,
    setShowPremiumGate,
    batchMonitoring,
    batchMessage,
    exported,
    digestOpen,
    setDigestOpen,
    handleRunAiBrief,
    handleMonitorAll,
    handleExportDossier,
  };
}
