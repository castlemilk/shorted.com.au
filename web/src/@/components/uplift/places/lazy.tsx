"use client";

import dynamic from "next/dynamic";
import type { ComponentProps, ReactNode } from "react";
import { WhenVisible } from "~/@/components/housing/when-visible";
import type { GivenLines as Given } from "./given-lines";
import type { EconomyLines as Economy, HousingLines as Housing } from "./series-lines";

const wait = () => <div className="sh-pl-wait" aria-busy />;

const HousingInner = dynamic(() => import("./series-lines").then((m) => m.HousingLines), {
  ssr: false,
  loading: wait,
});
const EconomyInner = dynamic(() => import("./series-lines").then((m) => m.EconomyLines), {
  ssr: false,
  loading: wait,
});
const GivenInner = dynamic(() => import("./given-lines").then((m) => m.GivenLines), {
  ssr: false,
  loading: wait,
});

/** Nothing inside is fetched until it is near the screen. */
export function NearScreen({ children, tall }: { children: ReactNode; tall?: boolean }) {
  return (
    <WhenVisible minHeightClassName={tall ? "sh-pl-hold is-tall" : "sh-pl-hold"}>
      {children}
    </WhenVisible>
  );
}

export function HousingLines(props: ComponentProps<typeof Housing>) {
  return (
    <NearScreen>
      <HousingInner {...props} />
    </NearScreen>
  );
}

export function EconomyLines(props: ComponentProps<typeof Economy>) {
  return (
    <NearScreen>
      <EconomyInner {...props} />
    </NearScreen>
  );
}

export function GivenLines(props: ComponentProps<typeof Given>) {
  return (
    <NearScreen>
      <GivenInner {...props} />
    </NearScreen>
  );
}

/** Read from the listing crawl in the browser, so a takedown reaches a page already cached. */
export const SuburbDrops = dynamic(() => import("./suburb-drops").then((m) => m.SuburbDrops), {
  ssr: false,
});
