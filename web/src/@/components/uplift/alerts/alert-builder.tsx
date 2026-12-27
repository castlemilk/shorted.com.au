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
  deleted,
}: {
  start: AlertBuilderStart;
  industryNames: readonly string[];
  /** The alert last deleted from the list under the form. */
  deleted?: string;
}) {
  const builder = useAlertBuilder(start);
  const gone = deleted !== undefined && builder.draft?.id === deleted;
  return (
    <AlertForm
      // "Alert saved" is not left standing over an alert that is no longer there.
      builder={gone ? { ...builder, draft: null } : builder}
      industryNames={industryNames}
      verify={
        <div className="sh-kept">
          <EmailVerificationPrompt />
        </div>
      }
    />
  );
}
