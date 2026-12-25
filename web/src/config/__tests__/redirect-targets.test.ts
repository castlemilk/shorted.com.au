import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const config = readFileSync(join(process.cwd(), "next.config.mjs"), "utf8");
const page = (path: string) => join(process.cwd(), "src/app", path, "page.tsx");

/** `{ source, destination, permanent }` entries whose destination is a fixed address. */
const redirects = [
  ...config.matchAll(/source:\s*"([^"]+)",\s*destination:\s*"(\/[^":*?]*)",\s*permanent:/g),
].map(([, source, destination]) => ({ source: source!, destination: destination! }));

describe("fixed redirects in next.config.mjs", () => {
  it("finds them", () => {
    expect(redirects.length).toBeGreaterThan(2);
  });

  it.each(redirects)("$source goes to a page that exists ($destination)", ({ destination }) => {
    expect(existsSync(page(destination))).toBe(true);
  });

  it("does not redirect the Squeeze Radar page away from its own address", () => {
    expect(redirects.map(({ source }) => source)).not.toContain("/squeeze-radar");
    expect(config).toContain('{ source: "/squeeze", destination: "/squeeze-radar" }');
  });
});
