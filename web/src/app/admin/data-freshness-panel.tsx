import type {
  DataFreshnessDataset,
  DataFreshnessReport,
  DataFreshnessResult,
} from "~/app/actions/getDataFreshness";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CircleCheck, CircleX, Layers, TriangleAlert } from "lucide-react";

const STATUS_ORDER: Record<DataFreshnessDataset["status"], number> = {
  critical: 0,
  missing: 1,
  stale: 2,
  ok: 3,
};

function overallBadge(status: DataFreshnessReport["status"]) {
  switch (status) {
    case "healthy":
      return {
        label: "Healthy",
        className:
          "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400",
      };
    case "degraded":
      return {
        label: "Degraded",
        className:
          "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400",
      };
    case "critical":
      return {
        label: "Critical",
        className: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400",
      };
  }
}

function DatasetStatusBadge({ dataset }: { dataset: DataFreshnessDataset }) {
  switch (dataset.status) {
    case "ok":
      return (
        <Badge
          variant="secondary"
          className="gap-1 bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400"
        >
          <CircleCheck className="h-3 w-3" />
          ok
        </Badge>
      );
    case "stale":
      return (
        <Badge
          variant="secondary"
          className="gap-1 bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400"
        >
          <TriangleAlert className="h-3 w-3" />
          {dataset.optional && dataset.row_count === 0 ? "awaiting data" : "stale"}
        </Badge>
      );
    case "missing":
      return (
        <Badge variant="destructive" className="gap-1">
          <CircleX className="h-3 w-3" />
          missing
        </Badge>
      );
    case "critical":
      return (
        <Badge variant="destructive" className="gap-1">
          <CircleX className="h-3 w-3" />
          critical
        </Badge>
      );
  }
}

export function DataFreshnessPanel({ result }: { result: DataFreshnessResult }) {
  if (result.error !== null || result.data === null) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Layers className="h-5 w-5" />
            Dataset Freshness &amp; Anomalies
          </CardTitle>
          <CardDescription>
            Live row counts, latest dates against SLA, and data-integrity checks across core Shorted tables
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div
            role="alert"
            className="rounded-md border border-amber-200 bg-amber-50/60 p-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200"
          >
            {result.error ?? "Dataset freshness is unavailable."}
          </div>
        </CardContent>
      </Card>
    );
  }

  const report = result.data;
  const badge = overallBadge(report.status);
  const sortedDatasets = [...report.datasets].sort((a, b) => {
    const diff = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    if (diff !== 0) return diff;
    return a.dataset.localeCompare(b.dataset);
  });

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Layers className="h-5 w-5" />
              Dataset Freshness &amp; Anomalies
            </CardTitle>
            <CardDescription>
              Live coverage across {report.summary.total} core datasets · checked{" "}
              <time dateTime={report.generated_at}>{report.generated_at}</time>
            </CardDescription>
          </div>
          <Badge variant="secondary" className={badge.className}>
            {badge.label}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-md border p-3">
            <dt className="text-xs text-muted-foreground">Within SLA</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums">
              {report.summary.ok} / {report.summary.total}
            </dd>
          </div>
          <div className="rounded-md border p-3">
            <dt className="text-xs text-muted-foreground">Stale</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums">
              {report.summary.stale}
            </dd>
          </div>
          <div className="rounded-md border p-3">
            <dt className="text-xs text-muted-foreground">Critical / Missing</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums">
              {report.summary.critical + report.summary.missing}
            </dd>
          </div>
          <div className="rounded-md border p-3">
            <dt className="text-xs text-muted-foreground">Anomalies</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums">
              {report.summary.anomalies}
            </dd>
          </div>
        </dl>

        {report.anomalies.length > 0 && (
          <div
            role="alert"
            className="rounded-md border border-red-200 bg-red-50/60 p-3 text-red-900 dark:border-red-900/60 dark:bg-red-950/20 dark:text-red-200"
          >
            <div className="flex items-start gap-2">
              <CircleX className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="space-y-1 text-sm">
                <p className="font-medium">Active data anomalies detected</p>
                <ul className="list-disc list-inside space-y-0.5">
                  {report.anomalies.map((a) => (
                    <li key={a.anomaly}>
                      <span className="font-medium">{a.anomaly}</span>: {a.count.toLocaleString("en-AU")}
                      {a.sample ? ` (${a.sample})` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Dataset</TableHead>
              <TableHead>Category</TableHead>
              <TableHead className="text-right">Rows</TableHead>
              <TableHead className="text-right">Latest Date</TableHead>
              <TableHead className="text-right">Age / SLA</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sortedDatasets.map((row) => (
              <TableRow
                key={row.dataset}
                className={
                  row.status === "critical" || row.status === "missing"
                    ? "bg-red-50/50 dark:bg-red-950/10"
                    : row.status === "stale"
                      ? "bg-amber-50/50 dark:bg-amber-950/10"
                      : ""
                }
              >
                <TableCell className="font-mono text-xs">{row.dataset}</TableCell>
                <TableCell className="text-xs text-muted-foreground">{row.category}</TableCell>
                <TableCell className="text-right tabular-nums text-sm">
                  {row.row_count.toLocaleString("en-AU")}
                </TableCell>
                <TableCell className="text-right tabular-nums text-sm">
                  {row.latest_date ? row.latest_date : <span className="text-muted-foreground">—</span>}
                </TableCell>
                <TableCell className="text-right tabular-nums text-xs text-muted-foreground">
                  {row.age_days !== null ? `${row.age_days}d / ${row.sla_days}d` : `— / ${row.sla_days}d`}
                </TableCell>
                <TableCell>
                  <DatasetStatusBadge dataset={row} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
