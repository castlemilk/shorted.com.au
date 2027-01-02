"use client";

import { useEffect, useRef, useState, type ComponentType } from "react";

/**
 * Keeps a chart's place on the page and fetches it, its code and its data together, once it comes
 * near the screen. With nothing to draw it says so in the words it is given.
 */
export function LazyFlow<Data>({
  address,
  load,
  usable,
  failed,
}: {
  address: string;
  load: () => Promise<ComponentType<{ data: Data }>>;
  usable: (data: Data) => boolean;
  failed: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState<{ Chart: ComponentType<{ data: Data }>; data: Data } | "failed" | null>(null);
  // The two below are written in the page, so each render makes them anew.
  const asked = useRef({ load, usable });

  useEffect(() => {
    let gone = false;
    const begin = async () => {
      try {
        const [Chart, answer] = await Promise.all([asked.current.load(), fetch(address)]);
        if (!answer.ok) throw new Error(`${address} answered ${answer.status}`);
        const data = (await answer.json()) as Data;
        if (!asked.current.usable(data)) throw new Error(`${address} has nothing to draw`);
        if (!gone) setReady({ Chart, data });
      } catch {
        if (!gone) setReady("failed");
      }
    };
    if (!box.current || typeof IntersectionObserver === "undefined") {
      void begin();
      return () => void (gone = true);
    }
    const near = new IntersectionObserver(
      (entries) => {
        if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
        near.disconnect();
        void begin();
      },
      { rootMargin: "400px" },
    );
    near.observe(box.current);
    return () => {
      gone = true;
      near.disconnect();
    };
  }, [address]);

  if (ready === "failed") {
    return (
      <p className="sh-flow-failed" role="status">
        {failed}
      </p>
    );
  }
  if (ready) return <ready.Chart data={ready.data} />;
  return <div ref={box} className="sh-card sh-flow-wait" role="status" aria-busy aria-label="Loading the flow chart" />;
}
