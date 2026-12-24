import { openStockTab } from "../open-tab";

describe("openStockTab", () => {
  it.each([
    ["/", "overview"],
    ["/company", "company"],
    ["/short-interest", "short-interest"],
    ["/not-a-tab", "overview"],
  ])("reads %s as %s", (below, tab) => {
    expect(openStockTab(below)).toBe(tab);
  });
});
