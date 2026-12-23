/// <reference types="jest" />

import { fireEvent, render, screen, within } from "@testing-library/react";

import { ShortList } from "../short-list";
import { SAMPLE_DATES, SAMPLE_SHORT_ROWS } from "../__fixtures__/short-rows";

describe("ShortList", () => {
  it("draws the first rows as links, reveals ten more per press, and says when it has reached the end", () => {
    render(
      <ShortList
        title="Most shorted ASX stocks"
        rows={SAMPLE_SHORT_ROWS}
        dates={SAMPLE_DATES}
        periodLabel="3M"
        total={100}
        allHref="/top"
        allLabel="All reported positions"
      />,
    );
    const region = screen.getByRole("region", { name: /ranked list/ });
    const items = () => within(region).getAllByRole("listitem");

    expect(items()).toHaveLength(20);
    const first = within(items()[0]!).getByRole("link");
    expect(first.getAttribute("href")).toBe("/shorts/LOT");
    expect(first.getAttribute("aria-label")).toContain("rank 1");
    expect(screen.getByText("20 of 100")).toBeTruthy();

    // A null change is n/a with its note, never 0.
    const zip = within(region).getByRole("link", { name: /^ZIP,/ });
    expect(zip.getAttribute("aria-label")).toContain(
      "not available: Share consolidation, 1 Dec",
    );
    expect(
      within(zip).getByTitle("Share consolidation, 1 Dec").textContent,
    ).toContain("n/a");

    fireEvent.click(screen.getByRole("button", { name: "Load 10 more" }));
    expect(items()).toHaveLength(30);
    expect(screen.getByText("30 of 100")).toBeTruthy();
    // The keyboard carries on from the first row the press revealed.
    expect(document.activeElement?.getAttribute("href")).toBe(
      `/shorts/${SAMPLE_SHORT_ROWS[20]!.code}`,
    );

    for (let i = 0; i < 7; i++)
      fireEvent.click(screen.getByRole("button", { name: "Load 10 more" }));
    expect(screen.queryByRole("button", { name: /Load/ })).toBeNull();
    expect(items()).toHaveLength(100);
    expect(screen.getByText("All 100 shown")).toBeTruthy();
    expect(within(region).getByText("That is the top 100.")).toBeTruthy();
    expect(
      within(region)
        .getByRole("link", { name: "All reported positions" })
        .getAttribute("href"),
    ).toBe("/top");
  });
});
