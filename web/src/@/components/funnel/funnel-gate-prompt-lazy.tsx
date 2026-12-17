"use client";

import dynamic from "next/dynamic";

export const FunnelGatePromptLazy = dynamic(
  () => import("./funnel-gate-prompt").then((mod) => mod.FunnelGatePrompt),
  { ssr: false },
);
