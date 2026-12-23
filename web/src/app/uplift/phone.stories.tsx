import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The home stories 390px wide, side by side. Each is in a frame of its own, because a width
 * query reads the window and a narrow box would still get the desktop layout. Frames load
 * other stories by address, which only a built Storybook serves, so the Vitest run skips it.
 */
const meta: Meta = { title: "Uplift/Phone", tags: ["!test"] };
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
export const Light: Story = { render: () => frames(["light", "map-light", "footer-light"]) };
export const Dark: Story = { render: () => frames(["dark", "map-dark", "footer-dark"]) };
export const Stock: Story = { render: () => frames(["light", "short-view"], "stock") };
export const StockDark: Story = { render: () => frames(["dark-with-indicators", "measured"], "stock") };
