"use client";

import dynamic from "next/dynamic";
import type { PeakShortReplayCardProps } from "./peak-short-replay-card";

const PeakShortReplayCardInner = dynamic<PeakShortReplayCardProps>(
  () => import("./peak-short-replay-card").then((m) => m.PeakShortReplayCard),
  { ssr: false },
);

export function PeakShortReplayCard(props: PeakShortReplayCardProps) {
  return <PeakShortReplayCardInner {...props} />;
}
