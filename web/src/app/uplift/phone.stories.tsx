import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { waitFor } from "storybook/test";
import { settled } from "./_story-frame";

/**
 * The other stories 390px wide, side by side. Each is in a frame of its own, because a width
 * query reads the window and a narrow box would still get the desktop layout. Frames load
 * other stories by address, which only a built Storybook serves, so the Vitest run skips it.
 */
const meta: Meta = {
  title: "Uplift/Phone",
  tags: ["!test"],
  play: async ({ canvasElement }) => {
    for (const frame of canvasElement.querySelectorAll("iframe")) {
      const page = await waitFor(
        () => {
          const inside = frame.contentDocument;
          if (!inside?.querySelector(".sh-root")) throw new Error(`${frame.title} is still loading`);
          if (inside.querySelector('[data-visual-ready="false"]')) throw new Error(`${frame.title} is still pressing`);
          return inside;
        },
        { timeout: 15_000 },
      );
      await settled(page);
    }
    // The visual run takes its picture on this (tests/visual/storybook-visual.spec.ts).
    canvasElement.querySelector("[data-visual-ready]")?.setAttribute("data-visual-ready", "true");
  },
};
export default meta;
type Story = StoryObj;

/** A story of `file`, or of another file when the id names one: `alerts--choosing-light`. */
const address = (file: string, id: string) =>
  `/iframe.html?id=uplift-${id.includes("--") ? id : `${file}--${id}`}&viewMode=story`;

const frames = (ids: string[], file = "home") => (
  <div data-visual-ready="false" style={{ display: "flex", gap: 16, height: "100vh" }}>
    {ids.map((id) => (
      <iframe
        key={id}
        title={id}
        src={address(file, id)}
        width={390}
        style={{ border: 0, height: "100%" }}
      />
    ))}
  </div>
);

/** Two whole pages at under half size: how the parts sit, not what they say. */
const whole = (ids: string[], file: string) => (
  <div data-visual-ready="false" style={{ display: "flex", gap: 16, height: "100vh", overflow: "hidden" }}>
    {ids.map((id) => (
      <div key={id} style={{ width: 632, overflow: "hidden" }}>
        <iframe
          title={id}
          src={address(file, id)}
          width={1280}
          height={1620}
          style={{ border: 0, transform: "scale(0.494)", transformOrigin: "0 0" }}
        />
      </div>
    ))}
  </div>
);

// One theme to a story: the frames share an origin, and so the stored theme.
export const Light: Story = { render: () => frames(["light", "treemap-light", "footer-links"]) };
export const Dark: Story = { render: () => frames(["dark", "treemap-dark", "footer-dark"]) };
export const Views: Story = { render: () => frames(["field-light", "lines-light", "no-report"]) };
export const RowDark: Story = { render: () => frames(["added-most"]) };
export const Stock: Story = { render: () => frames(["light", "short-view"], "stock") };
export const StockDark: Story = { render: () => frames(["dark-with-indicators", "chart-first"], "stock") };
export const Kept: Story = { render: () => frames(["reading", "form"], "kept") };
export const KeptDark: Story = { render: () => frames(["cards-dark", "table-dark"], "kept") };
export const Pages: Story = { render: () => frames(["top-light"], "pages") };
export const PagesDark: Story = { render: () => frames(["top-dark"], "pages") };
export const Lists: Story = { render: () => frames(["shorts-light", "screener-light", "alerts--choosing-light"], "lists") };
export const Tools: Story = { render: () => frames(["squeeze-light", "dislocation-light", "backtest-light"], "tools") };
export const Markets: Story = { render: () => frames(["market-light", "industry-light", "pair-light"], "markets") };
export const Ideas: Story = { render: () => frames(["strategies-light", "portfolio-light", "dashboards-light"], "ideas") };
export const WholeLists: Story = { render: () => whole(["shorts-dark", "screener-dark"], "lists") };
export const WholeCalculators: Story = { render: () => whole(["squeeze-dark", "dislocation-dark"], "tools") };
export const WholeTools: Story = { render: () => whole(["dcf-dark", "backtest-dark"], "tools") };
export const WholeMarkets: Story = { render: () => whole(["market-dark", "industry-dark"], "markets") };
export const WholePair: Story = { render: () => whole(["pair-dark", "divergence-dark"], "markets") };
export const WholeIdeas: Story = { render: () => whole(["strategies-dark", "themes-dark"], "ideas") };
export const Accounts: Story = { render: () => frames(["pricing-light", "sign-in-light", "consent-light"], "accounts") };
export const People: Story = {
  render: () => frames(["members-light", "register-light", "ownership-light"], "people"),
};
export const Flow: Story = { render: () => frames(["light"], "flow-ownership") };
export const Places: Story = { render: () => frames(["housing-light", "price-drops-light", "economy-light"], "places") };
export const Reading: Story = { render: () => frames(["report-light", "lesson-light", "glossary-light"], "reading") };
export const Docs: Story = { render: () => frames(["docs-light", "scan-light", "chat-light"], "docs-chat-and-scans") };
export const WholeAccounts: Story = { render: () => whole(["pricing-dark", "success-dark"], "accounts") };
export const WholePeople: Story = {
  render: () => whole(["members-dark", "ownership-dark"], "people"),
};
export const WholePlaces: Story = { render: () => whole(["housing-dark", "economy-dark"], "places") };
export const WholeReading: Story = { render: () => whole(["report-dark", "learn-dark"], "reading") };
export const WholeDocs: Story = { render: () => whole(["docs-dark", "statistics-dark"], "docs-chat-and-scans") };
