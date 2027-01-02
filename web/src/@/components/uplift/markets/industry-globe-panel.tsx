"use client";

import { useEffect, useRef, useState, type ComponentType } from "react";
import type { IndustryGlobeData } from "~/@/lib/uplift/industry-globe";

interface Ready {
  Globe: ComponentType<{ data: IndustryGlobeData }>;
  data: IndustryGlobeData;
}

/**
 * Keeps the globe's place on the page and fetches it, its code and its companies together, once
 * it comes near the screen. With nothing to draw it says so, and the lists below it still have
 * every industry.
 */
export function IndustryGlobePanel() {
  const box = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState<Ready | "failed" | null>(null);

  useEffect(() => {
    let gone = false;
    const load = async () => {
      try {
        const [{ IndustryGlobe }, answer] = await Promise.all([
          import("./industry-globe"),
          fetch("/api/industry-globe"),
        ]);
        if (!answer.ok) throw new Error(`The industry globe answered ${answer.status}`);
        const data = (await answer.json()) as IndustryGlobeData;
        if (!data.companies?.length) throw new Error("The industry globe has no companies");
        if (!gone) setReady({ Globe: IndustryGlobe, data });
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
      <p className="sh-mk-note" role="status">
        The industry globe did not load. Every industry is in the lists below.
      </p>
    );
  }
  if (ready) return <ready.Globe data={ready.data} />;
  return <div ref={box} className="sh-card sh-globe-wait" role="status" aria-busy aria-label="Loading the industry globe" />;
}
