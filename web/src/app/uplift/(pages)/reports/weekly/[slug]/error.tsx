"use client";

import { ReportError } from "~/@/components/uplift/reading/report-error";

export default function WeeklyReportError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <ReportError
      {...props}
      title="This weekly report did not load"
      text="The report data may not be available yet, or there was a temporary error."
      boundary="uplift-weekly-report-error"
    />
  );
}
