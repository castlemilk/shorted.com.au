"use client";

import { ReportError } from "~/@/components/uplift/reading/report-error";

export default function TheReportsError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <ReportError
      {...props}
      title="The reports did not load"
      text="This could be a temporary issue. Please try again."
      boundary="uplift-reports-page-error"
      list={false}
    />
  );
}
