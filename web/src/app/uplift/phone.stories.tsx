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
          return inside;
        },
        { timeout: 15_000 },
      );
      await settled(page);
    }
  },
};
export default meta;
type Story = StoryObj;

const frames = (ids: string[], file = "home") => (
  <div style={{ display: "flex", gap: 16, height: "100vh" }}>
    {ids.map((id) => (
      <iframe
        key={id}
        title={id}
        src={`/iframe.html?id=uplift-${file}--${id}&viewMode=story`}
        width={390}
        style={{ border: 0, height: "100%" }}
      />
    ))}
  </div>
);

// One theme to a story: the frames share an origin, and so the stored theme.
export const Light: Story = { render: () => frames(["light", "map-light", "footer-links"]) };
export const Dark: Story = { render: () => frames(["dark", "map-dark", "footer-dark"]) };
export const Stock: Story = { render: () => frames(["light", "short-view"], "stock") };
export const StockDark: Story = { render: () => frames(["dark-with-indicators", "chart-first"], "stock") };
export const Kept: Story = { render: () => frames(["reading", "form"], "kept") };
export const KeptDark: Story = { render: () => frames(["cards-dark", "table-dark"], "kept") };
export const Pages: Story = { render: () => frames(["top-light"], "pages") };
export const PagesDark: Story = { render: () => frames(["top-dark"], "pages") };
