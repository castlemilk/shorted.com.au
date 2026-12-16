import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";

import {
  DirectorTradesExplorer,
  type DirectorExplorerRow,
} from "../director-trades-explorer";
import { normalizeDirectorTrades } from "~/@/lib/ownership/director-holder-events";

const EVENTS: DirectorExplorerRow[] = normalizeDirectorTrades([
  {
    id: "t1",
    stockCode: "BHP",
    directorName: "Jane Smith",
    tradeType: "buy",
    sharesTraded: 2000,
    pricePerShare: 42.5,
    totalValue: 85000,
    tradeDate: "2026-10-20",
    securityClass: "Ordinary shares",
    changeDescription: "On-market purchase",
    announcementUrl: "https://www.asx.com.au/doc/1",
  },
  {
    id: "t2",
    stockCode: "BHP",
    directorName: "Alex Mercer",
    tradeType: "exercise_options",
    sharesTraded: 5000,
    pricePerShare: 0,
    totalValue: 0,
    tradeDate: "2026-10-01",
    securityClass: "Performance rights",
    changeDescription: "Vesting of performance rights",
  },
]).map((event) => ({
  ...event,
  actorHref: `/ownership/traders/asx/BHP?director=${encodeURIComponent(event.actorName.toLowerCase())}`,
}));

describe("DirectorTradesExplorer", () => {
  it("renders all rows by default, filters interactively, and exposes alert CTA", () => {
    render(<DirectorTradesExplorer stockCode="BHP" events={EVENTS} />);

    // 1 header row + 2 data rows
    expect(screen.getAllByRole("row")).toHaveLength(3);
    expect(
      screen.getByRole("link", { name: /Alert on BHP director trades/i }),
    ).toHaveAttribute(
      "href",
      "/alerts?stock=BHP&condition=director-trade&utm_source=insider_explorer",
    );

    // Filter by channel -> on_market
    fireEvent.change(screen.getByLabelText("Channel"), {
      target: { value: "on_market" },
    });
    expect(screen.getAllByRole("row")).toHaveLength(2);
    expect(screen.getByText("Jane Smith")).toBeInTheDocument();
    expect(screen.queryByText("Alex Mercer")).not.toBeInTheDocument();

    // Reset restores all rows
    fireEvent.click(screen.getByRole("button", { name: /Reset/i }));
    expect(screen.getAllByRole("row")).toHaveLength(3);
  });
});
