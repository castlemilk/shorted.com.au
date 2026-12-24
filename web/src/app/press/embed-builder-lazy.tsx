"use client";

import dynamic from "next/dynamic";

const PressEmbedBuilderInner = dynamic(
  () => import("./embed-builder").then((m) => m.PressEmbedBuilder),
  {
    ssr: false,
    loading: () => (
      <div
        className="mt-4 h-56 rounded-lg border border-border/60 bg-card/60 animate-pulse"
        aria-label="Loading embed studio"
      />
    ),
  },
);

/**
 * Lazy client wrapper so `/press` keeps its First Load JS bundle budget flat
 * while still offering the interactive Press Embed Studio on the client.
 */
export function PressEmbedBuilderLazy() {
  return <PressEmbedBuilderInner />;
}
