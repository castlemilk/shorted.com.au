"use client";

import { ReportError } from "~/@/components/uplift/reading/report-error";

export default function MonthlyReportError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <ReportError
      {...props}
      title="This monthly report did not load"
      text="The report data may not be available yet, or there was a temporary error."
      boundary="uplift-monthly-report-error"
    />
  );
}
