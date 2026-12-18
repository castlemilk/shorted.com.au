import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import {
  GiftsRegistryExplorer,
  buildGiftsRegistryCsv,
  GIFTS_REGISTRY_CSV_NOTE,
} from "../gifts-registry-explorer";
import type { PoliticianGiftsPageData } from "@/lib/politics/gifts-types";

const SAMPLE_DATA: PoliticianGiftsPageData = {
  query: {
    itemNo: 0,
    chamber: "",
    partyAb: "",
    holder: "",
    theme: "",
    slug: "",
    query: "",
    currentOnly: true,
    limit: 50,
    offset: 0,
  },
  summary: {
    totalEntries: 342,
    giftsCount: 210,
    travelCount: 132,
    distinctMembers: 118,
    datedCount: 280,
    undatedCount: 62,
    asAt: "2026-12-01",
  },
  total: 2,
  entries: [
    {
      slug: "anthony-albanese",
      displayName: "Anthony Albanese",
      partyAb: "ALP",
      chamber: "house",
      division: "Grayndler",
      memberState: "NSW",
      itemNo: 11,
      itemLabel: "Gift",
      holder: "self",
      holderLabel: "Self",
      declaredText: "Qantas Chairman's Lounge membership",
      secondaryText: "Complimentary lounge access",
      stockCode: "QAN",
      companyName: "Qantas Airways Limited",
      declaredFrom: "2025-07-01",
      declaredFromLabel: "1 Jul 2025",
      declaredFromKnown: true,
      declaredTo: "",
      declaredToLabel: "",
      currentlyDeclared: true,
      sourceUrl: "https://www.aph.gov.au/example-albanese.pdf",
    },
    {
      slug: "peter-dutton",
      displayName: "Peter Dutton",
      partyAb: "LP",
      chamber: "house",
      division: "Dickson",
      memberState: "QLD",
      itemNo: 12,
      itemLabel: "Sponsored travel",
      holder: "spouse_partner",
      holderLabel: "Spouse/partner",
      declaredText: "Parliamentary delegation flights and accommodation",
      secondaryText: "",
      stockCode: "",
      companyName: "",
      declaredFrom: "",
      declaredFromLabel: "",
      declaredFromKnown: false,
      declaredTo: "",
      declaredToLabel: "",
      currentlyDeclared: true,
      sourceUrl: "https://www.aph.gov.au/example-dutton.pdf",
    },
  ],
  byHolder: [
    { holder: "self", holderLabel: "Self", count: 290 },
    { holder: "spouse_partner", holderLabel: "Spouse/partner", count: 52 },
  ],
  byParty: [
    { partyAb: "ALP", entryCount: 180, memberCount: 65 },
    { partyAb: "LP", entryCount: 120, memberCount: 40 },
  ],
  topMembers: [
    {
      slug: "anthony-albanese",
      displayName: "Anthony Albanese",
      partyAb: "ALP",
      chamber: "house",
      division: "Grayndler",
      memberState: "NSW",
      giftsCount: 8,
      travelCount: 4,
      totalCount: 12,
    },
  ],
  topThemes: [
    {
      key: "lounges",
      label: "Airline lounges & upgrades",
      entryCount: 112,
      memberCount: 88,
    },
    {
      key: "sport",
      label: "Sport & stadium hospitality",
      entryCount: 64,
      memberCount: 41,
    },
  ],
  ok: true,
};

describe("GiftsRegistryExplorer", () => {
  it("renders summary tiles, topic chips, entries with APH PDF links, and analytics rail", () => {
    const loadPage = jest.fn().mockResolvedValue(SAMPLE_DATA);
    render(
      <GiftsRegistryExplorer
        initialData={SAMPLE_DATA}
        loadPage={loadPage}
        partyOptions={["ALP", "LP"]}
      />,
    );

    expect(screen.getAllByText("342").length).toBeGreaterThan(0);
    expect(screen.getByText("Qantas Chairman's Lounge membership")).toBeInTheDocument();
    expect(screen.getByText("Parliamentary delegation flights and accommodation")).toBeInTheDocument();
    expect(screen.getByText("Airline lounges & upgrades")).toBeInTheDocument();
    expect(screen.getByText("Date not stated")).toBeInTheDocument();

    const pdfLinks = screen.getAllByRole("link", { name: /APH register PDF/i });
    expect(pdfLinks).toHaveLength(2);
    expect(pdfLinks[0]).toHaveAttribute("href", "https://www.aph.gov.au/example-albanese.pdf");
  });

  it("triggers server action when a topic chip or item filter is clicked", async () => {
    const filtered: PoliticianGiftsPageData = {
      ...SAMPLE_DATA,
      query: { ...SAMPLE_DATA.query, theme: "lounges" },
      total: 1,
      entries: [SAMPLE_DATA.entries[0]!],
    };
    const loadPage = jest.fn().mockResolvedValue(filtered);

    render(
      <GiftsRegistryExplorer
        initialData={SAMPLE_DATA}
        loadPage={loadPage}
        partyOptions={["ALP", "LP"]}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Airline lounges & upgrades/i }));

    await waitFor(() => {
      expect(loadPage).toHaveBeenCalledWith(
        expect.objectContaining({ theme: "lounges", offset: 0 }),
      );
    });
    expect(screen.getByText(/Showing 1 of 1 matching entry/i)).toBeInTheDocument();
  });

  it("exports CSV with verbatim rows and editorial caveat note", () => {
    const csv = buildGiftsRegistryCsv(SAMPLE_DATA.entries);
    expect(csv).toContain(GIFTS_REGISTRY_CSV_NOTE);
    expect(csv).toContain("Anthony Albanese");
    expect(csv).toContain("Qantas Chairman's Lounge membership");
    expect(csv).toContain("Date not stated");
  });
});
