import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import type { LatestItem } from "~/@/lib/uplift/home-latest";
import { LatestList } from "../home/latest-list";

const ROWS: LatestItem[] = [
  { key: "n1", kind: "News", day: "2026-12-30", title: "Lynas extends", href: "https://example.com/a", external: true, from: "News from Kalkine" },
  { key: "n2", kind: "News", day: "2026-12-30", title: "Bannerman holding", href: "https://example.com/b", external: true, from: "ASX announcement", priceSensitive: true },
  { key: "m1", kind: "News", day: "2026-12-29", title: "BHP falls", href: "/market-moves#move-1", from: "Market move", note: "2:10 PM. Not advice." },
  { key: "r1", kind: "Reports", day: "2025-12-14", title: "Ninth week", href: "/reports/weekly/x", from: "Weekly report" },
];
const rows = () => screen.getAllByRole("listitem");

test("each row says what it is, who it is from and its day", () => {
  render(<LatestList rows={ROWS} />);
  expect(rows()[0]).toHaveTextContent("News from Kalkine, 30 Dec");
  expect(rows()[1]).toHaveTextContent("ASX announcement, 30 Dec");
  expect(rows()[1]).toHaveTextContent("Price sensitive");
  expect(rows()[2]).toHaveTextContent("Market move, 29 Dec. 2:10 PM. Not advice.");
  expect(rows()[3]).toHaveTextContent("Weekly report, 14 Dec 2025");
});

test("another site's page opens in a tab of its own, and says so; the site's own does not", () => {
  render(<LatestList rows={ROWS} />);
  const away = screen.getByRole("link", { name: "Lynas extends (opens in a new tab)" });
  expect(away).toHaveAttribute("target", "_blank");
  expect(away).toHaveAttribute("rel", "noopener noreferrer");
  expect(screen.getByRole("link", { name: "Ninth week" })).not.toHaveAttribute("target");
  expect(screen.getByRole("link", { name: "Reports" })).toHaveAttribute("href", "/reports");
});

test("with nothing read there is no list", () => {
  const { container } = render(<LatestList rows={[]} />);
  expect(container).toBeEmptyDOMElement();
});
