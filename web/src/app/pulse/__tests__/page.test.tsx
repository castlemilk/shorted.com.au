import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import PulsePage, { metadata } from "../page";

/**
 * /pulse is a placeholder for a feature that is not built. It once drew three
 * invented figures ("Bearish", "$2.4B", "47") behind the Premium gate, and
 * showed them plainly to a Premium account.
 */
describe("/pulse", () => {
  it("says the feature is in development and shows no figure", () => {
    const { container } = render(<PulsePage />);

    expect(screen.getByRole("heading", { level: 1, name: "Market Pulse" })).toBeInTheDocument();
    expect(screen.getByText(/in development/i)).toBeInTheDocument();
    expect(screen.getByText(/not part of any plan/i)).toBeInTheDocument();
    // No number of any kind: there is no data behind this page.
    expect(container.textContent).not.toMatch(/\d/);
    expect(container.textContent).not.toMatch(/bearish|bullish|coming soon/i);
  });

  it("sits behind no gate and offers no upgrade", () => {
    render(<PulsePage />);
    expect(screen.queryByRole("link", { name: /view plans|upgrade|sign in/i })).not.toBeInTheDocument();
    const source = readFileSync(join(__dirname, "../pulse-content.tsx"), "utf8");
    expect(source).not.toMatch(/import .*PremiumGate/);
  });

  it("is kept out of the index", () => {
    expect(metadata.robots).toEqual({ index: false, follow: true });
  });

  it("is not in the sidebar", () => {
    const sidebar = readFileSync(join(__dirname, "../../../@/components/ui/sidebar.tsx"), "utf8");
    expect(sidebar).not.toContain('href: "/pulse"');
  });
});
