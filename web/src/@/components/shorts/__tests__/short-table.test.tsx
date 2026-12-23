/// <reference types="jest" />

import { render, screen, within } from "@testing-library/react";

import { ShortTable } from "../short-table";
import { SAMPLE_SHORT_ROWS } from "../__fixtures__/short-rows";

const pick = (...codes: string[]) =>
  codes.map((code) => SAMPLE_SHORT_ROWS.find((row) => row.code === code)!);

describe("ShortTable", () => {
  it("writes n/a with its note for a missing change, and dates only a figure older than the rest", () => {
    // IPX last reported on 10 Dec; the others on 11 Dec. ZIP's change has no comparable figure.
    const rows = pick("LOT", "ZIP", "IPX");
    const { rerender } = render(
      <ShortTable
        rows={rows}
        columns={["stock", "si", "change", "date"]}
        caption="Sample"
      />,
    );
    const rowOf = (code: string) =>
      screen.getByRole("rowheader", { name: new RegExp(code) }).closest("tr")!;

    expect(
      screen
        .getByRole("columnheader", { name: /Short %/ })
        .getAttribute("aria-sort"),
    ).toBe("descending");
    expect(
      within(rowOf("ZIP")).getByTitle("Share consolidation, 1 Dec").textContent,
    ).toContain("n/a");
    expect(within(rowOf("IPX")).getByText("10 Dec")).toBeTruthy();
    expect(within(rowOf("LOT")).queryByText(/Dec$/)).toBeNull();
    expect(within(rowOf("LOT")).getByRole("link").getAttribute("href")).toBe(
      "/shorts/LOT",
    );

    // Without a date column the older figure still carries its date.
    rerender(<ShortTable rows={rows} columns={["stock", "si", "change"]} />);
    expect(within(rowOf("IPX")).getByText("10 Dec")).toBeTruthy();
    expect(within(rowOf("LOT")).queryByText(/Dec$/)).toBeNull();
  });
});
