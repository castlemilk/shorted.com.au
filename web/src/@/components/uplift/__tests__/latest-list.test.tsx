import "@testing-library/jest-dom";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { latestRows, type LatestItem } from "~/@/lib/uplift/home-latest";
import { LatestList } from "../home/latest-list";

jest.mock("../offers", () => ({ PremiumOffer: () => null, AccountOffer: () => null }));
jest.mock("~/@/lib/utils", () => jest.requireActual<object>("~/@/lib/utils"));

const ITEMS: LatestItem[] = [
  { key: "n1", kind: "News", day: "2026-12-30", title: "Lynas extends", href: "https://example.com/a", external: true, from: "News from Kalkine", code: "LYC", picture: "ponds" },
  { key: "n2", kind: "News", day: "2026-12-30", title: "Bannerman holding", href: "https://example.com/b", external: true, from: "ASX announcement", priceSensitive: true, code: "BMN" },
  { key: "a1", kind: "Articles", day: "2026-12-24", title: "Five themes", href: "/blog/five", from: "Article by Ben Ebsworth", image: "/assets/blog/five/thumb.webp" },
  { key: "a2", kind: "Articles", day: "2025-06-02", title: "An old one", href: "/blog/old", from: "Guide by Ben Ebsworth" },
  { key: "r1", kind: "Reports", day: "2026-12-14", title: "Ninth week", href: "/reports/weekly/x", from: "Weekly report", picture: "mill" },
];
const show = (items = ITEMS) => render(<LatestList rows={latestRows(items, new Set(["LYC"]), "2026-12-31")} />);
const rows = () => within(screen.getByRole("list")).getAllByRole("listitem");

test("one list, newest first, each row with its day and its kind in words", () => {
  show();
  expect(rows().map((row) => row.querySelector("a")?.firstChild?.textContent)).toEqual([
    // Price sensitive, and so the first of its day.
    "Bannerman holding",
    "Lynas extends",
    "Five themes",
    "Ninth week",
    "An old one",
  ]);
  expect(rows()[0]).toHaveTextContent("30 Dec");
  expect(rows()[0]).toHaveTextContent("ASX announcementPrice sensitive");
  expect(rows()[4]).toHaveTextContent("2 Jun 2025");
});

test("another site's page opens in a tab of its own, and says so; the site's own does not", () => {
  show();
  const away = screen.getByRole("link", { name: "Lynas extends (opens in a new tab)" });
  expect(away).toHaveAttribute("target", "_blank");
  expect(away).toHaveAttribute("rel", "noopener noreferrer");
  expect(screen.getByRole("link", { name: "Five themes" })).not.toHaveAttribute("target");
});

test("a button keeps the list to one kind, with the way to all of them", () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: "Reports" }));
  expect(screen.getByRole("button", { name: "Reports" })).toHaveAttribute("aria-pressed", "true");
  expect(rows()).toHaveLength(1);
  // The rest are still in the page, out of sight.
  expect(screen.getAllByRole("listitem", { hidden: true })).toHaveLength(5);
  expect(screen.getByRole("link", { name: "All reports" })).toHaveAttribute("href", "/reports");
  fireEvent.click(screen.getByRole("button", { name: "All" }));
  expect(rows()).toHaveLength(5);
  expect(screen.queryByRole("link", { name: "All reports" })).toBeNull();
});

test("a read that failed takes its button with it, and no read at all the whole list", () => {
  const { unmount } = show(ITEMS.filter(({ kind }) => kind !== "News"));
  expect(screen.queryByRole("button", { name: "News" })).toBeNull();
  expect(rows()).toHaveLength(3);
  unmount();
  const { container } = show([]);
  expect(container).toBeEmptyDOMElement();
});
