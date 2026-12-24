"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useFeatureGate } from "~/@/hooks/use-feature-gate";
import {
  analyzePortfolioShortRisk,
  buildPortfolioCsvReport,
  buildPortfolioMarkdownReport,
  decodePortfolioQuery,
  encodePortfolioQuery,
  normalizeTicker,
  parseHoldingsText,
  PORTFOLIO_PRESETS,
  type PortfolioHoldingInput,
  type PortfolioStockReference,
} from "~/@/lib/valuation/portfolio-stress";

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** The portfolio stress test's state and actions. Both looks draw from this. */
export function usePortfolioStress({
  references,
  asOf,
  initialQueryHoldings,
}: {
  references: readonly PortfolioStockReference[];
  asOf?: string | null;
  initialQueryHoldings?: string | null;
}) {
  const refMap = useMemo(() => {
    const map = new Map<string, PortfolioStockReference>();
    for (const ref of references) {
      map.set(ref.code.toUpperCase(), ref);
    }
    return map;
  }, [references]);

  const [holdings, setHoldings] = useState<PortfolioHoldingInput[]>(() => {
    const decoded = decodePortfolioQuery(initialQueryHoldings);
    return decoded.length > 0 ? decoded : [...PORTFOLIO_PRESETS[0]!.holdings];
  });
  const [newCode, setNewCode] = useState("");
  const [newWeight, setNewWeight] = useState("15");
  const [pasteText, setPasteText] = useState("");
  const [showPaste, setShowPaste] = useState(false);
  const [crowdedShockPct, setCrowdedShockPct] = useState(20);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedMd, setCopiedMd] = useState(false);

  const analysis = useMemo(
    () => analyzePortfolioShortRisk(holdings, refMap, crowdedShockPct),
    [holdings, refMap, crowdedShockPct],
  );

  const addHolding = (e: FormEvent) => {
    e.preventDefault();
    const code = normalizeTicker(newCode);
    const weight = Number(newWeight);
    if (!code || !Number.isFinite(weight) || weight <= 0) return;
    setHoldings((prev) => {
      const existingIdx = prev.findIndex((h) => h.code.toUpperCase() === code);
      if (existingIdx >= 0) {
        return prev.map((h, idx) =>
          idx === existingIdx ? { ...h, weight: h.weight + weight } : h,
        );
      }
      return [...prev, { code, weight }];
    });
    setNewCode("");
  };

  const applyPaste = () => {
    const parsed = parseHoldingsText(pasteText);
    if (parsed.length > 0) {
      setHoldings(parsed);
      setPasteText("");
      setShowPaste(false);
    }
  };

  const copyShareLink = async () => {
    if (typeof window === "undefined") return;
    const encoded = encodePortfolioQuery(holdings);
    const url = `${window.location.origin}/calculators?tab=portfolio&h=${encodeURIComponent(encoded)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      window.history.replaceState({}, "", `/calculators?tab=portfolio&h=${encodeURIComponent(encoded)}`);
    }
  };

  const gate = useFeatureGate("portfolio_stress_export");

  const copyMarkdown = async () => {
    if (!gate.attemptUse()) return;
    const md = buildPortfolioMarkdownReport(analysis, asOf);
    try {
      await navigator.clipboard.writeText(md);
      setCopiedMd(true);
      window.setTimeout(() => setCopiedMd(false), 2000);
    } catch {
      downloadTextFile("asx-portfolio-short-risk.md", md, "text/markdown;charset=utf-8");
    }
  };

  const downloadCsv = () => {
    if (!gate.attemptUse()) return;
    const csv = buildPortfolioCsvReport(analysis);
    downloadTextFile("asx-portfolio-short-risk.csv", csv, "text/csv;charset=utf-8");
  };

  return {
    holdings,
    setHoldings,
    analysis,
    crowdedShockPct,
    setCrowdedShockPct,
    newCode,
    setNewCode,
    newWeight,
    setNewWeight,
    addHolding,
    pasteText,
    setPasteText,
    showPaste,
    setShowPaste,
    applyPaste,
    copiedLink,
    copyShareLink,
    copiedMd,
    copyMarkdown,
    downloadCsv,
    gate,
  };
}
