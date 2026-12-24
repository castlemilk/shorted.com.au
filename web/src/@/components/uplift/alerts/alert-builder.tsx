"use client";

import dynamic from "next/dynamic";
import { useAlertBuilder, type AlertBuilderStart } from "~/app/alerts/use-alert-builder";
import { AlertForm } from "./alert-form";

// Only an account with an unverified address asks for it.
const EmailVerificationPrompt = dynamic(
  () => import("~/@/components/email-verification-prompt").then((m) => m.EmailVerificationPrompt),
  { ssr: false, loading: () => null },
);

/** The form, with the account and the save behind it. */
export function AlertBuilder({
  start,
  industryNames,
}: {
  start: AlertBuilderStart;
  industryNames: readonly string[];
}) {
  return (
    <AlertForm
      builder={useAlertBuilder(start)}
      industryNames={industryNames}
      verify={
        <div className="sh-kept">
          <EmailVerificationPrompt />
        </div>
      }
    />
  );
}
