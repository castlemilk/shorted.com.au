/** @jest-environment node */
import { existsSync, readdirSync, readFileSync } from "fs";
import path from "path";
import { withShareImage } from "../share-image";

describe("withShareImage", () => {
  const page = { title: "Themes", alternates: { canonical: "https://shorted.com.au/themes" } };

  it("adds the picture the current page gets from its own folder", () => {
    const image = {
      url: "https://shorted.com.au/themes/opengraph-image",
      width: 1200,
      height: 630,
      alt: "Themes",
    };
    expect(withShareImage(page, { alt: "Themes" })).toEqual({
      ...page,
      openGraph: { images: [image] },
      twitter: { images: [image] },
    });
  });

  it("drops a query from the address, and names the Twitter picture when there is one", () => {
    const result = withShareImage(
      { alternates: { canonical: "https://shorted.com.au/screener?preset=squeeze" } },
      { alt: "Screener", twitter: true },
    );
    expect(result.openGraph?.images).toMatchObject([
      { url: "https://shorted.com.au/screener/opengraph-image" },
    ]);
    expect(result.twitter?.images).toMatchObject([
      { url: "https://shorted.com.au/screener/twitter-image" },
    ]);
  });

  it("takes the picture of a folder above when the page has none", () => {
    const image = (from: string) => withShareImage(page, { alt: "", from }).openGraph?.images;
    expect(image("/ownership")).toMatchObject([{ url: "https://shorted.com.au/ownership/opengraph-image" }]);
    expect(image("")).toMatchObject([{ url: "https://shorted.com.au/opengraph-image" }]);
  });

  it("leaves a page that names its picture, or has no address, alone", () => {
    const own = { ...page, openGraph: { images: ["/own.png"] } };
    expect(withShareImage(own, { alt: "" })).toBe(own);
    const missing = { title: "Not found" };
    expect(withShareImage(missing, { alt: "" })).toBe(missing);
  });
});

/** A page that keeps the current one, and whose current one has a picture, must pass it on. */
describe("the kept pages", () => {
  const APP = path.resolve(__dirname, "../../../../app");
  const KEPT = path.join(APP, "uplift/(kept)");
  const pages = readdirSync(KEPT, { recursive: true, encoding: "utf8" })
    .filter((file) => path.basename(file) === "page.tsx")
    .map((file) => path.dirname(file));

  it.each(pages)("%s is shared with the picture it has today", (route) => {
    const picture = path.join(APP, route, "opengraph-image.tsx");
    const current = readFileSync(path.join(APP, route, "page.tsx"), "utf8");
    if (!existsSync(picture) || /^\s+images:/m.test(current)) return;
    const alt = /export const alt\s*=\s*(["'`])(.*?)\1;/s.exec(readFileSync(picture, "utf8"))?.[2];
    const kept = readFileSync(path.join(KEPT, route, "page.tsx"), "utf8");
    expect(kept).toContain("withShareImage(");
    expect(kept).toContain(`alt: ${JSON.stringify(alt)}`);
  });
});
