"use client";

import dynamic from "next/dynamic";

// Client-only below-the-fold simulator on the Short Interest tab; lazy-loaded
// to keep First Load JS aligned with the tab's sibling client islands.
export const ShortSqueezeSimulatorCard = dynamic(
  () =>
    import("./squeeze-simulator-card").then(
      (m) => m.ShortSqueezeSimulatorCard,
    ),
  { ssr: false },
);
