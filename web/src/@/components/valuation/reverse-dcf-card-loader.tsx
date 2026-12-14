"use client";

import dynamic from "next/dynamic";
import type { ReverseDcfCardProps } from "./reverse-dcf-card";

const ReverseDcfCardInner = dynamic<ReverseDcfCardProps>(
  () => import("./reverse-dcf-card").then((m) => m.ReverseDcfCard),
  { ssr: false },
);

export function ReverseDcfCard(props: ReverseDcfCardProps) {
  return <ReverseDcfCardInner {...props} />;
}
