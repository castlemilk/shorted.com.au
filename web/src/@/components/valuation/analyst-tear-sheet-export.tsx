"use client";

import { useState } from "react";
import { Check, Copy, Download, FileText } from "lucide-react";
import type { AnalystTearSheetInput } from "~/@/lib/valuation/tear-sheet";

interface AnalystTearSheetExportProps {
  data: AnalystTearSheetInput;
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
  const code = data.stockCode.toUpperCase();

  const handleCopyMarkdown = async () => {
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
    <div
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card/50 px-4 py-3"
      role="region"
      aria-label="Analyst tear-sheet export"
    >
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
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
              <Check className="h-3.5 w-3.5 mr-1 text-emerald-500" aria-hidden />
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
  );
}
