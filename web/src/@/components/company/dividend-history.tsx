"use client";

import { useQuery } from "@tanstack/react-query";
import { createConnectTransport } from "@connectrpc/connect-web";
import { createClient } from "@connectrpc/connect";
import { StockService } from "~/gen/shorts/v1alpha1/stock_pb";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/@/components/ui/table";
import { Badge } from "~/@/components/ui/badge";
import { Skeleton } from "~/@/components/ui/skeleton";
import { DollarSign } from "lucide-react";

interface DividendHistoryProps {
  stockCode: string;
  years?: number;
}

const dividendTypeStyles: Record<string, string> = {
  ordinary: "bg-stone-500/15 text-stone-700 dark:text-stone-300 uplift:bg-muted uplift:text-muted-foreground",
  special: "bg-orange-500/15 text-orange-700 dark:text-orange-300 uplift:bg-chart-1/15 uplift:text-foreground",
  interim: "bg-amber-500/15 text-amber-700 dark:text-amber-300 uplift:bg-chart-6/15 uplift:text-foreground",
  final: "bg-lime-600/15 text-lime-800 dark:text-lime-300 uplift:bg-chart-4/15 uplift:text-foreground",
};

export function DividendHistory({
  stockCode,
  years = 5,
}: DividendHistoryProps) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["dividend-history", stockCode, years],
    queryFn: async () => {
      const transport = createConnectTransport({
        baseUrl: "",
      });
      const client = createClient(StockService, transport);
      return client.getDividendHistory({ stockCode, years });
    },
    staleTime: 5 * 60 * 1000,
  });

  if (isLoading) {
    return (
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-lg flex items-center gap-2">
            <DollarSign className="h-5 w-5" />
            Dividends
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        </CardContent>
      </Card>
    );
  }

  if (isError || !data?.dividends?.length) {
    return (
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-lg flex items-center gap-2">
            <DollarSign className="h-5 w-5" />
            Dividends
          </CardTitle>
          <CardDescription>No dividend history available</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-lg flex items-center gap-2">
          <DollarSign className="h-5 w-5" />
          Dividends
        </CardTitle>
        <CardDescription>
          {data.totalCount} dividend{data.totalCount !== 1 ? "s" : ""} in last{" "}
          {years} years
          {data.trailingYield > 0 && (
            <span className="ml-2 font-medium text-lime-700 dark:text-lime-300 uplift:text-primary">
              Trailing yield: ${data.trailingYield.toFixed(4)}/share
            </span>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Ex-Date</TableHead>
              <TableHead>Payment Date</TableHead>
              <TableHead>Type</TableHead>
              <TableHead className="text-right">Amount/Share</TableHead>
              <TableHead className="text-right">Franking</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.dividends.map((div) => (
              <TableRow key={div.id}>
                <TableCell className="text-sm text-muted-foreground whitespace-nowrap">
                  {div.exDate}
                </TableCell>
                <TableCell className="text-sm text-muted-foreground whitespace-nowrap">
                  {div.paymentDate || "-"}
                </TableCell>
                <TableCell>
                  <Badge
                    variant="outline"
                    className={`text-xs border-0 ${dividendTypeStyles[div.dividendType] ?? ""}`}
                  >
                    {div.dividendType}
                  </Badge>
                </TableCell>
                <TableCell className="text-right text-sm font-medium tabular-nums">
                  ${div.amountPerShare.toFixed(4)}
                </TableCell>
                <TableCell className="text-right text-sm tabular-nums">
                  {div.frankingPercentage > 0
                    ? `${div.frankingPercentage.toFixed(0)}%`
                    : "Unfranked"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
