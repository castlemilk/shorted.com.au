"use client";

import dynamic from "next/dynamic";
import type { AiThesisBriefCardProps } from "./ai-thesis-brief-card";

const AiThesisBriefCardInner = dynamic(
  () => import("./ai-thesis-brief-card").then((m) => m.AiThesisBriefCard),
  { ssr: false },
);

/**
 * Lazy client wrapper so `/shorts/[stockCode]` never adds AI brief or funnel
 * gate chunks to its First Load JS bundle budget.
 */
export function AiThesisBriefLazy(props: AiThesisBriefCardProps) {
  return <AiThesisBriefCardInner {...props} />;
}
