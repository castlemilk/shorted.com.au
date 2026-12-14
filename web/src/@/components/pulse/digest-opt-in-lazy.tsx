"use client";

import dynamic from "next/dynamic";
import type { DigestSource } from "./digest-opt-in-form";

const LazyDigestForm = dynamic(
  () => import("./digest-opt-in-form").then((m) => m.DigestOptInForm),
  {
    ssr: false,
    loading: () => (
      <div className="h-9 max-w-xl rounded-md border border-border/60 bg-background/60 animate-pulse" />
    ),
  },
);

export function DigestOptInFormLazy({
  source,
  compact,
  className,
}: {
  source?: DigestSource;
  compact?: boolean;
  className?: string;
}) {
  return <LazyDigestForm source={source} compact={compact} className={className} />;
}
