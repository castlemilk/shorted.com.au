import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { PulseContent } from "../pulse-content";
import { metadata, revalidate } from "../page";

describe("/pulse", () => {
  it("renders live short movers, crowded trades, and sectors without upgrade gating", () => {
    render(
      <PulseContent
        topData={{
          timeSeries: [],
          movers: {
            biggestGainers: [
              { productCode: "BOE", name: "Boss Energy", latestShortPosition: 14.2, change: 3.1 },
            ],
            biggestLosers: [
              { productCode: "PLS", name: "Pilbara Minerals", latestShortPosition: 9.8, change: -2.4 },
            ],
            mostVolatile: [
              { productCode: "DRO", name: "DroneShield", latestShortPosition: 11.1, volatility: 1.9 },
            ],
          },
          stockListItems: [],
          lastUpdated: "2026-12-08T00:00:00.000Z",
          period: "3m",
        }}
        battlegrounds={[
          {
            code: "BOE",
            name: "Boss Energy",
            shortPct: 14.2,
            shortPctChange4w: 2.1,
            daysToCover: 6.4,
          },
        ]}
        industries={[
          {
            name: "Materials",
            slug: "materials",
            stockCount: 42,
            avgShortPercent: 3.45,
            totalShortPercent: 144.9,
            topStock: { code: "PLS", name: "Pilbara Minerals", shortPercent: 9.8 },
          },
        ]}
        marketMoves={[]}
      />,
    );

    expect(
      screen.getByRole("heading", { level: 1, name: "Market Pulse" }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("BOE").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("+3.10 pp")).toBeInTheDocument();
    expect(screen.getByText("Materials")).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /view plans|upgrade|sign in/i }),
    ).not.toBeInTheDocument();
  });

  it("sits behind no PremiumGate and exports positive ISR revalidate", () => {
    expect(revalidate).toBe(1800);
    expect(metadata.alternates?.canonical).toBe("https://shorted.com.au/pulse");
    const source = readFileSync(join(__dirname, "../pulse-content.tsx"), "utf8");
    expect(source).not.toMatch(/import .*PremiumGate/);
  });

  it("is listed in the sidebar as a free route", () => {
    const sidebar = readFileSync(
      join(__dirname, "../../../@/components/ui/sidebar.tsx"),
      "utf8",
    );
    expect(sidebar).toContain('href: "/pulse"');
  });
});
