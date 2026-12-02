import Link from "next/link";
import { pageTitle } from "~/@/lib/typography";

/**
 * Market Pulse is not built. This page says so and shows nothing else.
 *
 * It once drew a "preview" of three tiles ("Bearish", "$2.4B", "47") that came
 * from no data, blurred behind the Premium gate for a free account and shown
 * plainly, over "Coming soon", to a Premium one. Pulse was also listed as a
 * Premium feature. Until the page reads real data it draws no figure, sits
 * behind no gate (there is nothing to unlock) and is in no plan's list.
 */
export function PulseContent() {
  return (
    <div className="container max-w-2xl py-8">
      <h1 className={pageTitle}>Market Pulse</h1>
      <p className="mt-3 text-muted-foreground">
        Market Pulse is in development. There is nothing to see here yet, and it
        is not part of any plan.
      </p>
      <p className="mt-3 text-muted-foreground">
        For what is live today, see the{" "}
        <Link href="/shorts" prefetch={false} className="text-primary underline underline-offset-4">
          most shorted ASX stocks
        </Link>{" "}
        or set up{" "}
        <Link href="/alerts" prefetch={false} className="text-primary underline underline-offset-4">
          short-interest alerts
        </Link>
        .
      </p>
    </div>
  );
}
