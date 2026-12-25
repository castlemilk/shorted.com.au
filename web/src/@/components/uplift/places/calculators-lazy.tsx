"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { resolvePrefill, type CalculatorPrefill } from "~/app/housing/calculators/prefill";

/**
 * Where the calculators of /housing/calculators start. The page is kept for a day, so the query is
 * read here, in the browser. Each `Query*` part sits under a Suspense boundary on the page whose
 * fallback is the same part without a query, which is what the page's own HTML has.
 */

/** Drawn in the browser only, as they are today: a pay-off date is worked out from today's. */
const Calculators = dynamic(() => import("./calculators").then((m) => m.Calculators), {
  ssr: false,
  loading: () => (
    <div className="sh-pl-calcs" aria-busy>
      <div className="sh-pl-wait is-calc" />
      <div className="sh-pl-wait is-calc" />
    </div>
  ),
});

export function CalculatorSet({ price, state, initialLoan }: CalculatorPrefill) {
  return <Calculators price={price} state={state} initialLoan={initialLoan} />;
}

/** The intro's last sentence: where the starting price came from. */
export function PrefillNote({ prefill }: { prefill: CalculatorPrefill }) {
  return prefill.prefilled ? (
    <>
      {" "}
      Prefilled with a median price of{" "}
      <span className="sh-num">${prefill.price.toLocaleString("en-AU")}</span>
      {prefill.stateGiven && ` in ${prefill.state}`} from the suburb you came from.
    </>
  ) : (
    <>
      {" "}
      Defaults start from the national mean dwelling price tracked on our{" "}
      <Link className="sh-lnk" href="/housing" prefetch={false}>
        house-prices dashboard
      </Link>
      .
    </>
  );
}

export function QueryPrefillNote({ liveDefault }: { liveDefault: number }) {
  return <PrefillNote prefill={resolvePrefill(useSearchParams(), liveDefault)} />;
}

export function QueryCalculators({ liveDefault }: { liveDefault: number }) {
  return <CalculatorSet {...resolvePrefill(useSearchParams(), liveDefault)} />;
}
