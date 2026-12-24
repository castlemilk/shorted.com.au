"use client";

import dynamic from "next/dynamic";

/** The charts read the market data in the browser, so they load after the page's own figures. */
export const PairChartLazy = dynamic(() => import("./pair-chart").then((m) => m.PairChart), {
  ssr: false,
  loading: () => <div className="sh-card sh-mk-wait" aria-busy />,
});
