/// <reference types="jest" />
import { describe, expect, it, beforeEach } from "@jest/globals";
import { render, within } from "@testing-library/react";

jest.mock("@connectrpc/connect", () => ({ createClient: jest.fn(() => ({})) }));
jest.mock("@connectrpc/connect-web", () => ({
  createConnectTransport: jest.fn(() => ({})),
}));
jest.mock("~/app/actions/getTopShorts", () => ({ getTopShortsData: jest.fn() }));
jest.mock("~/@/components/layouts/dashboard-layout", () => ({
  DashboardLayout: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import { getTopShortsData } from "~/app/actions/getTopShorts";
import DataHubPage from "../page";

const mockTopShorts = getTopShortsData as jest.Mock;

/** The page-level Dataset (the per-dataset entries live at /data#<slug>). */
async function renderPageDataset() {
  const { container } = render(await DataHubPage());
  const found = Array.from(
    container.querySelectorAll('script[type="application/ld+json"]'),
  )
    .map((script) => JSON.parse(script.innerHTML) as Record<string, unknown>)
    .find((json) => json["@type"] === "Dataset" && json.url === "https://shorted.com.au/data");
  if (!found) throw new Error("/data renders no page-level Dataset");
  return { dataset: found, container };
}

describe("/data Dataset JSON-LD", () => {
  beforeEach(() => mockTopShorts.mockReset());

  it("dates dateModified to the latest ASIC report", async () => {
    mockTopShorts.mockResolvedValue({
      timeSeries: [
        { productCode: "BOE", points: [{ timestamp: "2026-10-15T00:00:00Z" }] },
        { productCode: "DRO", points: [{ timestamp: "2026-10-14T00:00:00Z" }] },
      ],
    });
    const { dataset, container } = await renderPageDataset();
    expect(dataset.dateModified).toBe("2026-10-15T00:00:00.000Z");
    const time = container.querySelector("time");
    expect(time).toHaveAttribute("datetime", "2026-10-15");
    expect(time?.parentElement).toHaveTextContent("ASIC short position data as at 15 October 2026");
    expect(mockTopShorts).toHaveBeenCalledWith("3m", 10, 0);
  });

  it("omits dateModified when the read fails", async () => {
    mockTopShorts.mockRejectedValue(new Error("unavailable"));
    const { dataset, container } = await renderPageDataset();
    expect(dataset).not.toHaveProperty("dateModified");
    expect(container.querySelector("time")).toBeNull();
  });

  it("links to browsable pages and does not describe RPC URLs or HTML as JSON downloads", async () => {
    mockTopShorts.mockResolvedValue({ timeSeries: [] });
    const { container, getAllByRole } = render(await DataHubPage());
    const browseLinks = getAllByRole("link", { name: "Explore data" });
    expect(browseLinks.map((link) => link.getAttribute("href"))).toEqual([
      "/top", "/shorts/BHP", "/industry", "/shorts/BHP", "/insider-trading",
    ]);
    const docs = getAllByRole("link", { name: "API documentation" });
    expect(docs).toHaveLength(5);
    expect(docs.every((link) => link.getAttribute("href") === "/docs/api")).toBe(true);
    const datasets = Array.from(container.querySelectorAll('script[type="application/ld+json"]'))
      .map((script) => JSON.parse(script.innerHTML) as Record<string, unknown>)
      .filter((json) => json["@type"] === "Dataset");
    expect(datasets).toHaveLength(6);
    for (const dataset of datasets) {
      expect(dataset).not.toHaveProperty("distribution");
      expect(dataset).not.toHaveProperty("license");
      expect(dataset).not.toHaveProperty("isAccessibleForFree");
    }
  });
  it("matches each card’s source, citation and supported coverage to its Dataset markup", async () => {
    mockTopShorts.mockResolvedValue({ timeSeries: [] });
    const { container, getAllByRole } = render(await DataHubPage());
    const datasets = Array.from(container.querySelectorAll('script[type="application/ld+json"]'))
      .map((script) => JSON.parse(script.innerHTML) as Record<string, unknown>)
      .filter((json) => json["@type"] === "Dataset");

    const asic = {
      label: "ASIC daily short position reports",
      name: "Australian Securities and Investments Commission",
      url: "https://www.asic.gov.au/short-position-reports",
    };
    const expected = {
      "top-shorts": { sources: [asic] },
      "historical-short-positions": { sources: [asic], coverage: "2010-06/.." },
      "industry-treemap": { sources: [asic] },
      "stock-prices": {
        sources: [
          {
            label: "Yahoo Finance historical prices",
            name: "Yahoo Finance",
            url: "https://finance.yahoo.com/",
          },
          {
            label: "Alpha Vantage (fallback)",
            name: "Alpha Vantage",
            url: "https://www.alphavantage.co/",
          },
        ],
      },
      "director-trades": {
        sources: [{
          label: "Company Appendix 3Y filings published by ASX",
          name: "Australian Securities Exchange",
          url: "https://www.asx.com.au/markets/trade-our-cash-market/todays-announcements",
        }],
      },
    };

    const cards = getAllByRole("article");
    expect(cards.map((card) => card.id)).toEqual(Object.keys(expected));
    for (const card of cards) {
      const { sources, ...metadata } = expected[card.id as keyof typeof expected];
      const url = `https://shorted.com.au/data#${card.id}`;
      const dataset = datasets.find((json) => json.url === url);
      const heading = within(card).getByRole("heading", { level: 2 }).textContent;
      const sourceLabels = sources.map((source) => source.label).join(" and ");
      const citation = `Shorted.com.au. ${heading}. Derived from ${sourceLabels}. ${url}`;
      for (const source of sources) {
        expect(within(card).getByRole("link", { name: source.label })).toHaveAttribute("href", source.url);
      }
      expect(card.querySelector("cite")?.textContent).toBe(citation);
      expect(dataset).toMatchObject({
        name: heading,
        sourceOrganization: sources.map(({ name, url }) => ({ name, url })),
        citation,
      });
      expect(dataset).not.toHaveProperty("dateModified");
      if ("coverage" in metadata) {
        expect(within(card).getByText(metadata.coverage)).toBeInTheDocument();
        expect(dataset).toHaveProperty("temporalCoverage", metadata.coverage);
      } else {
        expect(within(card).queryByText("Temporal coverage")).toBeNull();
        expect(dataset).not.toHaveProperty("temporalCoverage");
      }
    }
    const ranking = datasets.find((json) => json.url === "https://shorted.com.au/data#top-shorts");
    expect(ranking?.variableMeasured).toContainEqual(expect.objectContaining({
      name: "latestShortPosition",
      unitText: "PERCENT",
    }));
    expect(within(cards[0]!).getByText("Latest short interest percentage").parentElement)
      .toHaveTextContent("PERCENT");

    const shareCountField = "points[].reportedShortPositions";
    expect(ranking?.variableMeasured).not.toContainEqual(expect.objectContaining({
      name: shareCountField,
    }));
    expect(within(cards[0]!).queryByText(shareCountField)).toBeNull();

    const history = datasets.find((json) => json.url === "https://shorted.com.au/data#historical-short-positions");
    expect(history?.variableMeasured).toContainEqual(expect.objectContaining({
      name: shareCountField,
      unitText: "shares",
    }));
    expect(within(cards[1]!).getByText(shareCountField).parentElement)
      .toHaveTextContent("shares");
    expect(container).not.toHaveTextContent(/CC[- ]BY|free programmatic access|bulk downloads/i);
  });
});
