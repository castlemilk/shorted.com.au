"use client";

import { type ColumnDef } from "@tanstack/react-table";
import { DataTableColumnDisplayHeader } from "./data-table-column-display-header";
import { type TimeSeriesData } from "~/gen/stocks/v1alpha1/stocks_pb";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/@/components/ui/card";
import { SparkLine } from "./sparkline";
import { Button } from "~/@/components/ui/button";
import { ArrowUpDown } from "lucide-react";
import { NotAvailable } from "~/@/components/ui/pending";

// Use semantic colors for min/max indicators - these stay red/green regardless of theme
const redColor = `var(--semantic-red)`;
const greenColor = `var(--semantic-green)`;

/**
 * The UI uplift's high or low short position for the period. A level, not a
 * move, so it takes no green or red (the direction rule): the label says which
 * it is. A figure the source did not supply reads n/a, never 0.
 */
function RangeFigure({ label, value }: { label: "High" | "Low"; value: number | undefined }) {
  return (
    <div className="flex items-center gap-1.5 rounded-md border border-border bg-sunken px-2 py-0.5">
      <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-muted-foreground">
        {label}
      </span>
      {value === undefined ? (
        <NotAvailable reason={`No ${label.toLowerCase()} on record for this period`} />
      ) : (
        <span className="font-mono text-xs font-medium tabular-nums text-foreground">
          {value.toFixed(1)}%
        </span>
      )}
    </div>
  );
}

// Restore full columns
export const columns: ColumnDef<TimeSeriesData>[] = [
  {
    id: "name",
    accessorKey: "productCode",
    header: ({ column }) => (
      <DataTableColumnDisplayHeader
        className="self-center h-full flex items-center" // Added classes
        column={column}
        style={{ width: `${column.getSize()}px` }}
        title="Name"
      />
    ),
    cell: ({ row }) => {
      return (
        <Card className="border-hidden bg-transparent shadow-none ">
          <CardHeader>
            <CardTitle>{row.original.productCode}</CardTitle>
            <CardDescription>{row.original.name}</CardDescription>
          </CardHeader>
        </Card>
      );
    },
    enableSorting: false,
    enableHiding: false,
  },
  {
    id: "shorted",
    accessorKey: "latestShortPosition",
    header: ({ column }) => {
      return (
        <div className="h-full flex items-center justify-center">
          {" "}
          {/* Added wrapper div */}
          <Button
            variant="ghost"
            className="self-center"
            onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
          >
            Short
            <ArrowUpDown className="ml-2 h-4 w-4" />
          </Button>
        </div>
      );
    },
    cell: ({ row }) => {
      const data = row.original;
      const minValue = data.min?.shortPosition ?? 0;
      const maxValue = data.max?.shortPosition ?? 0;
      const latestValue = data.latestShortPosition ?? 0;
      return (
        <div className="flex items-center justify-center h-full">
          <div className="flex flex-col items-center gap-1">
            {/* The UI uplift's high and low, stacked (switched with CSS). */}
            <div className="ui-uplift-only flex flex-col gap-1">
              <RangeFigure label="High" value={data.max?.shortPosition} />
              <RangeFigure label="Low" value={data.min?.shortPosition} />
            </div>
            {/* Min/Max indicators - stacked vertically */}
            <div className="ui-classic-only flex flex-col gap-1">
              {/* Max badge */}
              <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-muted/50 border border-border/50">
                <div
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: redColor }}
                />
                <span className="text-xs text-muted-foreground font-medium">
                  {maxValue.toFixed(1)}%
                </span>
              </div>
              {/* Min badge */}
              <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-muted/50 border border-border/50">
                <div
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: greenColor }}
                />
                <span className="text-xs text-muted-foreground font-medium">
                  {minValue.toFixed(1)}%
                </span>
              </div>
            </div>
            {/* Current value */}
            <div className="flex items-baseline gap-0.5">
              <span className="text-2xl font-bold tabular-nums uplift:font-mono uplift:font-semibold">
                {latestValue.toFixed(2)}
              </span>
              <span className="text-sm text-muted-foreground">%</span>
            </div>
          </div>
        </div>
      );
    },
    enableSorting: true,
    enableHiding: false,
  },
  {
    id: "sparkline",
    header: ({}) => (
      <div className="h-full flex items-center justify-center">
        <span className="ui-classic-only">last 6 months</span>
        <span className="ui-uplift-only">Last 6 months</span>
      </div>
    ),
    cell: ({ row }) => (
      <div className="w-full h-full flex items-center justify-center px-1">
        <SparkLine data={row.original} strategy="observer" minWidth={160} />
      </div>
    ),
    enableSorting: false,
    enableHiding: false,
    size: 200,
  },
];
