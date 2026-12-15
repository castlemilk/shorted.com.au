"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Sparkles, FileText, Download, ArrowRight, Check } from "lucide-react";
import { useSubscription } from "~/@/hooks/use-subscription";
import { useFeatureGate } from "~/@/hooks/use-feature-gate";
import { FunnelGatePrompt } from "~/@/components/funnel/funnel-gate-prompt";
import { trackGateCtaClick, trackGateHit } from "~/@/lib/funnel/funnel-analytics";

export interface AiThesisBriefCardProps {
  stockCode: string;
  companyName: string;
  industry?: string | null;
  shortPct?: number | null;
  change30d?: number | null;
  asOfDate?: string | null;
  reportedShortPositions?: number | null;
  totalProductInIssue?: number | null;
}

const BRIEF_TEMPLATES = [
  {
    id: "squeeze",
    label: "Squeeze risk brief",
    prompt: (code: string) =>
      `Produce a concise ASX Short-Squeeze & Positioning Brief for ${code}: current ASIC short interest trend, 30-day velocity, recent substantial holder filings or director trades, and key upside/downside catalysts with citations.`,
  },
  {
    id: "thesis",
    label: "Bear vs bull thesis",
    prompt: (code: string) =>
      `Summarise the core bear thesis driving short sellers in ASX:${code} versus the bull counter-case, grounded in latest ASIC short data, financials, and recent ASX announcements.`,
  },
  {
    id: "peers",
    label: "Peer comparison",
    prompt: (code: string) =>
      `Compare ASX:${code}'s short interest percentage and 30-day momentum against its closest ASX sector peers and highlight any positioning divergence.`,
  },
] as const;

function buildResearchPacketMarkdown(props: AiThesisBriefCardProps): string {
  const {
    stockCode,
    companyName,
    industry,
    shortPct,
    change30d,
    asOfDate,
    reportedShortPositions,
    totalProductInIssue,
  } = props;
  const pctStr =
    typeof shortPct === "number" && Number.isFinite(shortPct)
      ? `${shortPct.toFixed(2)}%`
      : "Unavailable";
  const deltaStr =
    typeof change30d === "number" && Number.isFinite(change30d)
      ? `${change30d >= 0 ? "+" : ""}${change30d.toFixed(2)} percentage points`
      : "Unavailable";
  const sharesStr =
    typeof reportedShortPositions === "number" && Number.isFinite(reportedShortPositions)
      ? reportedShortPositions.toLocaleString("en-AU")
      : "Unavailable";
  const issuedStr =
    typeof totalProductInIssue === "number" && Number.isFinite(totalProductInIssue)
      ? totalProductInIssue.toLocaleString("en-AU")
      : "Unavailable";

  return [
    `# ${companyName} (ASX:${stockCode}) — Shorted Research Packet`,
    ``,
    `- **ASIC Report Date (T+4):** ${asOfDate ?? "Latest available"}`,
    `- **Sector / Industry:** ${industry?.trim() ? industry : "Not classified"}`,
    `- **Short Interest (% of issued shares):** ${pctStr}`,
    `- **30-Day Short Interest Change:** ${deltaStr}`,
    `- **Reported Short Positions:** ${sharesStr} shares`,
    `- **Total Product in Issue:** ${issuedStr} shares`,
    `- **Canonical Source:** https://shorted.com.au/shorts/${stockCode}`,
    ``,
    `## Key Positioning Checklist`,
    `- Review substantial holder notices (Form 603/604/605): https://shorted.com.au/shorts/${stockCode}/company`,
    `- Review Appendix 3Y director trades: https://shorted.com.au/insider-trading/${stockCode}`,
    `- Backtest short-interest rules: https://shorted.com.au/strategies/short-backtest?code=${stockCode}`,
    `- Set email short-interest threshold alert: https://shorted.com.au/alerts?stock=${stockCode}`,
    ``,
    `---`,
    `Data sourced from ASIC Daily Gross/Aggregated Short Position Reports (T+4 trading-day reporting delay). Informational research only; not financial advice.`,
  ].join("\n");
}

/**
 * High-intent monetisation card on `/shorts/[stockCode]` pairing:
 * 1) 1-click AI Short-Thesis & Squeeze Brief (Premium AI Chat deep-link or inline gate)
 * 2) Dated Institutional Research Packet download (metered via `tear_sheet_export`)
 */
export function AiThesisBriefCard(props: AiThesisBriefCardProps) {
  const { stockCode, shortPct, change30d, asOfDate } = props;
  const router = useRouter();
  const { isPremium } = useSubscription();
  const packetGate = useFeatureGate("tear_sheet_export");
  const [selectedTemplate, setSelectedTemplate] = useState<(typeof BRIEF_TEMPLATES)[number]["id"]>("squeeze");
  const [showAiGate, setShowAiGate] = useState(false);
  const [exported, setExported] = useState(false);

  const activeTemplate =
    BRIEF_TEMPLATES.find((t) => t.id === selectedTemplate) ?? BRIEF_TEMPLATES[0];

  const handleGenerateBrief = () => {
    if (isPremium) {
      const prompt = activeTemplate.prompt(stockCode);
      router.push(`/chat?prompt=${encodeURIComponent(prompt)}`);
      return;
    }
    trackGateHit("ai_thesis_brief", "premium", `/shorts/${stockCode}`);
    trackGateCtaClick("ai_thesis_brief", "premium", "pricing", `/shorts/${stockCode}`);
    setShowAiGate(true);
  };

  const handleExportPacket = () => {
    if (!packetGate.attemptUse()) {
      return;
    }
    const markdown = buildResearchPacketMarkdown(props);
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${stockCode.toLowerCase()}-shorted-research-packet${asOfDate ? `-${asOfDate}` : ""}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setExported(true);
    window.setTimeout(() => setExported(false), 2500);
  };

  return (
    <section
      aria-label={`${stockCode} AI research brief and packet`}
      className="rounded-lg border border-primary/25 bg-card px-4 py-3.5 space-y-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-1">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-primary flex items-center gap-1.5">
            <Sparkles className="h-3 w-3" aria-hidden />
            AI Research &amp; Packet
          </p>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Generate a cited {stockCode} short-thesis brief or download a dated
            ASIC research packet
            {typeof shortPct === "number"
              ? ` (${shortPct.toFixed(2)}% shorted${
                  typeof change30d === "number"
                    ? `, ${change30d >= 0 ? "+" : ""}${change30d.toFixed(2)}pp 30d`
                    : ""
                })`
              : ""}
            .
          </p>
        </div>
      </div>

      {/* 3 structured AI prompt pills */}
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="AI brief focus">
        {BRIEF_TEMPLATES.map((tpl) => {
          const active = tpl.id === selectedTemplate;
          return (
            <button
              key={tpl.id}
              type="button"
              onClick={() => setSelectedTemplate(tpl.id)}
              className={`rounded-md border px-2 py-1 font-mono text-[11px] transition-colors ${
                active
                  ? "border-primary/50 bg-primary/10 text-primary font-semibold"
                  : "border-border bg-background text-muted-foreground hover:text-foreground"
              }`}
            >
              {tpl.label}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <button
          type="button"
          onClick={handleGenerateBrief}
          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 font-mono text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden />
          {isPremium ? `Run ${stockCode} AI Brief` : `Generate ${stockCode} AI Brief`}
          <ArrowRight className="h-3 w-3" aria-hidden />
        </button>
        <button
          type="button"
          onClick={handleExportPacket}
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 font-mono text-xs font-medium text-foreground hover:bg-muted transition-colors"
        >
          {exported ? (
            <>
              <Check className="h-3.5 w-3.5 text-primary" aria-hidden />
              Packet saved
            </>
          ) : (
            <>
              <Download className="h-3.5 w-3.5" aria-hidden />
              Research Packet (.md)
            </>
          )}
        </button>
      </div>

      {!packetGate.usage.isUnlimited && (
        <p className="font-mono text-[10px] text-muted-foreground flex items-center gap-1">
          <FileText className="h-3 w-3" aria-hidden />
          {packetGate.usage.remaining} of {packetGate.usage.limit} free packets remaining this month
        </p>
      )}

      {showAiGate && !isPremium && (
        <FunnelGatePrompt
          gate="premium"
          feature="ai_thesis_brief"
          used={0}
          limit={0}
          onDismiss={() => setShowAiGate(false)}
        />
      )}

      {packetGate.blockedGate && (
        <FunnelGatePrompt
          gate={packetGate.blockedGate}
          feature="tear_sheet_export"
          used={packetGate.usage.used}
          limit={packetGate.usage.limit}
          onDismiss={packetGate.dismissGate}
        />
      )}
    </section>
  );
}
