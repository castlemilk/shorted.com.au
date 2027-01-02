import { render, screen } from "@testing-library/react";
import { DataFreshnessPanel } from "../data-freshness-panel";
import type { DataFreshnessResult } from "~/app/actions/getDataFreshness";

describe("DataFreshnessPanel", () => {
  it("renders error banner when freshness snapshot is unavailable", () => {
    const result: DataFreshnessResult = {
      data: null,
      error: "Dataset freshness is unavailable.",
    };
    render(<DataFreshnessPanel result={result} />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Dataset freshness is unavailable.",
    );
  });

  it("renders anomalies, sorts critical datasets first, and keeps missing dates distinct from zero", () => {
    const result: DataFreshnessResult = {
      error: null,
      data: {
        generated_at: "2027-01-02T07:00:00Z",
        status: "critical",
        summary: {
          total: 3,
          ok: 1,
          stale: 1,
          critical: 1,
          missing: 0,
          anomalies: 1,
        },
        datasets: [
          {
            dataset: "shorts",
            category: "Market Core",
            row_count: 2337880,
            latest_date: "2026-12-23",
            age_days: 10,
            sla_days: 12,
            optional: false,
            status: "ok",
          },
          {
            dataset: "commonwealth_grants",
            category: "Ownership & Influence",
            row_count: 0,
            latest_date: "",
            age_days: null,
            sla_days: 14,
            optional: true,
            status: "stale",
          },
          {
            dataset: "stock_signals",
            category: "Company Intelligence",
            row_count: 2042,
            latest_date: "2026-06-19",
            age_days: 197,
            sla_days: 14,
            optional: false,
            status: "critical",
          },
        ],
        anomalies: [
          {
            anomaly: "director_trades future dates (> +7d)",
            count: 2,
            sample: "2205-04-10",
          },
        ],
      },
    };

    render(<DataFreshnessPanel result={result} />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "director_trades future dates (> +7d)",
    );
    expect(screen.getByText("awaiting data")).toBeInTheDocument();

    const rows = screen.getAllByRole("row");
    // Header row + 3 dataset rows; critical must appear before stale and ok.
    expect(rows[1]).toHaveTextContent("stock_signals");
    expect(rows[2]).toHaveTextContent("commonwealth_grants");
    expect(rows[2]).toHaveTextContent("— / 14d");
    expect(rows[3]).toHaveTextContent("shorts");
  });
});
