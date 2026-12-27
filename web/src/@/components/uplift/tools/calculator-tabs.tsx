"use client";

import { useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { readCalculatorParams, type CalculatorTab } from "~/app/calculators/calculator-inputs";
import { useCalculatorTicker } from "~/app/calculators/use-calculator-ticker";
import { useKept } from "../page/use-kept";
import { ViewTabs } from "../page/view-tabs";
import type { CashRate } from "./dcf-tool";
import type { DislocationData } from "./dislocation-tool";
import { SqueezeTool } from "./squeeze-tool";
import type { StressData } from "./stress-tool";

const TABS = [
  { value: "squeeze", label: "Short squeeze" },
  { value: "dcf", label: "Reverse DCF" },
  { value: "portfolio", label: "Portfolio stress test" },
  { value: "dislocation", label: "Dislocation matrix" },
] as const;

const Waiting = () => <div className="sh-card sh-tools-wait" aria-busy />;

// Each loads when its tab is first opened.
const DcfTool = dynamic(() => import("./dcf-tool").then((m) => m.DcfTool), {
  loading: () => <Waiting />,
});
const StressTool = dynamic(() => import("./stress-tool").then((m) => m.StressTool), {
  loading: () => <Waiting />,
});
const DislocationTool = dynamic(
  () => import("./dislocation-tool").then((m) => m.DislocationTool),
  { loading: () => <Waiting /> },
);

/**
 * The four calculators on one page. `?tab=` opens one, `?code=` names its stock and `?h=` holds
 * a shared portfolio. A tab once opened stays, so what was typed there is not lost, and the
 * squeeze and the DCF share one count of stocks.
 */
export function CalculatorTabs({
  rate,
  stress,
  dislocation,
}: {
  rate: CashRate;
  stress: StressData;
  dislocation: DislocationData;
}) {
  const { tab: first, code, holdings } = readCalculatorParams(useSearchParams(), "squeeze");
  const ticker = useCalculatorTicker(code);
  const [tab, setTab] = useKept<CalculatorTab>("calculator", first);
  const [opened, setOpened] = useState<readonly CalculatorTab[]>([tab]);
  const open = (next: CalculatorTab) => {
    setTab(next);
    setOpened((all) => (all.includes(next) ? all : [...all, next]));
  };
  const tools: Record<CalculatorTab, () => ReactNode> = {
    squeeze: () => <SqueezeTool initialCode={code} ticker={ticker} />,
    dcf: () => <DcfTool initialCode={code} ticker={ticker} {...rate} />,
    portfolio: () => <StressTool {...stress} shared={holdings} />,
    dislocation: () => <DislocationTool {...dislocation} />,
  };

  return (
    <section className="sh-section" aria-label="Calculators">
      <ViewTabs id="calculators" label="Calculator" options={TABS} value={tab} onChange={open} />
      <div
        id="calculators-panel"
        role="tabpanel"
        aria-labelledby={`calculators-${tab}`}
        className="sh-tools-panel"
      >
        {opened.map((one) => (
          <div key={one} hidden={one !== tab} className="sh-tools-pane">
            {tools[one]()}
          </div>
        ))}
      </div>
    </section>
  );
}
