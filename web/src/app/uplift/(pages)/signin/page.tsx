import { Suspense } from "react";
import "~/styles/uplift/accounts.css";
import { getTopShortsData } from "~/app/actions/getTopShorts";
import { AuthCaption, AuthFrame, AuthHead, AuthWait } from "~/@/components/uplift/accounts/auth-frame";
import { SignInCaption, SignInForm } from "~/@/components/uplift/accounts/sign-in-form";
import { reportLine } from "~/@/lib/uplift/account-pages";

/** `/signin` in the uplift. The current one is app/signin/page.tsx. */
export { metadata } from "~/app/signin/layout";

/**
 * The current page reads no data and is built once. This one names the most shorted stock beside
 * the form, so it is refreshed as the ranking itself is. The form never waits for it.
 */
export const revalidate = 86400;

export default async function SignInPage() {
  // The home page's own read, so it is already cached.
  const month = await getTopShortsData("1m", 100, 0).catch(() => undefined);
  const report = reportLine(month?.timeSeries?.filter((item) => item != null) ?? []);
  const caption = report ? (
    <AuthCaption kicker={report.kicker} title={report.title}>
      {report.sub}
    </AuthCaption>
  ) : (
    <AuthCaption title="Track what the market is betting against." />
  );

  return (
    <AuthFrame
      art="reports"
      caption={
        <Suspense fallback={caption}>
          <SignInCaption>{caption}</SignInCaption>
        </Suspense>
      }
      foot="Official ASIC short positions for every ASX-listed stock, updated daily. Plus house prices, economic series, and what your representatives declare. Data sourced from ASIC with a T+4 trading day delay. Not financial advice."
    >
      <Suspense
        fallback={
          <>
            <AuthHead title="Sign in">Your watchlists, portfolio and insights, in one place.</AuthHead>
            <AuthWait fields={2} />
          </>
        }
      >
        <SignInForm />
      </Suspense>
    </AuthFrame>
  );
}
