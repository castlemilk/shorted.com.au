"use client";

import { LoaderCircle } from "lucide-react";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { PortfolioClient } from "./components/portfolio-client";
import { usePortfolioHoldings } from "./components/use-portfolio";

function PortfolioLoadingState() {
  return (
    <div className="flex items-center justify-center h-64">
      <LoaderCircle className="h-8 w-8 animate-spin text-muted-foreground" />
    </div>
  );
}

export default function PortfolioPage() {
  const { holdings, waiting } = usePortfolioHoldings();

  if (waiting) {
    return (
      <DashboardLayout>
        <PortfolioLoadingState />
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <PortfolioClient initialHoldings={holdings} />
    </DashboardLayout>
  );
}
