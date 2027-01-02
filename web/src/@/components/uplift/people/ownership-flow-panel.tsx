"use client";

import { useEffect, useRef, useState, type ComponentType } from "react";
import type { OwnershipFlowData } from "~/@/lib/uplift/ownership-flow";

interface Ready {
  Flow: ComponentType<{ data: OwnershipFlowData }>;
  data: OwnershipFlowData;
}

/**
 * Keeps the flow chart's place on the page and fetches it, its code and its stakes together, once
 * it comes near the screen. With nothing to draw it says so, and the chart below still has every
 * type of holder and every industry.
 */
export function OwnershipFlowPanel() {
  const box = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState<Ready | "failed" | null>(null);

  useEffect(() => {
    let gone = false;
    const load = async () => {
      try {
        const [{ OwnershipFlow }, answer] = await Promise.all([
          import("./ownership-flow"),
          fetch("/api/ownership-flow"),
        ]);
        if (!answer.ok) throw new Error(`The ownership flow answered ${answer.status}`);
        const data = (await answer.json()) as OwnershipFlowData;
        if (!data.stakes?.length) throw new Error("The ownership flow has no stakes");
        if (!gone) setReady({ Flow: OwnershipFlow, data });
      } catch {
        if (!gone) setReady("failed");
      }
    };
    if (!box.current || typeof IntersectionObserver === "undefined") {
      void load();
      return () => void (gone = true);
    }
    const near = new IntersectionObserver(
      (entries) => {
        if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
        near.disconnect();
        void load();
      },
      { rootMargin: "400px" },
    );
    near.observe(box.current);
    return () => {
      gone = true;
      near.disconnect();
    };
  }, []);

  if (ready === "failed") {
    return (
      <p className="sh-people-note" role="status">
        The flow chart did not load. Every type of holder is in the chart below.
      </p>
    );
  }
  if (ready) return <ready.Flow data={ready.data} />;
  return <div ref={box} className="sh-card sh-flow-wait" role="status" aria-busy aria-label="Loading the flow chart" />;
}
