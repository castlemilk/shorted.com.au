import "@testing-library/jest-dom";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen } from "@testing-library/react";
import { UpliftLookProvider } from "~/@/components/uplift/look";
import { PressLogos } from "./press-logos";

const files = () => screen.getAllByRole("link", { name: "Download PNG" }).map((link) => link.getAttribute("href")!);

test("the current look offers the logo it has always had", () => {
  render(<PressLogos />);
  expect(files()).toEqual(["/icon-512.png", "/icon-192.png", "/assets/logo-mark-48.png"]);
});

test("the redesign shows and offers its own mark", () => {
  render(
    <UpliftLookProvider>
      <PressLogos />
    </UpliftLookProvider>,
  );
  expect(files()).toEqual([512, 192, 48].map((size) => `/assets/uplift/v1/brand/mark-${size}.png`));
  for (const file of files()) expect(existsSync(join(process.cwd(), "public", file))).toBe(true);
  for (const picture of screen.getAllByRole("img")) {
    expect(decodeURIComponent(picture.getAttribute("src")!)).toContain("/brand/mark-");
  }
});

test("the press page has its logos from here, and none of its own", () => {
  const page = readFileSync("src/app/press/page.tsx", "utf8");
  expect(page).toContain("<PressLogos />");
  expect(page).not.toMatch(/\/icon-\d+\.png|<Image/);
});
