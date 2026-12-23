"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { TriangleAlert, RefreshCw, House, FileText } from "lucide-react";
import Link from "next/link";
import { reportFlaggrError } from "~/@/lib/analytics-events";

interface ReportsErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function ReportsError({ error, reset }: ReportsErrorProps) {
  useEffect(() => {
    console.error("Reports page error:", error);
    reportFlaggrError(error, {
      boundary: "reports-page-error",
      digest: error?.digest,
    });
  }, [error]);

  return (
    <div className="container mx-auto px-4 py-8 max-w-2xl">
      <Card className="border-l-4 border-l-primary">
        <CardHeader className="pb-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-amber-100 dark:bg-amber-900/40 rounded-lg uplift:bg-warn/10">
              <TriangleAlert className="h-6 w-6 text-amber-600 dark:text-amber-400 uplift:text-warn" />
            </div>
            <div>
              <CardTitle className="text-xl text-amber-900 dark:text-amber-100 uplift:text-foreground">
                Unable to Load Reports
              </CardTitle>
              <CardDescription className="mt-1">
                Something went wrong loading the reports index
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            This could be a temporary issue. Please try again.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 pt-4">
            <Button onClick={reset} className="flex items-center gap-2">
              <RefreshCw className="h-4 w-4" />
              Try Again
            </Button>
            <Button variant="outline" asChild className="flex items-center gap-2">
              <Link href="/reports">
                <FileText className="h-4 w-4" />
                All Reports
              </Link>
            </Button>
            <Button variant="ghost" asChild className="flex items-center gap-2">
              <Link href="/">
                <House className="h-4 w-4" />
                Go Home
              </Link>
            </Button>
          </div>
          {process.env.NODE_ENV === "development" && error?.message && (
            <div className="mt-6 p-4 bg-muted rounded-lg">
              <p className="text-xs font-mono text-muted-foreground break-all">
                Debug: {error.message}
              </p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
