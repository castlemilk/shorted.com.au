import { Suspense } from "react";
import "~/styles/uplift/accounts.css";
import { AuthCaption, AuthFrame, AuthHead, AuthWait } from "~/@/components/uplift/accounts/auth-frame";
import { SignUpForm } from "~/@/components/uplift/accounts/sign-up-form";
import { PLANS } from "~/@/config/pricing";

/** `/signup` in the uplift. The current one is app/signup/page.tsx. */
export { metadata } from "~/app/signup/layout";

export default function SignUpPage() {
  return (
    <AuthFrame
      art="learn"
      caption={
        <AuthCaption kicker="Free account" title={PLANS.free.tagline}>
          {PLANS.free.features.at(-1)}.
        </AuthCaption>
      }
    >
      <Suspense
        fallback={
          <>
            <AuthHead title="Create an account">
              Sign up to track short positions and build your portfolio.
            </AuthHead>
            <AuthWait fields={4} />
          </>
        }
      >
        <SignUpForm />
      </Suspense>
    </AuthFrame>
  );
}
