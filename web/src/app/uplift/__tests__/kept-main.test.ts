import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** A screen reader's "go to the main part" needs one on every page, the kept ones included. */
describe("the pages kept whole under the redesign", () => {
  const kept = join(process.cwd(), "src/app/uplift/(kept)");
  const pages = (readdirSync(kept, { recursive: true }) as string[]).filter((file) => file.endsWith("page.tsx"));

  it.each(pages)("%s has a main part, once", (file) => {
    const current = join(process.cwd(), "src/app", file);
    const layout = join(current, "../layout.tsx");
    const mains = [join(kept, file), current, layout, join(current, "../chart-share-view.tsx")]
      .filter((path) => existsSync(path))
      // `DashboardLayout` draws the main part of the pages that use it.
      .filter((path) => /<main|<DashboardLayout/.test(readFileSync(path, "utf8")));
    expect(mains).toHaveLength(1);
  });
});
