"use client";

import dynamic from "next/dynamic";

const LazyCapture = dynamic(
  () =>
    import("./research-session-capture").then(
      (m) => m.ResearchSessionCapture,
    ),
  { ssr: false },
);

export function ResearchSessionCaptureLazy({ stockCode }: { stockCode: string }) {
  return <LazyCapture stockCode={stockCode} />;
}
