/// <reference types="jest" />
import "@testing-library/jest-dom";
import * as fs from "fs";
import * as path from "path";
import { render, screen } from "@testing-library/react";
import { STOCK_TABS } from "~/@/lib/stocks/stock-tabs";
import { tabSkeletons } from "~/@/components/company/stock-tab-skeletons";

// The top-level tabs render their skeleton only while switching tabs.
// Nested pages (e.g. community threads) can have their own boundaries.
const STOCK_DIR = path.resolve(__dirname, "../[stockCode]");

function loadingFilesUnder(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return loadingFilesUnder(full);
    return entry.name === "loading.tsx" ? [full] : [];
  });
}

const files = loadingFilesUnder(STOCK_DIR).sort();

describe("the stock segment's loading boundaries", () => {
  it.each(STOCK_TABS)("keeps $label in the initial document and has a pending state", (tab) => {
    expect(files).not.toContain(path.join(STOCK_DIR, tab.segment, "loading.tsx"));
    const Skeleton = tabSkeletons[tab.id];
    render(<Skeleton />);
    const status = screen.getByRole("status", { name: "Loading" });
    expect(status).toHaveAttribute("aria-busy", "true");
    expect(status).toHaveAttribute("aria-label", "Loading");
  });

  it.each(files.map((file) => [path.relative(STOCK_DIR, file), file] as const))(
    "%s is a labelled status region that is busy",
    (_name, file) => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Loading = (require(file) as { default: () => React.ReactElement })
        .default;
      render(<Loading />);
      const status = screen.getByRole("status");
      expect(status).toHaveAttribute("aria-busy", "true");
      expect(status).toHaveAttribute("aria-label", "Loading");
    },
  );
});
