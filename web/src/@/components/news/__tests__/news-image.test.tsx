import React from "react";
import { render } from "@testing-library/react";
import { NewsImage } from "../news-image";

jest.mock("next/image", () => ({
  __esModule: true,
  default: ({ fill: _fill, priority: _priority, ...props }: Record<string, unknown>) => (
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    <img data-optimized="true" {...(props as React.ImgHTMLAttributes<HTMLImageElement>)} />
  ),
}));

const renderSrc = (src: string) =>
  render(<NewsImage src={src} sizes="320px" />).container.querySelector("img");

describe("NewsImage", () => {
  it("sends allowlisted publisher thumbnails through the optimizer", () => {
    const img = renderSrc("https://www.fool.com.au/wp-content/uploads/thumb.jpg");
    expect(img).toHaveAttribute("data-optimized", "true");
  });

  it.each(["https://kalkinemedia.com/storage/uploads/thumbnail/a.jpg", "https://www.kalkinemedia.com/storage/uploads/thumbnail/b.jpg"])(
    "loads Kalkine thumbnails straight from Kalkine, so its origin failures never become our 502s (%s)",
    (src) => {
      const img = renderSrc(src);
      expect(img).not.toHaveAttribute("data-optimized");
      expect(img).toHaveAttribute("src", src);
      expect(img).toHaveAttribute("loading", "lazy");
    },
  );

  it("falls back to a plain image for an unknown host", () => {
    const img = renderSrc("https://example.com/x.jpg");
    expect(img).not.toHaveAttribute("data-optimized");
  });
});
