"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { Check, Copy, Download, FileText } from "lucide-react";
import type { AnalystTearSheetInput } from "~/@/lib/valuation/tear-sheet";

const FunnelGatePromptLazy = dynamic(
  () =>
    import("~/@/components/funnel/funnel-gate-prompt").then(
      (m) => m.FunnelGatePrompt,
    ),
  { ssr: false },
);

interface AnalystTearSheetExportProps {
  data: AnalystTearSheetInput;
}

interface GateBannerState {
  gate: "signin" | "premium";
  used: number;
  limit: number;
  message: string;
}

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const btnClass =
  "inline-flex h-7 items-center justify-center rounded-md border border-input bg-background px-2.5 text-xs font-medium shadow-sm transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

export function AnalystTearSheetExport({ data }: AnalystTearSheetExportProps) {
  const [copied, setCopied] = useState(false);
  const [gateBanner, setGateBanner] = useState<GateBannerState | null>(null);
  const code = data.stockCode.toUpperCase();

  const tryConsumeExport = async (): Promise<boolean> => {
    const { consumeWithResolvedTier } = await import("~/@/lib/funnel/usage-meter");
    const { state, message } = await consumeWithResolvedTier("tear_sheet_export");
    if (!state.allowed && state.gate !== "none") {
      const { trackGateHit } = await import("~/@/lib/funnel/funnel-analytics");
      trackGateHit("tear_sheet_export", state.gate, `/shorts/${code}/financials`);
      setGateBanner({
        gate: state.gate,
        used: state.used,
        limit: state.limit,
        message,
      });
      return false;
    }
    setGateBanner(null);
    return true;
  };

  const handleCopyMarkdown = async () => {
    if (!(await tryConsumeExport())) return;
    const { buildAnalystTearSheetMarkdown } = await import(
      "~/@/lib/valuation/tear-sheet"
    );
    const md = buildAnalystTearSheetMarkdown(data);
    try {
      await navigator.clipboard.writeText(md);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      triggerDownload(
        `${code.toLowerCase()}-tear-sheet.md`,
        md,
        "text/markdown;charset=utf-8",
      );
    }
  };

  const handleDownloadMarkdown = async () => {
    if (!(await tryConsumeExport())) return;
    const { buildAnalystTearSheetMarkdown } = await import(
      "~/@/lib/valuation/tear-sheet"
    );
    triggerDownload(
      `${code.toLowerCase()}-tear-sheet.md`,
      buildAnalystTearSheetMarkdown(data),
      "text/markdown;charset=utf-8",
    );
  };

  const handleDownloadCsv = async () => {
    if (!(await tryConsumeExport())) return;
    const { buildAnalystTearSheetCsv } = await import(
      "~/@/lib/valuation/tear-sheet"
    );
    triggerDownload(
      `${code.toLowerCase()}-tear-sheet.csv`,
      buildAnalystTearSheetCsv(data),
      "text/csv;charset=utf-8",
    );
  };

  return (
    <div className="space-y-3" role="region" aria-label="Analyst tear-sheet export">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3">
        <div className="flex items-center gap-2 text-xs text-muted-foreground min-w-0">
          <FileText className="h-4 w-4 text-primary shrink-0" aria-hidden />
          <span>
            <strong className="text-foreground">Export {code} Tear Sheet</strong>{" "}
            — ASIC short positioning, Reverse-DCF scenarios &amp; cash runway.
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={btnClass}
            onClick={() => void handleCopyMarkdown()}
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 mr-1 text-emerald-500 uplift:text-gain" aria-hidden />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 mr-1" aria-hidden />
                Copy Markdown
              </>
            )}
          </button>
          <button
            type="button"
            className={btnClass}
            onClick={() => void handleDownloadMarkdown()}
          >
            <Download className="h-3.5 w-3.5 mr-1" aria-hidden />
            .md
          </button>
          <button
            type="button"
            className={btnClass}
            onClick={() => void handleDownloadCsv()}
          >
            <Download className="h-3.5 w-3.5 mr-1" aria-hidden />
            .csv
          </button>
        </div>
      </div>

      {gateBanner && (
        <FunnelGatePromptLazy
          feature="tear_sheet_export"
          gate={gateBanner.gate}
          used={gateBanner.used}
          limit={gateBanner.limit}
          onDismiss={() => setGateBanner(null)}
        />
      )}
    </div>
  );
}
